import { extractIsoCalendarDate } from './dateUtils.js';
import {
  PLATFORMS,
  type Account,
  type AnalyzedVideoItem,
  type AutoInsightItem,
  type ContentAnalyzerResponse,
  type ContentAnalyzerSummary,
  type CrossPostComparisonItem,
  type CrossPostPlatformEntry,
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
  const crossPosts = computeCrossPostComparisons(items);

  return {
    items,
    summary,
    tagStats,
    titleLengthStats,
    availableTags,
    autoInsights,
    crossPosts,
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
  _titleLengthStats?: readonly TitleLengthBucketStat[],
): AutoInsightItem[] {
  if (items.length < 4) {
    return [];
  }

  const insights: AutoInsightItem[] = [];

  // Cross-platform hit rate comparison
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
        title: `${PLATFORM_NAMES_UK[best.platform]} зараз працює найкраще`,
        detail: `На ${PLATFORM_NAMES_UK[best.platform]} успішних відео ${String(best.stat.hitPercent)}% (зазвичай ${String(best.stat.medianViews)} перегл.) проти ${String(second.stat.hitPercent)}% на ${PLATFORM_NAMES_UK[second.platform]}.`,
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
      title: `${dayName} — найкращий день для публікацій`,
      detail: `У цей день відео зазвичай набирають ${String(bestDay.median)} перегл. (${String(bestDay.count)} відео), а у найслабший день — ${String(worstDay.median)}.`,
    });
  }

  return insights.slice(0, 4);
}

export interface ScopeVideoSelection {
  hits: AnalyzedVideoItem[];
  underperformers: AnalyzedVideoItem[];
  ordered: Array<{ item: AnalyzedVideoItem; role: 'hit' | 'underperform' }>;
}

function normalizeDedupTitle(title: string | null): string | null {
  if (!title) {
    return null;
  }
  const normalized = title.toLocaleLowerCase('uk-UA').replace(/\s+/g, ' ').trim();
  return normalized.length >= 6 ? normalized : null;
}

export function selectVideosForScopeReview(
  items: readonly AnalyzedVideoItem[],
  maxHits = 3,
  maxUnderperform = 2,
): ScopeVideoSelection {
  const candidates = items.filter(
    (item) => typeof item.url === 'string' && item.url.trim().length > 0,
  );
  if (candidates.length === 0) {
    return { hits: [], underperformers: [], ordered: [] };
  }

  const hitTitleKeys = new Set<string>();
  for (const item of items) {
    if (item.tier === 'hit') {
      const key = normalizeDedupTitle(item.title);
      if (key !== null) {
        hitTitleKeys.add(key);
      }
    }
  }

  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();

  const tryPick = (item: AnalyzedVideoItem): boolean => {
    const uniqueKey = `${String(item.accountId)}:${item.videoKey}`;
    if (seenIds.has(uniqueKey)) {
      return false;
    }
    const dedupTitle = normalizeDedupTitle(item.title);
    if (dedupTitle !== null && seenTitles.has(dedupTitle)) {
      return false;
    }
    seenIds.add(uniqueKey);
    if (dedupTitle !== null) {
      seenTitles.add(dedupTitle);
    }
    return true;
  };

  const hits: AnalyzedVideoItem[] = [];
  const strongest = [...candidates]
    .filter((item) => item.views > 0)
    .sort((a, b) => b.outlierScore - a.outlierScore || b.views - a.views);

  for (const item of strongest) {
    if (hits.length >= maxHits) {
      break;
    }
    if (tryPick(item)) {
      hits.push(item);
    }
  }

  const hitAccountIds = new Set(hits.map((h) => h.accountId));
  const isNotHitCopy = (item: AnalyzedVideoItem): boolean => {
    const key = normalizeDedupTitle(item.title);
    return key === null || !hitTitleKeys.has(key);
  };
  const byWeakest = (a: AnalyzedVideoItem, b: AnalyzedVideoItem): number =>
    a.outlierScore - b.outlierScore || a.views - b.views;

  const tier1 = candidates
    .filter((item) => {
      if (!hitAccountIds.has(item.accountId) || !isNotHitCopy(item)) {
        return false;
      }
      const minFairViews = Math.min(
        30,
        Math.max(10, Math.floor(item.channelMedianViews * 0.05)),
      );
      return item.views >= minFairViews;
    })
    .sort(byWeakest);

  const tier2 = candidates
    .filter((item) => item.views > 0 && isNotHitCopy(item))
    .sort(byWeakest);

  const tier3 = [...candidates].sort(byWeakest);

  const underperformers: AnalyzedVideoItem[] = [];
  for (const pool of [tier1, tier2, tier3]) {
    for (const item of pool) {
      if (underperformers.length >= maxUnderperform) {
        break;
      }
      if (tryPick(item)) {
        underperformers.push(item);
      }
    }
    if (underperformers.length >= maxUnderperform) {
      break;
    }
  }

  const ordered: Array<{ item: AnalyzedVideoItem; role: 'hit' | 'underperform' }> = [
    ...hits.map((item) => ({ item, role: 'hit' as const })),
    ...underperformers.map((item) => ({ item, role: 'underperform' as const })),
  ];

  return { hits, underperformers, ordered };
}

