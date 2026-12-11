import type { Platform, VideoEntry } from '../core/types.js';

export type AdapterProvider = 'youtube-api' | 'yt-dlp' | 'meta-graph-api';

export type AdapterErrorCode =
  | 'AUTH_REQUIRED'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'TOOL_MISSING'
  | 'CONFIG_MISSING'
  | 'NETWORK_ERROR'
  | 'PARSE_ERROR'
  | 'UNSUPPORTED_URL';

const DEFAULT_FALLBACK_CODES: ReadonlySet<AdapterErrorCode> = new Set<AdapterErrorCode>([
  'AUTH_REQUIRED',
  'RATE_LIMITED',
  'TOOL_MISSING',
  'CONFIG_MISSING',
]);

export interface PlatformAdapterErrorOptions {
  code: AdapterErrorCode;
  platform: Platform;
  message: string;
  userMessageUk: string;
  fallbackRecommended?: boolean;
  cause?: unknown;
}

export class PlatformAdapterError extends Error {
  public readonly code: AdapterErrorCode;
  public readonly platform: Platform;
  public readonly fallbackRecommended: boolean;
  public readonly userMessageUk: string;
  public override readonly cause?: unknown;

  public constructor(options: PlatformAdapterErrorOptions) {
    super(options.message);
    this.name = 'PlatformAdapterError';
    this.code = options.code;
    this.platform = options.platform;
    this.userMessageUk = options.userMessageUk;
    this.fallbackRecommended =
      options.fallbackRecommended ?? DEFAULT_FALLBACK_CODES.has(options.code);
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export interface AdapterFetchResult {
  platform: Platform;
  source: 'auto';
  provider: AdapterProvider;
  videos: VideoEntry[];
  warnings: string[];
}

export interface PlatformAdapter {
  readonly platform: Platform;
  canHandle(url: string): boolean;
  fetchVideos(url: string): Promise<AdapterFetchResult>;
}

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface AdapterEnvConfig {
  ytDlpPath?: string;
  ytDlpTimeoutMs?: number;
  youtubeApiKey?: string;
  metaAccessToken?: string;
  instagramBusinessAccountId?: string;
  facebookPageId?: string;
  metaGraphApiVersion?: string;
}

export function loadAdapterConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): AdapterEnvConfig {
  const rawTimeout = env.YTDLP_TIMEOUT_MS?.trim();
  const parsedTimeout = rawTimeout ? Number(rawTimeout) : undefined;
  const ytDlpTimeoutMs =
    parsedTimeout !== undefined && Number.isFinite(parsedTimeout) && parsedTimeout > 0
      ? Math.round(parsedTimeout)
      : undefined;

  return {
    ...(env.YTDLP_PATH?.trim() ? { ytDlpPath: env.YTDLP_PATH.trim() } : {}),
    ...(ytDlpTimeoutMs !== undefined ? { ytDlpTimeoutMs } : {}),
    ...(env.YOUTUBE_API_KEY?.trim() ? { youtubeApiKey: env.YOUTUBE_API_KEY.trim() } : {}),
    ...(env.META_ACCESS_TOKEN?.trim()
      ? { metaAccessToken: env.META_ACCESS_TOKEN.trim() }
      : {}),
    ...(env.INSTAGRAM_BUSINESS_ACCOUNT_ID?.trim()
      ? { instagramBusinessAccountId: env.INSTAGRAM_BUSINESS_ACCOUNT_ID.trim() }
      : {}),
    ...(env.FACEBOOK_PAGE_ID?.trim() ? { facebookPageId: env.FACEBOOK_PAGE_ID.trim() } : {}),
    ...(env.META_GRAPH_API_VERSION?.trim()
      ? { metaGraphApiVersion: env.META_GRAPH_API_VERSION.trim() }
      : {}),
  };
}
