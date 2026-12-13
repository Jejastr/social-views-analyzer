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
  maxHits = 4,
  maxUnderperform = 2,
): ScopeVideoSelection {
  const candidates = items.filter(
    (item) => typeof item.url === 'string' && item.url.trim().length > 0,
  );
  if (candidates.length === 0) {
    return { hits: [], underperformers: [], ordered: [] };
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

  const underperformers: AnalyzedVideoItem[] = [];
  const weakest = [...candidates].sort(
    (a, b) => a.outlierScore - b.outlierScore || a.views - b.views,
  );

  for (const item of weakest) {
    if (underperformers.length >= maxUnderperform) {
      break;
    }
    if (tryPick(item)) {
      underperformers.push(item);
    }
  }

  const ordered: Array<{ item: AnalyzedVideoItem; role: 'hit' | 'underperform' }> = [
    ...hits.map((item) => ({ item, role: 'hit' as const })),
    ...underperformers.map((item) => ({ item, role: 'underperform' as const })),
  ];

  return { hits, underperformers, ordered };
}
