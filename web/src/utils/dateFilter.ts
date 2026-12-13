import type { StoredVideoRecord, TopVideoSummary } from '../types.js';

export type VideoDatePreset = 'all' | '7d' | '30d' | 'thisMonth' | 'custom';

export interface VideoDateFilter {
  preset: VideoDatePreset;
  fromDate?: string;
  toDate?: string;
}

export interface FilteredVideosResult {
  videos: StoredVideoRecord[];
  undatedCount: number;
  isFiltered: boolean;
  periodLabelUk: string | null;
}

export interface FilteredVideoMetrics {
  totalViews: number;
  videoCount: number;
  averageViews: number;
  topVideo: TopVideoSummary | null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getLocalTodayIsoDate(now: Date = new Date()): string {
  return `${String(now.getFullYear())}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/**
 * Extracts a location-agnostic `YYYY-MM-DD` calendar date without UTC midnight drift
 * on plain calendar strings (`"2026-12-08"` or `"20261208"`).
 */
export function extractIsoCalendarDate(
  publishedAt: string | null | undefined,
): string | null {
  if (!publishedAt) {
    return null;
  }
  const trimmed = publishedAt.trim();
  if (trimmed.length === 0) {
    return null;
  }

  // Plain ISO calendar date (YYYY-MM-DD): keep exact year-month-day without `new Date()`
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // Compact yt-dlp upload_date (YYYYMMDD)
  if (/^\d{8}$/.test(trimmed)) {
    return `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
  }

  // ISO string starting with YYYY-MM-DDT... with an explicit offset or Z:
  // If it carries a non-UTC offset like 2026-12-08T00:00:00-08:00 (YouTube publishDate),
  // its leading YYYY-MM-DD is the creator's calendar publish date unless it ends in Z.
  const leadingIso = /^(\d{4}-\d{2}-\d{2})T/.exec(trimmed);
  if (leadingIso?.[1] && !trimmed.endsWith('Z') && !trimmed.endsWith('z')) {
    return leadingIso[1];
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return leadingIso?.[1] ?? null;
  }

  return `${String(parsed.getFullYear())}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
}

export function formatCalendarDateUk(
  publishedAt: string | null | undefined,
): string {
  const iso = extractIsoCalendarDate(publishedAt);
  if (!iso) {
    return '—';
  }
  const parts = iso.split('-');
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (!year || !month || !day) {
    return iso;
  }
  return `${day}.${month}.${year}`;
}

export function subtractDaysFromIsoDate(isoDate: string, days: number): string {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const utcMs = Date.UTC(year, month - 1, day - days);
  const dt = new Date(utcMs);
  return `${String(dt.getUTCFullYear())}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function resolveDateFilterRange(
  filter: VideoDateFilter,
  referenceTodayIso: string = getLocalTodayIsoDate(),
): { from: string | null; to: string | null; periodLabelUk: string | null } {
  if (filter.preset === 'all') {
    return { from: null, to: null, periodLabelUk: null };
  }

  let minDate: string | null = null;
  let maxDate: string | null = null;
  let periodLabelUk: string | null = null;

  if (filter.preset === '7d') {
    minDate = subtractDaysFromIsoDate(referenceTodayIso, 6);
    maxDate = referenceTodayIso;
    periodLabelUk = 'Останні 7 днів';
  } else if (filter.preset === '30d') {
    minDate = subtractDaysFromIsoDate(referenceTodayIso, 29);
    maxDate = referenceTodayIso;
    periodLabelUk = 'Останні 30 днів';
  } else if (filter.preset === 'thisMonth') {
    minDate = `${referenceTodayIso.slice(0, 7)}-01`;
    maxDate = referenceTodayIso;
    periodLabelUk = 'Цей місяць';
  } else {
    const rawFrom = filter.fromDate?.trim() || null;
    const rawTo = filter.toDate?.trim() || null;
    if (rawFrom && rawTo && rawFrom > rawTo) {
      minDate = rawTo;
      maxDate = rawFrom;
    } else {
      minDate = rawFrom;
      maxDate = rawTo;
    }

    if (!minDate && !maxDate) {
      return { from: null, to: null, periodLabelUk: null };
    }

    if (minDate && maxDate) {
      periodLabelUk = `${formatCalendarDateUk(minDate)} — ${formatCalendarDateUk(maxDate)}`;
    } else if (minDate) {
      periodLabelUk = `Від ${formatCalendarDateUk(minDate)}`;
    } else if (maxDate) {
      periodLabelUk = `До ${formatCalendarDateUk(maxDate)}`;
    }
  }

  return {
    from: minDate,
    to: maxDate,
    periodLabelUk,
  };
}

export function filterVideosByDate(
  videos: readonly StoredVideoRecord[],
  filter: VideoDateFilter,
  referenceTodayIso: string = getLocalTodayIsoDate(),
): FilteredVideosResult {
  const { from: minDate, to: maxDate, periodLabelUk } = resolveDateFilterRange(
    filter,
    referenceTodayIso,
  );
  if (minDate === null && maxDate === null) {
    return {
      videos: [...videos],
      undatedCount: 0,
      isFiltered: false,
      periodLabelUk: null,
    };
  }

  let undatedCount = 0;
  const matched: StoredVideoRecord[] = [];

  for (const vid of videos) {
    const calDate = extractIsoCalendarDate(vid.publishedAt);
    if (calDate === null) {
      undatedCount += 1;
      continue;
    }
    if (minDate !== null && calDate < minDate) {
      continue;
    }
    if (maxDate !== null && calDate > maxDate) {
      continue;
    }
    matched.push(vid);
  }

  return {
    videos: matched,
    undatedCount,
    isFiltered: true,
    periodLabelUk,
  };
}

export function computeFilteredVideoMetrics(
  videos: readonly StoredVideoRecord[],
): FilteredVideoMetrics {
  if (videos.length === 0) {
    return {
      totalViews: 0,
      videoCount: 0,
      averageViews: 0,
      topVideo: null,
    };
  }

  let totalViews = 0;
  let topRecord: StoredVideoRecord | null = null;

  for (const vid of videos) {
    totalViews += vid.views;
    if (topRecord === null || vid.views > topRecord.views) {
      topRecord = vid;
    }
  }

  const videoCount = videos.length;
  const averageViews = Math.round(totalViews / videoCount);

  return {
    totalViews,
    videoCount,
    averageViews,
    topVideo: topRecord
      ? {
          views: topRecord.views,
          title: topRecord.title,
          url: topRecord.url,
        }
      : null,
  };
}
