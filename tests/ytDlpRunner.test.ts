import { describe, expect, it } from 'vitest';

import { PlatformAdapterError } from '../src/adapters/types.js';
import { YtDlpRunner, type CommandExecutor } from '../src/adapters/ytDlpRunner.js';

describe('YtDlpRunner', () => {
  it('parses NDJSON output, numeric and localized string view counts, and collects warnings', async () => {
    const mockExec: CommandExecutor = async (_file, args) => {
      expect(args).toEqual([
        '--flat-playlist',
        '--dump-json',
        '--no-warnings',
        'https://www.youtube.com/@test/shorts',
      ]);
      const lines = [
        JSON.stringify({
          id: 'vid1',
          title: 'First Short',
          webpage_url: 'https://www.youtube.com/shorts/vid1',
          view_count: 14_500,
        }),
        JSON.stringify({
          id: 'vid2',
          title: 'Second Short',
          url: 'https://www.youtube.com/shorts/vid2',
          view_count: '12,5 тис.',
        }),
        JSON.stringify({
          id: 'vid3',
          title: 'Upcoming Short',
          view_count: null,
        }),
      ];
      return { stdout: lines.join('\n'), stderr: '' };
    };

    const runner = new YtDlpRunner({ execCommand: mockExec });
    const result = await runner.extractFlatPlaylist(
      'https://www.youtube.com/@test/shorts',
      'youtube',
    );

    expect(result.videos).toEqual([
      {
        externalId: 'vid1',
        title: 'First Short',
        url: 'https://www.youtube.com/shorts/vid1',
        views: 14_500,
      },
      {
        externalId: 'vid2',
        title: 'Second Short',
        url: 'https://www.youtube.com/shorts/vid2',
        views: 12_500,
      },
    ]);
    expect(result.warnings).toHaveLength(1);
  });

  it('maps ENOENT to TOOL_MISSING with fallbackRecommended=true', async () => {
    const mockExec: CommandExecutor = async () => {
      const err = Object.assign(new Error('spawn yt-dlp ENOENT'), { code: 'ENOENT' });
      throw err;
    };

    const runner = new YtDlpRunner({ execCommand: mockExec });
    await expect(
      runner.extractFlatPlaylist('https://www.tiktok.com/@creator', 'tiktok'),
    ).rejects.toMatchObject({
      name: 'PlatformAdapterError',
      code: 'TOOL_MISSING',
      platform: 'tiktok',
      fallbackRecommended: true,
    } satisfies Partial<PlatformAdapterError>);
  });

  it('maps rate limit (429) and login/captcha errors to RATE_LIMITED and AUTH_REQUIRED', async () => {
    const rateLimitRunner = new YtDlpRunner({
      execCommand: async () => {
        throw Object.assign(new Error('Command failed'), {
          stderr: 'ERROR: HTTP Error 429: Too Many Requests',
        });
      },
    });

    await expect(
      rateLimitRunner.extractFlatPlaylist('https://www.tiktok.com/@creator', 'tiktok'),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      fallbackRecommended: true,
    });

    const authRunner = new YtDlpRunner({
      execCommand: async () => {
        throw Object.assign(new Error('Command failed'), {
          stderr: 'ERROR: Sign in to confirm. Use --cookies-from-browser',
        });
      },
    });

    await expect(
      authRunner.extractFlatPlaylist('https://www.tiktok.com/@creator', 'tiktok'),
    ).rejects.toMatchObject({
      code: 'AUTH_REQUIRED',
      fallbackRecommended: true,
    });
  });

  it('throws PARSE_ERROR when stdout contains non-JSON garbage only', async () => {
    const badJsonRunner = new YtDlpRunner({
      execCommand: async () => ({
        stdout: 'not json line 1\nalso not json',
        stderr: '',
      }),
    });

    await expect(
      badJsonRunner.extractFlatPlaylist('https://www.youtube.com/@c/shorts', 'youtube'),
    ).rejects.toMatchObject({
      code: 'PARSE_ERROR',
      fallbackRecommended: true,
    });
  });
});
