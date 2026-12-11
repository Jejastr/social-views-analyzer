import type {
  MetricsDiff,
  MetricsSummary,
  Platform,
  TopVideoSummary,
  VideoEntry,
} from './types.js';

/**
 * Calculates aggregated view metrics (`totalViews`, `videoCount`, `averageViews`, `topVideo`)
 * for a collection of videos.
 */
export function calculateMetrics(videos: readonly VideoEntry[]): MetricsSummary {
  if (videos.length === 0) {
    return {
      totalViews: 0,
      videoCount: 0,
      averageViews: 0,
      topVideo: null,
    };
  }

  let totalViews = 0;
  let topEntry: VideoEntry | null = null;

  for (const video of videos) {
    if (!Number.isFinite(video.views) || video.views < 0) {
      throw new RangeError(`Invalid video views value: ${String(video.views)}`);
    }
    const normalizedViews = Math.round(video.views);
    totalViews += normalizedViews;

    if (topEntry === null || normalizedViews > Math.round(topEntry.views)) {
      topEntry = video;
    }
  }

  const videoCount = videos.length;
  const averageViews = Math.round(totalViews / videoCount);

  const topVideo: TopVideoSummary | null =
    topEntry === null
      ? null
      : {
          views: Math.round(topEntry.views),
          title: topEntry.title?.trim() || null,
          url: topEntry.url?.trim() || null,
        };

  return {
    totalViews,
    videoCount,
    averageViews,
    topVideo,
  };
}

/**
 * Calculates the delta between the current snapshot metrics and a previous snapshot.
 * Returns `null` when there is no previous snapshot.
 */
export function calculateMetricsDiff(
  current: Pick<MetricsSummary, 'totalViews' | 'videoCount' | 'averageViews'>,
  previous: Pick<MetricsSummary, 'totalViews' | 'videoCount' | 'averageViews'> | null,
): MetricsDiff | null {
  if (previous === null) {
    return null;
  }

  return {
    totalViewsDelta: current.totalViews - previous.totalViews,
    videoCountDelta: current.videoCount - previous.videoCount,
    averageViewsDelta: current.averageViews - previous.averageViews,
  };
}

/**
 * Automatically detects the social platform (`tiktok`, `youtube`, `instagram`, `facebook`)
 * from an account/profile URL. Returns `null` if unknown or invalid.
 */
export function detectPlatformFromUrl(rawUrl: string): Platform | null {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let hostname: string;
  try {
    hostname = new URL(withProtocol).hostname.toLowerCase();
  } catch {
    return null;
  }

  if (hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com')) {
    return 'tiktok';
  }

  if (
    hostname === 'youtube.com' ||
    hostname.endsWith('.youtube.com') ||
    hostname === 'youtu.be'
  ) {
    return 'youtube';
  }

  if (hostname === 'instagram.com' || hostname.endsWith('.instagram.com')) {
    return 'instagram';
  }

  if (
    hostname === 'facebook.com' ||
    hostname.endsWith('.facebook.com') ||
    hostname === 'fb.com' ||
    hostname.endsWith('.fb.com') ||
    hostname === 'fb.watch'
  ) {
    return 'facebook';
  }

  return null;
}
