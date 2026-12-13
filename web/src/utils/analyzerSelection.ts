import type { AnalyzedVideoItem } from '../types';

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
