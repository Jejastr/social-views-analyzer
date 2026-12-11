import { describe, expect, it } from 'vitest';

import type { FetchLike } from '../src/adapters/types.js';
import {
  normalizeYouTubeShortsUrl,
  parseIso8601DurationSeconds,
  YouTubeAdapter,
} from '../src/adapters/youtubeAdapter.js';
import { YtDlpRunner } from '../src/adapters/ytDlpRunner.js';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('YouTube helpers', () => {
  it('normalizes YouTube channel URLs to /shorts', () => {
    expect(normalizeYouTubeShortsUrl('https://www.youtube.com/@creator_ua')).toBe(
      'https://www.youtube.com/@creator_ua/shorts',
    );
    expect(normalizeYouTubeShortsUrl('youtube.com/@creator_ua/featured/')).toBe(
      'https://youtube.com/@creator_ua/shorts',
    );
    expect(normalizeYouTubeShortsUrl('https://www.youtube.com/channel/UC12345')).toBe(
      'https://www.youtube.com/channel/UC12345/shorts',
    );
    expect(normalizeYouTubeShortsUrl('https://www.youtube.com/@creator_ua/shorts/')).toBe(
      'https://www.youtube.com/@creator_ua/shorts',
    );
  });

  it('parses ISO-8601 durations accurately', () => {
    expect(parseIso8601DurationSeconds('PT45S')).toBe(45);
    expect(parseIso8601DurationSeconds('PT1M30S')).toBe(90);
    expect(parseIso8601DurationSeconds('PT3M')).toBe(180);
    expect(parseIso8601DurationSeconds('PT12M5S')).toBe(725);
    expect(parseIso8601DurationSeconds('INVALID')).toBeNull();
  });
});

describe('YouTubeAdapter', () => {
  it('uses yt-dlp on normalized /shorts URL when youtubeApiKey is not configured', async () => {
    let capturedUrl = '';
    const runner = new YtDlpRunner({
      execCommand: async (_file, args) => {
        capturedUrl = args[3] ?? '';
        return {
          stdout: JSON.stringify({
            id: 'sh1',
            title: 'Short via yt-dlp',
            webpage_url: 'https://www.youtube.com/shorts/sh1',
            view_count: 25_400,
          }),
          stderr: '',
        };
      },
    });

    const adapter = new YouTubeAdapter({ ytDlpRunner: runner });
    const result = await adapter.fetchVideos('https://www.youtube.com/@mychannel');

    expect(capturedUrl).toBe('https://www.youtube.com/@mychannel/shorts');
    expect(result.provider).toBe('yt-dlp');
    expect(result.videos).toEqual([
      {
        externalId: 'sh1',
        title: 'Short via yt-dlp',
        url: 'https://www.youtube.com/shorts/sh1',
        views: 25_400,
      },
    ]);
  });

  it('resolves exact view counts via YouTube InnerTube player when flat-playlist omits view_count', async () => {
    const runner = new YtDlpRunner({
      execCommand: async () => ({
        stdout: [
          JSON.stringify({
            id: 'rkHlUZt9hnA',
            title: 'Кстаті',
            webpage_url: 'https://www.youtube.com/shorts/rkHlUZt9hnA',
          }),
          JSON.stringify({
            id: 'JsAoay-P98o',
            title: 'Жесть',
            webpage_url: 'https://www.youtube.com/shorts/JsAoay-P98o',
          }),
        ].join('\n'),
        stderr: '',
      }),
    });

    const mockFetch: FetchLike = async (input, init) => {
      expect(String(input)).toContain('/youtubei/v1/player');
      const body = JSON.parse(String(init?.body ?? '{}')) as { videoId?: string };
      if (body.videoId === 'rkHlUZt9hnA') {
        return jsonResponse({
          videoDetails: { videoId: 'rkHlUZt9hnA', title: 'Кстаті', viewCount: '946' },
        });
      }
      return jsonResponse({
        videoDetails: { videoId: 'JsAoay-P98o', title: 'Жесть', viewCount: '1380' },
      });
    };

    const adapter = new YouTubeAdapter({ ytDlpRunner: runner, fetchFn: mockFetch });
    const result = await adapter.fetchVideos('https://youtube.com/@budnibezfiltriv?si=R123');

    expect(result.provider).toBe('yt-dlp');
    expect(result.warnings).toEqual([]);
    expect(result.videos).toEqual([
      {
        externalId: 'rkHlUZt9hnA',
        title: 'Кстаті',
        url: 'https://www.youtube.com/shorts/rkHlUZt9hnA',
        views: 946,
      },
      {
        externalId: 'JsAoay-P98o',
        title: 'Жесть',
        url: 'https://www.youtube.com/shorts/JsAoay-P98o',
        views: 1_380,
      },
    ]);
  });

  it('uses official YouTube Data API v3 when youtubeApiKey is provided and filters Shorts <= 180s', async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes('/channels?')) {
        expect(url).toContain('forHandle=%40creator_ua');
        return jsonResponse({
          items: [
            {
              contentDetails: {
                relatedPlaylists: { uploads: 'UU_UPLOADS_1' },
              },
            },
          ],
        });
      }

      if (url.includes('/playlistItems?')) {
        return jsonResponse({
          items: [
            { contentDetails: { videoId: 'short_1' } },
            { contentDetails: { videoId: 'long_video_2' } },
            { contentDetails: { videoId: 'short_3' } },
          ],
        });
      }

      if (url.includes('/videos?')) {
        return jsonResponse({
          items: [
            {
              id: 'short_1',
              snippet: { title: 'Short #1' },
              statistics: { viewCount: '18400' },
              contentDetails: { duration: 'PT58S' },
            },
            {
              id: 'long_video_2',
              snippet: { title: 'Full 15m Podcast' },
              statistics: { viewCount: '99000' },
              contentDetails: { duration: 'PT15M10S' },
            },
            {
              id: 'short_3',
              snippet: { title: '3-Min Short' },
              statistics: { viewCount: '7600' },
              contentDetails: { duration: 'PT3M' },
            },
          ],
        });
      }

      return jsonResponse({ error: { message: 'Unexpected endpoint' } }, 500);
    };

    const adapter = new YouTubeAdapter({
      youtubeApiKey: 'test-yt-key',
      fetchFn: mockFetch,
    });

    const result = await adapter.fetchVideos('https://www.youtube.com/@creator_ua');
    expect(result.provider).toBe('youtube-api');
    expect(result.videos).toEqual([
      {
        externalId: 'short_1',
        title: 'Short #1',
        url: 'https://www.youtube.com/shorts/short_1',
        views: 18_400,
      },
      {
        externalId: 'short_3',
        title: '3-Min Short',
        url: 'https://www.youtube.com/shorts/short_3',
        views: 7_600,
      },
    ]);
  });

  it('maps YouTube Data API quota errors to RATE_LIMITED with fallbackRecommended=true', async () => {
    const mockFetch: FetchLike = async () =>
      jsonResponse(
        {
          error: {
            code: 403,
            message: 'The request cannot be completed because you have exceeded your quota.',
          },
        },
        403,
      );

    const adapter = new YouTubeAdapter({
      youtubeApiKey: 'test-yt-key',
      fetchFn: mockFetch,
    });

    await expect(
      adapter.fetchVideos('https://www.youtube.com/@creator_ua'),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      platform: 'youtube',
      fallbackRecommended: true,
    });
  });
});
