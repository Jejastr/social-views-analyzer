import { extractIsoCalendarDate } from './dateUtils.js';
import {
  PLATFORMS,
  type Account,
  type AnalyzedVideoItem,
  type AutoInsightItem,
  type ContentAnalyzerResponse,
  type ContentAnalyzerSummary,
  type Platform,
  type StoredVideoRecord,
  type TagPerformanceStat,
  type TitleLengthBucketStat,
  type VideoAnnotationRecord,
  type VideoPerformanceTier,
} from './types.js';

function normalizeUrlForKey(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}${cleanPath}`;
  } catch {
    return trimmed
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '')
      .toLowerCase();
  }
}

export function buildStableVideoKey(video: {
  externalId: string | null;
  url: string | null;
  title: string | null;
}): string {
  const ext = video.externalId?.trim();
  if (ext && ext.length > 0) {
    return `ext:${ext.toLowerCase()}`;
  }
  const url = video.url?.trim();
  if (url && url.length > 0) {
    return `url:${normalizeUrlForKey(url)}`;
  }
  const title = video.title?.trim().toLowerCase() ?? 'untitled';
  return `title:${title.slice(0, 120)}`;
}

export function computeMedian(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return Math.round(sorted[mid] ?? 0);
  }
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return Math.round((left + right) / 2);
}

export function countTitleWords(title: string | null | undefined): number {
  if (!title) {
    return 0;
  }
  const tokens = title
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/^#+/, '').trim())
    .filter((part) => /[\p{L}\p{N}]/u.test(part));
  return tokens.length;
}

export function classifyOutlierTier(
  views: number,
  medianViews: number,
  outlierScore: number,
): VideoPerformanceTier {
  if (outlierScore >= 2.5 && views > 0) {
    return 'hit';
  }
  if ((outlierScore > 0 && outlierScore < 0.6) || (views === 0 && medianViews > 0)) {
    return 'underperform';
  }
  return 'normal';
}

export function normalizeTags(tags: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const rawTag of tags) {
    const cleaned = rawTag.trim().slice(0, 32);
    if (cleaned.length === 0) {
      continue;
    }
    const key = cleaned.toLocaleLowerCase('uk-UA');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 12) {
      break;
    }
  }

  return result;
}

export function buildAnnotationLookupKey(
  accountId: number,
  videoKey: string,
): string {
  return `${String(accountId)}::${videoKey}`;
}

export interface AccountVideoSetInput {
  account: Account;
  videos: readonly StoredVideoRecord[];
}

export function analyzeAccountVideoSets(
  accountSets: readonly AccountVideoSetInput[],
  annotationMap: ReadonlyMap<string, VideoAnnotationRecord>,
  undatedVideoCount = 0,
): ContentAnalyzerResponse {
  const items: AnalyzedVideoItem[] = [];
  const availableTagMap = new Map<string, string>();

  for (const ann of annotationMap.values()) {
    for (const tag of ann.tags) {
      const key = tag.toLocaleLowerCase('uk-UA');
      if (!availableTagMap.has(key)) {
        availableTagMap.set(key, tag);
      }
    }
  }

  for (const { account, videos } of accountSets) {
    const channelMedianViews = computeMedian(videos.map((v) => v.views));

    for (const vid of videos) {
      const videoKey = buildStableVideoKey({
        externalId: vid.externalId,
        url: vid.url,
        title: vid.title,
      });
      const annotation = annotationMap.get(
        buildAnnotationLookupKey(account.id, videoKey),
      );
      const outlierScore =
        channelMedianViews > 0
          ? Number((vid.views / channelMedianViews).toFixed(2))
          : vid.views > 0
            ? 1
            : 0;
      const tier = classifyOutlierTier(vid.views, channelMedianViews, outlierScore);
      const tags = annotation ? [...annotation.tags] : [];

      for (const tag of tags) {
        const key = tag.toLocaleLowerCase('uk-UA');
        if (!availableTagMap.has(key)) {
          availableTagMap.set(key, tag);
        }
      }

      items.push({
        videoKey,
        accountId: account.id,
        accountName: account.name,
        platform: account.platform,
        folderId: account.folderId,
        projectName: account.projectName,
        title: vid.title,
        url: vid.url,
        views: vid.views,
        publishedAt: vid.publishedAt,
        isPinned: vid.isPinned,
        channelMedianViews,
        outlierScore,
        tier,
        titleWordCount: countTitleWords(vid.title),
        tags,
        note: annotation?.note ?? '',
        isFavorite: annotation?.isFavorite ?? false,
      });
    }
  }

  items.sort((a, b) => {
    if (b.outlierScore !== a.outlierScore) {
      return b.outlierScore - a.outlierScore;
    }
    return b.views - a.views;
  });

  // Summary KPIs
  let hitCount = 0;
  let normalCount = 0;
  let underperformCount = 0;
  let favoriteCount = 0;
  let annotatedCount = 0;

  for (const item of items) {
    if (item.tier === 'hit') {
      hitCount += 1;
    } else if (item.tier === 'underperform') {
      underperformCount += 1;
    } else {
      normalCount += 1;
    }

    if (item.isFavorite) {
      favoriteCount += 1;
    }
    if (item.tags.length > 0 || item.note.length > 0 || item.isFavorite) {
      annotatedCount += 1;
    }
  }

  const topItem = items[0] ?? null;
  const summary: ContentAnalyzerSummary = {
    totalVideos: items.length,
    hitCount,
    normalCount,
    underperformCount,
    favoriteCount,
    annotatedCount,
    medianViews: computeMedian(items.map((item) => item.views)),
    topOutlier: topItem
      ? {
          title: topItem.title,
          url: topItem.url,
          views: topItem.views,
          outlierScore: topItem.outlierScore,
          accountName: topItem.accountName,
          platform: topItem.platform,
        }
      : null,
  };

  // Tag effectiveness stats
  const tagGroups = new Map<
    string,
    { label: string; items: AnalyzedVideoItem[] }
  >();
  for (const item of items) {
    for (const tag of item.tags) {
      const key = tag.toLocaleLowerCase('uk-UA');
      let group = tagGroups.get(key);
      if (!group) {
        group = { label: tag, items: [] };
        tagGroups.set(key, group);
      }
      group.items.push(item);
    }
  }

  const tagStats: TagPerformanceStat[] = [];
  for (const group of tagGroups.values()) {
    const count = group.items.length;
    const sumViews = group.items.reduce((acc, it) => acc + it.views, 0);
    const sumOutlier = group.items.reduce((acc, it) => acc + it.outlierScore, 0);
    const hits = group.items.filter((it) => it.tier === 'hit').length;

    tagStats.push({
      tag: group.label,
      videoCount: count,
      medianViews: computeMedian(group.items.map((it) => it.views)),
      averageViews: Math.round(sumViews / count),
      averageOutlierScore: Number((sumOutlier / count).toFixed(2)),
      hitCount: hits,
      hitRatePercent: Math.round((hits / count) * 100),
    });
  }
  tagStats.sort((a, b) => {
    if (b.averageOutlierScore !== a.averageOutlierScore) {
      return b.averageOutlierScore - a.averageOutlierScore;
    }
    return b.videoCount - a.videoCount;
  });

  // Title length breakdown
  const bucketDefs: readonly {
    bucket: 'short' | 'medium' | 'long';
    labelUk: string;
    match: (words: number) => boolean;
  }[] = [
    {
      bucket: 'short',
      labelUk: '1–3 слова (короткі)',
      match: (w) => w >= 1 && w <= 3,
    },
    {
      bucket: 'medium',
      labelUk: '4–7 слів (середні)',
      match: (w) => w >= 4 && w <= 7,
    },
    {
      bucket: 'long',
      labelUk: '8+ слів (довгі)',
      match: (w) => w >= 8,
    },
  ];

  const titleLengthStats: TitleLengthBucketStat[] = bucketDefs.map((def) => {
    const matched = items.filter((it) => def.match(it.titleWordCount));
    if (matched.length === 0) {
      return {
        bucket: def.bucket,
        labelUk: def.labelUk,
        videoCount: 0,
        medianViews: 0,
        averageOutlierScore: 0,
        hitRatePercent: 0,
      };
    }
    const sumOutlier = matched.reduce((acc, it) => acc + it.outlierScore, 0);
    const hits = matched.filter((it) => it.tier === 'hit').length;
    return {
      bucket: def.bucket,
      labelUk: def.labelUk,
      videoCount: matched.length,
      medianViews: computeMedian(matched.map((it) => it.views)),
      averageOutlierScore: Number((sumOutlier / matched.length).toFixed(2)),
      hitRatePercent: Math.round((hits / matched.length) * 100),
    };
  });

  const availableTags = Array.from(availableTagMap.values()).sort((a, b) =>
    a.localeCompare(b, 'uk-UA'),
  );
  const autoInsights = computeAutoInsights(items, titleLengthStats);

  return {
    items,
    summary,
    tagStats,
    titleLengthStats,
    availableTags,
    autoInsights,
    undatedVideoCount,
  };
}

const PLATFORM_NAMES_UK: Readonly<Record<Platform, string>> = {
  youtube: 'YouTube Shorts',
  tiktok: 'TikTok',
  instagram: 'Instagram Reels',
  facebook: 'Facebook Reels',
};

const WEEKDAY_NAMES_UK: readonly string[] = [
  'Неділя',
  'Понеділок',
  'Вівторок',
  'Середа',
  'Четвер',
  'П’ятниця',
  'Субота',
];

function computeHitStats(items: readonly AnalyzedVideoItem[]): {
  count: number;
  hitPercent: number;
  avgScore: number;
  medianViews: number;
} {
  const count = items.length;
  if (count === 0) {
    return { count: 0, hitPercent: 0, avgScore: 0, medianViews: 0 };
  }
  const hits = items.filter((i) => i.tier === 'hit').length;
  const sumScore = items.reduce((s, i) => s + i.outlierScore, 0);
  return {
    count,
    hitPercent: Math.round((hits / count) * 100),
    avgScore: Number((sumScore / count).toFixed(1)),
    medianViews: computeMedian(items.map((i) => i.views)),
  };
}

export function computeAutoInsights(
  items: readonly AnalyzedVideoItem[],
  titleLengthStats: readonly TitleLengthBucketStat[],
): AutoInsightItem[] {
  if (items.length < 4) {
    return [];
  }

  const insights: AutoInsightItem[] = [];

  // 1. Short vs Long titles
  const shortStat = titleLengthStats.find((s) => s.bucket === 'short');
  const longStat = titleLengthStats.find((s) => s.bucket === 'long');
  if (shortStat && longStat && shortStat.videoCount >= 3 && longStat.videoCount >= 3) {
    if (
      shortStat.hitRatePercent >= longStat.hitRatePercent + 3 ||
      shortStat.averageOutlierScore >= longStat.averageOutlierScore + 0.5
    ) {
      insights.push({
        id: 'title-length',
        kind: 'positive',
        title: 'Короткі підписи (1–3 слова) дають більше зальотів',
        detail: `У вас ${String(shortStat.hitRatePercent)}% зальотів (${String(shortStat.averageOutlierScore)}×) на коротких назвах проти ${String(longStat.hitRatePercent)}% (${String(longStat.averageOutlierScore)}×) на довгих (8+ слів).`,
      });
    } else if (
      longStat.hitRatePercent >= shortStat.hitRatePercent + 3 ||
      longStat.averageOutlierScore >= shortStat.averageOutlierScore + 0.5
    ) {
      insights.push({
        id: 'title-length',
        kind: 'positive',
        title: 'Довші підписи з контекстом працюють краще',
        detail: `Назви з 8+ слів дають ${String(longStat.hitRatePercent)}% зальотів (${String(longStat.averageOutlierScore)}×) проти ${String(shortStat.hitRatePercent)}% на коротких (1–3 слова).`,
      });
    }
  }

  // 2. Questions & Ellipsis hooks (?, …, ...)
  const hookItems = items.filter(
    (it) => it.title !== null && /(\?|…|\.\.\.)/.test(it.title),
  );
  const plainItems = items.filter(
    (it) => it.title !== null && !/(\?|…|\.\.\.)/.test(it.title),
  );
  if (hookItems.length >= 3 && plainItems.length >= 3) {
    const hookStat = computeHitStats(hookItems);
    const plainStat = computeHitStats(plainItems);
    if (hookStat.hitPercent >= plainStat.hitPercent + 3) {
      insights.push({
        id: 'hook-punctuation',
        kind: 'positive',
        title: 'Питання (?) та інтрига (…) дають більше зальотів',
        detail: `${String(hookStat.hitPercent)}% зальотів (${String(hookStat.avgScore)}× у середньому) проти ${String(plainStat.hitPercent)}% (${String(plainStat.avgScore)}×) у звичайних назв.`,
      });
    } else if (hookStat.avgScore >= plainStat.avgScore + 0.6) {
      insights.push({
        id: 'hook-punctuation',
        kind: 'positive',
        title: 'Питання (?) та інтрига (…) дають сильніші піки',
        detail: `Середній індекс таких роликів — ${String(hookStat.avgScore)}× проти ${String(plainStat.avgScore)}× у звичайних назв (зальоти: ${String(hookStat.hitPercent)}% vs ${String(plainStat.hitPercent)}%).`,
      });
    } else if (plainStat.hitPercent >= hookStat.hitPercent + 5) {
      insights.push({
        id: 'hook-punctuation',
        kind: 'info',
        title: 'Прямі назви без знаків питання заходять стабільніше',
        detail: `Звичайні підписи дають ${String(plainStat.hitPercent)}% зальотів проти ${String(hookStat.hitPercent)}% у заголовків із «?» чи «…».`,
      });
    }
  }

  // 3. Cross-platform hit rate comparison
  const platformGroups = PLATFORMS.map((p) => ({
    platform: p,
    stat: computeHitStats(items.filter((i) => i.platform === p)),
  })).filter((g) => g.stat.count >= 3);

  if (platformGroups.length >= 2) {
    platformGroups.sort((a, b) => {
      if (b.stat.hitPercent !== a.stat.hitPercent) {
        return b.stat.hitPercent - a.stat.hitPercent;
      }
      return b.stat.medianViews - a.stat.medianViews;
    });
    const best = platformGroups[0];
    const second = platformGroups[1];
    if (best && second && best.stat.hitPercent >= second.stat.hitPercent + 4) {
      insights.push({
        id: 'platform-edge',
        kind: 'info',
        title: `${PLATFORM_NAMES_UK[best.platform]} зараз дає вищий % зальотів`,
        detail: `${PLATFORM_NAMES_UK[best.platform]}: ${String(best.stat.hitPercent)}% зальотів (медіана ${String(best.stat.medianViews)}) проти ${String(second.stat.hitPercent)}% на ${PLATFORM_NAMES_UK[second.platform]}.`,
      });
    }
  }

  // 4. Best weekday by median views
  const byWeekday = new Map<number, number[]>();
  for (const it of items) {
    const iso = extractIsoCalendarDate(it.publishedAt);
    if (!iso) {
      continue;
    }
    const [yStr, mStr, dStr] = iso.split('-');
    const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
    const wd = dt.getUTCDay();
    const list = byWeekday.get(wd) ?? [];
    list.push(it.views);
    byWeekday.set(wd, list);
  }

  const weekdayStats = Array.from(byWeekday.entries())
    .filter(([, viewsList]) => viewsList.length >= 3)
    .map(([day, viewsList]) => ({
      day,
      count: viewsList.length,
      median: computeMedian(viewsList),
    }))
    .sort((a, b) => b.median - a.median);

  const bestDay = weekdayStats[0];
  const worstDay = weekdayStats[weekdayStats.length - 1];
  if (
    weekdayStats.length >= 2 &&
    bestDay &&
    worstDay &&
    bestDay.median > worstDay.median * 1.25
  ) {
    const dayName = WEEKDAY_NAMES_UK[bestDay.day] ?? '';
    insights.push({
      id: 'best-weekday',
      kind: 'info',
      title: `${dayName} — найсильніший день публікацій`,
      detail: `Медіана у цей день — ${String(bestDay.median)} перегл. (${String(bestDay.count)} відео), тоді як у найслабший день — ${String(worstDay.median)}.`,
    });
  }

  return insights.slice(0, 4);
}
