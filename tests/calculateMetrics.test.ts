import { describe, expect, it } from 'vitest';

import {
  calculateMetrics,
  calculateMetricsDiff,
  detectPlatformFromUrl,
} from '../src/core/calculateMetrics.js';

describe('calculateMetrics', () => {
  it('returns zeroed metrics for an empty video list', () => {
    expect(calculateMetrics([])).toEqual({
      totalViews: 0,
      videoCount: 0,
      averageViews: 0,
      topVideo: null,
    });
  });

  it('calculates totalViews, videoCount, rounded averageViews, and topVideo', () => {
    const summary = calculateMetrics([
      { views: 1_200, title: 'Video 1' },
      { views: 15_500, title: '  Viral Short  ', url: 'https://youtube.com/shorts/abc' },
      { views: 3_101, title: 'Video 3' },
    ]);

    expect(summary).toEqual({
      totalViews: 19_801,
      videoCount: 3,
      averageViews: 6_600,
      topVideo: {
        views: 15_500,
        title: 'Viral Short',
        url: 'https://youtube.com/shorts/abc',
      },
    });
  });

  it('throws RangeError on negative or non-finite views', () => {
    expect(() => calculateMetrics([{ views: -10 }])).toThrow(RangeError);
    expect(() => calculateMetrics([{ views: Number.NaN }])).toThrow(RangeError);
  });
});

describe('calculateMetricsDiff', () => {
  it('returns null when previous snapshot is null', () => {
    expect(
      calculateMetricsDiff({ totalViews: 10_000, videoCount: 5, averageViews: 2_000 }, null),
    ).toBeNull();
  });

  it('calculates positive and negative deltas accurately', () => {
    const diff = calculateMetricsDiff(
      { totalViews: 25_000, videoCount: 6, averageViews: 4_167 },
      { totalViews: 10_800, videoCount: 4, averageViews: 2_700 },
    );

    expect(diff).toEqual({
      totalViewsDelta: 14_200,
      videoCountDelta: 2,
      averageViewsDelta: 1_467,
    });
  });
});

describe('detectPlatformFromUrl', () => {
  it('detects TikTok, YouTube, Instagram, and Facebook URLs', () => {
    expect(detectPlatformFromUrl('https://www.tiktok.com/@creator')).toBe('tiktok');
    expect(detectPlatformFromUrl('vm.tiktok.com/ZM12345/')).toBe('tiktok');
    expect(detectPlatformFromUrl('https://www.youtube.com/@channel/shorts')).toBe('youtube');
    expect(detectPlatformFromUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('youtube');
    expect(detectPlatformFromUrl('https://www.instagram.com/creator/reels/')).toBe('instagram');
    expect(detectPlatformFromUrl('https://www.facebook.com/creator/reels/')).toBe('facebook');
    expect(detectPlatformFromUrl('https://fb.watch/xyz/')).toBe('facebook');
  });

  it('returns null for unsupported or empty URLs', () => {
    expect(detectPlatformFromUrl('')).toBeNull();
    expect(detectPlatformFromUrl('https://example.com/profile')).toBeNull();
    expect(detectPlatformFromUrl('not a valid url at all :::')).toBeNull();
  });
});
