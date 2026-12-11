import { describe, expect, it } from 'vitest';

import { TikTokAdapter } from '../src/adapters/tiktokAdapter.js';
import { YtDlpRunner } from '../src/adapters/ytDlpRunner.js';

describe('TikTokAdapter', () => {
  it('fetches TikTok profile videos via YtDlpRunner', async () => {
    const runner = new YtDlpRunner({
      execCommand: async () => ({
        stdout: [
          JSON.stringify({
            id: 'tt1',
            title: 'TikTok Clip 1',
            webpage_url: 'https://www.tiktok.com/@user/video/1',
            view_count: 54_000,
          }),
          JSON.stringify({
            id: 'tt2',
            title: 'TikTok Clip 2',
            webpage_url: 'https://www.tiktok.com/@user/video/2',
            view_count: 11_200,
          }),
        ].join('\n'),
        stderr: '',
      }),
    });

    const adapter = new TikTokAdapter({ ytDlpRunner: runner });
    expect(adapter.canHandle('https://www.tiktok.com/@user')).toBe(true);
    expect(adapter.canHandle('https://www.instagram.com/user')).toBe(false);

    const result = await adapter.fetchVideos('tiktok.com/@user');
    expect(result.platform).toBe('tiktok');
    expect(result.provider).toBe('yt-dlp');
    expect(result.videos).toHaveLength(2);
    expect(result.videos[0]?.views).toBe(54_000);
  });

  it('throws AUTH_REQUIRED with fallbackRecommended=true when TikTok returns zero videos', async () => {
    const runner = new YtDlpRunner({
      execCommand: async () => ({ stdout: '', stderr: '' }),
    });

    const adapter = new TikTokAdapter({ ytDlpRunner: runner });
    await expect(
      adapter.fetchVideos('https://www.tiktok.com/@user'),
    ).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      platform: 'tiktok',
      fallbackRecommended: true,
    });
  });

  it('throws UNSUPPORTED_URL for non-TikTok URLs', async () => {
    const adapter = new TikTokAdapter();
    await expect(
      adapter.fetchVideos('https://www.youtube.com/@user'),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_URL',
      platform: 'tiktok',
      fallbackRecommended: false,
    });
  });
});
