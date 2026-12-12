import { describe, expect, it } from 'vitest';

import type { StoredVideoRecord } from '../web/src/types.js';
import {
  computeFilteredVideoMetrics,
  extractIsoCalendarDate,
  filterVideosByDate,
  formatCalendarDateUk,
} from '../web/src/utils/dateFilter.js';

function makeVideo(
  id: number,
  views: number,
  publishedAt: string | null,
): StoredVideoRecord {
  return {
    id,
    snapshotId: 1,
    position: id - 1,
    externalId: `v_${String(id)}`,
    title: `Video ${String(id)}`,
    url: `https://youtube.com/shorts/v_${String(id)}`,
    views,
    isPinned: false,
    publishedAt,
  };
}

describe('v1.5 Video Publish-Date Filtering & Metrics Recalculation', () => {
  it('extracts location-agnostic calendar dates without UTC midnight drift', () => {
    expect(extractIsoCalendarDate('2026-12-08')).toBe('2026-12-08');
    expect(extractIsoCalendarDate('20261208')).toBe('2026-12-08');
    expect(extractIsoCalendarDate('2026-12-08T00:00:00-08:00')).toBe(
      '2026-12-08',
    );
    expect(extractIsoCalendarDate(null)).toBeNull();
    expect(formatCalendarDateUk('2026-12-08')).toBe('08.12.2026');
    expect(formatCalendarDateUk(null)).toBe('—');
  });

  it('filters videos by 7d, 30d, thisMonth, and custom range and recalculates exact metrics', () => {
    const videos: StoredVideoRecord[] = [
      makeVideo(1, 10_000, '2026-12-12'),
      makeVideo(2, 20_000, '2026-12-08'),
      makeVideo(3, 30_000, '2026-11-25'),
      makeVideo(4, 40_000, '2026-10-10'),
      makeVideo(5, 5_000, null),
    ];

    const today = '2026-12-13';

    const allRes = filterVideosByDate(videos, { preset: 'all' }, today);
    expect(allRes.isFiltered).toBe(false);
    expect(allRes.videos).toHaveLength(5);

    const last7d = filterVideosByDate(videos, { preset: '7d' }, today);
    expect(last7d.isFiltered).toBe(true);
    expect(last7d.undatedCount).toBe(1);
    expect(last7d.videos.map((v) => v.id)).toEqual([1, 2]);

    const metrics7d = computeFilteredVideoMetrics(last7d.videos);
    expect(metrics7d).toMatchObject({
      totalViews: 30_000,
      videoCount: 2,
      averageViews: 15_000,
      topVideo: { views: 20_000, title: 'Video 2' },
    });

    const thisMonth = filterVideosByDate(videos, { preset: 'thisMonth' }, today);
    expect(thisMonth.videos.map((v) => v.id)).toEqual([1, 2]);

    const last30d = filterVideosByDate(videos, { preset: '30d' }, today);
    expect(last30d.videos.map((v) => v.id)).toEqual([1, 2, 3]);

    // Custom reversed range auto-normalizes fromDate / toDate
    const custom = filterVideosByDate(
      videos,
      { preset: 'custom', fromDate: '2026-12-10', toDate: '2026-11-20' },
      today,
    );
    expect(custom.videos.map((v) => v.id)).toEqual([2, 3]);
  });
});
