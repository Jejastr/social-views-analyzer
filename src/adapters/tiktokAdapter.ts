import { detectPlatformFromUrl } from '../core/calculateMetrics.js';
import {
  PlatformAdapterError,
  type AdapterFetchResult,
  type PlatformAdapter,
} from './types.js';
import { YtDlpRunner } from './ytDlpRunner.js';

export interface TikTokAdapterOptions {
  ytDlpRunner?: YtDlpRunner;
}

function normalizeTikTokUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (detectPlatformFromUrl(trimmed) !== 'tiktok') {
    throw new PlatformAdapterError({
      code: 'UNSUPPORTED_URL',
      platform: 'tiktok',
      message: `URL is not a valid TikTok URL: "${rawUrl}"`,
      userMessageUk: 'Вказане посилання не належить до TikTok.',
      fallbackRecommended: false,
    });
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return new URL(withProtocol).toString();
}

export class TikTokAdapter implements PlatformAdapter {
  public readonly platform = 'tiktok' as const;
  private readonly ytDlpRunner: YtDlpRunner;

  public constructor(options: TikTokAdapterOptions = {}) {
    this.ytDlpRunner = options.ytDlpRunner ?? new YtDlpRunner();
  }

  public canHandle(url: string): boolean {
    return detectPlatformFromUrl(url) === 'tiktok';
  }

  public async fetchVideos(url: string): Promise<AdapterFetchResult> {
    const normalizedUrl = normalizeTikTokUrl(url);
    const extracted = await this.ytDlpRunner.extractFlatPlaylist(normalizedUrl, 'tiktok');

    if (extracted.videos.length === 0) {
      throw new PlatformAdapterError({
        code: 'AUTH_REQUIRED',
        platform: 'tiktok',
        message: `TikTok returned zero accessible videos with view counts for ${normalizedUrl}.`,
        userMessageUk:
          'TikTok не повернув перегляди відео автоматично (можливе обмеження доступу або порожній профіль). Скористайтеся швидкою вставкою тексту сторінки (Ctrl+V).',
        fallbackRecommended: true,
      });
    }

    return {
      platform: 'tiktok',
      source: 'auto',
      provider: 'yt-dlp',
      videos: extracted.videos,
      warnings: extracted.warnings,
    };
  }
}
