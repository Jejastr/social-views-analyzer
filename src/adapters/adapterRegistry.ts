import { detectPlatformFromUrl } from '../core/calculateMetrics.js';
import type { Platform } from '../core/types.js';
import { FacebookAdapter } from './facebookAdapter.js';
import { InstagramAdapter } from './instagramAdapter.js';
import { TikTokAdapter } from './tiktokAdapter.js';
import {
  loadAdapterConfigFromEnv,
  PlatformAdapterError,
  type AdapterEnvConfig,
  type FetchLike,
  type PlatformAdapter,
} from './types.js';
import { YouTubeAdapter } from './youtubeAdapter.js';
import { YtDlpRunner, type CommandExecutor } from './ytDlpRunner.js';

export interface CreateAdapterRegistryOptions extends AdapterEnvConfig {
  fetchFn?: FetchLike;
  execCommand?: CommandExecutor;
}

export class AdapterRegistry {
  private readonly adapters = new Map<Platform, PlatformAdapter>();

  public constructor(initialAdapters: readonly PlatformAdapter[] = []) {
    for (const adapter of initialAdapters) {
      this.adapters.set(adapter.platform, adapter);
    }
  }

  public registerAdapter(adapter: PlatformAdapter): void {
    this.adapters.set(adapter.platform, adapter);
  }

  public getAdapter(platform: Platform): PlatformAdapter {
    const adapter = this.adapters.get(platform);
    if (!adapter) {
      throw new Error(`No PlatformAdapter registered for platform "${platform}".`);
    }
    return adapter;
  }

  public resolveAdapterForUrl(url: string): PlatformAdapter {
    const platform = detectPlatformFromUrl(url);
    if (platform === null) {
      throw new PlatformAdapterError({
        code: 'UNSUPPORTED_URL',
        platform: 'tiktok',
        message: `Could not detect a supported platform for URL: "${url}"`,
        userMessageUk:
          'Не вдалося визначити підтримувану соцмережу за цим посиланням (підтримуються TikTok, YouTube, Instagram, Facebook).',
        fallbackRecommended: false,
      });
    }
    return this.getAdapter(platform);
  }
}

export function createDefaultAdapterRegistry(
  options?: CreateAdapterRegistryOptions,
): AdapterRegistry {
  const resolvedConfig: CreateAdapterRegistryOptions = {
    ...loadAdapterConfigFromEnv(),
    ...options,
  };

  const sharedYtDlp = new YtDlpRunner({
    ...(resolvedConfig.ytDlpPath !== undefined
      ? { ytDlpPath: resolvedConfig.ytDlpPath }
      : {}),
    ...(resolvedConfig.ytDlpTimeoutMs !== undefined
      ? { timeoutMs: resolvedConfig.ytDlpTimeoutMs }
      : {}),
    ...(resolvedConfig.execCommand !== undefined
      ? { execCommand: resolvedConfig.execCommand }
      : {}),
  });

  const youtubeAdapter = new YouTubeAdapter({
    ...(resolvedConfig.youtubeApiKey !== undefined
      ? { youtubeApiKey: resolvedConfig.youtubeApiKey }
      : {}),
    ytDlpRunner: sharedYtDlp,
    ...(resolvedConfig.fetchFn !== undefined ? { fetchFn: resolvedConfig.fetchFn } : {}),
  });

  const tiktokAdapter = new TikTokAdapter({
    ytDlpRunner: sharedYtDlp,
  });

  const instagramAdapter = new InstagramAdapter({
    ...(resolvedConfig.metaAccessToken !== undefined
      ? { metaAccessToken: resolvedConfig.metaAccessToken }
      : {}),
    ...(resolvedConfig.instagramBusinessAccountId !== undefined
      ? { instagramBusinessAccountId: resolvedConfig.instagramBusinessAccountId }
      : {}),
    ...(resolvedConfig.metaGraphApiVersion !== undefined
      ? { graphApiVersion: resolvedConfig.metaGraphApiVersion }
      : {}),
    ...(resolvedConfig.fetchFn !== undefined ? { fetchFn: resolvedConfig.fetchFn } : {}),
  });

  const facebookAdapter = new FacebookAdapter({
    ...(resolvedConfig.metaAccessToken !== undefined
      ? { metaAccessToken: resolvedConfig.metaAccessToken }
      : {}),
    ...(resolvedConfig.facebookPageId !== undefined
      ? { facebookPageId: resolvedConfig.facebookPageId }
      : {}),
    ...(resolvedConfig.metaGraphApiVersion !== undefined
      ? { graphApiVersion: resolvedConfig.metaGraphApiVersion }
      : {}),
    ...(resolvedConfig.fetchFn !== undefined ? { fetchFn: resolvedConfig.fetchFn } : {}),
  });

  return new AdapterRegistry([
    youtubeAdapter,
    tiktokAdapter,
    instagramAdapter,
    facebookAdapter,
  ]);
}