export function selectTopViralVideos(
  items: readonly AnalyzedVideoItem[],
  maxHits = 5,
): AnalyzedVideoItem[] {
  const candidates = items.filter(
    (item) =>
      item.views > 0 &&
      typeof item.url === 'string' &&
      item.url.trim().length > 0,
  );
  if (candidates.length === 0) {
    return [];
  }

  const sorted = [...candidates].sort((a, b) => {
    const aHit = a.tier === 'hit' ? 1 : 0;
    const bHit = b.tier === 'hit' ? 1 : 0;
    if (aHit !== bHit) {
      return bHit - aHit;
    }
    return b.outlierScore - a.outlierScore || b.views - a.views;
  });

  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const picked: AnalyzedVideoItem[] = [];

  for (const item of sorted) {
    if (picked.length >= maxHits) {
      break;
    }
    const uniqueKey = `${String(item.accountId)}:${item.videoKey}`;
    if (seenIds.has(uniqueKey)) {
      continue;
    }
    const dedupTitle = normalizeDedupTitle(item.title);
    if (dedupTitle !== null && seenTitles.has(dedupTitle)) {
      continue;
    }
    seenIds.add(uniqueKey);
    if (dedupTitle !== null) {
      seenTitles.add(dedupTitle);
    }
    picked.push(item);
  }

  return picked;
}

export function computeCrossPostComparisons(
  items: readonly AnalyzedVideoItem[],
): CrossPostComparisonItem[] {
  const byTitle = new Map<string, AnalyzedVideoItem[]>();
  for (const item of items) {
    const key = normalizeDedupTitle(item.title);
    if (key === null) {
      continue;
    }
    const group = byTitle.get(key) ?? [];
    group.push(item);
    byTitle.set(key, group);
  }

  const comparisons: CrossPostComparisonItem[] = [];

  for (const group of byTitle.values()) {
    const bestByPlatform = new Map<Platform, AnalyzedVideoItem>();
    for (const item of group) {
      const existing = bestByPlatform.get(item.platform);
      if (
        !existing ||
        item.views > existing.views ||
        (item.views === existing.views && item.outlierScore > existing.outlierScore)
      ) {
        bestByPlatform.set(item.platform, item);
      }
    }

    if (bestByPlatform.size < 2) {
      continue;
    }

    const sortedItems = Array.from(bestByPlatform.values()).sort(
      (a, b) => b.views - a.views || b.outlierScore - a.outlierScore,
    );
    const best = sortedItems[0];
    const worst = sortedItems[sortedItems.length - 1];
    if (!best || !worst) {
      continue;
    }

    const entries: CrossPostPlatformEntry[] = sortedItems.map((it) => ({
      accountId: it.accountId,
      accountName: it.accountName,
      platform: it.platform,
      videoKey: it.videoKey,
      url: it.url,
      views: it.views,
      outlierScore: it.outlierScore,
      ...(it.hasAiReview !== undefined ? { hasAiReview: it.hasAiReview } : {}),
    }));

    const gapMultiplier =
      worst.views > 0
        ? Number((best.views / worst.views).toFixed(1))
        : null;

    comparisons.push({
      title: best.title?.trim() || worst.title?.trim() || 'Без назви',
      bestPlatform: best.platform,
      bestViews: best.views,
      worstViews: worst.views,
      gapMultiplier,
      entries,
    });
  }

  comparisons.sort(
    (a, b) =>
      b.bestViews - b.worstViews - (a.bestViews - a.worstViews) ||
      b.bestViews - a.bestViews,
  );

  return comparisons;
}
