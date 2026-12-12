import { detectPlatformFromUrl } from '../core/calculateMetrics.js';
import type { VideoEntry } from '../core/types.js';
import {
  PlatformAdapterError,
  type AdapterFetchResult,
  type FetchLike,
  type PlatformAdapter,
} from './types.js';
import { YtDlpRunner, type UnresolvedYtDlpEntry } from './ytDlpRunner.js';

export interface YouTubeAdapterOptions {
  youtubeApiKey?: string;
  ytDlpRunner?: YtDlpRunner;
  fetchFn?: FetchLike;
  maxVideos?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

interface ChannelLookup {
  paramName: 'forHandle' | 'id' | 'forUsername';
  paramValue: string;
}

const ISO_DURATION_REGEX =
  /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i;

const MAX_SHORT_DURATION_SECONDS = 180;
const DEFAULT_MAX_VIDEOS = 200;
const INNERTUBE_PLAYER_ENDPOINT =
  'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const INNERTUBE_CONCURRENCY = 4;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_DELAY_MS = 450;
const COMPLETENESS_MIN_ENTRIES = 5;
const COMPLETENESS_MIN_RATIO = 0.9;

function sleepMs(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractInnerTubePublishDate(payload: unknown): string | undefined {
  if (!isRecord(payload) || !isRecord(payload.microformat)) {
    return undefined;
  }
  const renderer = isRecord(payload.microformat.playerMicroformatRenderer)
    ? payload.microformat.playerMicroformatRenderer
    : undefined;
  if (!renderer) {
    return undefined;
  }
  const raw =
    typeof renderer.publishDate === 'string' && renderer.publishDate.trim()
      ? renderer.publishDate.trim()
      : typeof renderer.uploadDate === 'string' && renderer.uploadDate.trim()
        ? renderer.uploadDate.trim()
        : undefined;
  return raw;
}

function isPermanentUnplayableStatus(payload: unknown): boolean {
  if (!isRecord(payload) || !isRecord(payload.playabilityStatus)) {
    return false;
  }
  const status = payload.playabilityStatus.status;
  return status === 'ERROR' || status === 'LOGIN_REQUIRED';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses an ISO-8601 duration string (e.g. "PT1M30S", "PT45S") into seconds.
 */
export function parseIso8601DurationSeconds(iso: string): number | null {
  const match = ISO_DURATION_REGEX.exec(iso.trim());
  if (!match) {
    return null;
  }

  const days = match[1] ? Number(match[1]) : 0;
  const hours = match[2] ? Number(match[2]) : 0;
  const minutes = match[3] ? Number(match[3]) : 0;
  const seconds = match[4] ? Number(match[4]) : 0;

  if (
    match[1] === undefined &&
    match[2] === undefined &&
    match[3] === undefined &&
    match[4] === undefined
  ) {
    return null;
  }

  return days * 86_400 + hours * 3_600 + minutes * 60 + seconds;
}

/**
 * Normalizes a YouTube channel URL so that channel home URLs point directly to `/shorts`.
 */
export function normalizeYouTubeShortsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (detectPlatformFromUrl(trimmed) !== 'youtube') {
    throw new PlatformAdapterError({
      code: 'UNSUPPORTED_URL',
      platform: 'youtube',
      message: `URL is not a valid YouTube URL: "${rawUrl}"`,
      userMessageUk:
        'Це посилання не схоже на адресу YouTube-каналу. Вставте посилання виду https://www.youtube.com/@ваш_канал',
      fallbackRecommended: false,
    });
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const urlObj = new URL(withProtocol);

  if (urlObj.hostname.toLowerCase() === 'youtu.be') {
    return urlObj.toString();
  }

  const cleanPath = urlObj.pathname.replace(/\/+$/, '');

  if (
    cleanPath === '/watch' ||
    cleanPath === '/playlist' ||
    cleanPath.startsWith('/shorts/')
  ) {
    urlObj.pathname = cleanPath;
    return urlObj.toString();
  }

  const segments = cleanPath.split('/').filter((segment) => segment.length > 0);
  const first = segments[0];
  const second = segments[1];
  const third = segments[2];

  if (first?.startsWith('@')) {
    if (second === undefined || second.toLowerCase() === 'featured') {
      return `${urlObj.origin}/${first}/shorts`;
    }
    if (second.toLowerCase() === 'shorts') {
      return `${urlObj.origin}/${first}/shorts`;
    }
  }

  if (
    (first === 'channel' || first === 'c' || first === 'user') &&
    second !== undefined
  ) {
    if (third === undefined || third.toLowerCase() === 'featured') {
      return `${urlObj.origin}/${first}/${second}/shorts`;
    }
    if (third.toLowerCase() === 'shorts') {
      return `${urlObj.origin}/${first}/${second}/shorts`;
    }
  }

  urlObj.pathname = cleanPath || '/';
  return urlObj.toString();
}

function extractChannelLookup(urlObj: URL): ChannelLookup | null {
  const segments = urlObj.pathname
    .split('/')
    .filter((segment) => segment.length > 0);
  const first = segments[0];
  const second = segments[1];

  if (first !== undefined && first.startsWith('@') && first.length > 1) {
    return { paramName: 'forHandle', paramValue: decodeURIComponent(first) };
  }
  if (first === 'channel' && second !== undefined) {
    return { paramName: 'id', paramValue: decodeURIComponent(second) };
  }
  if (first === 'user' && second !== undefined) {
    return { paramName: 'forUsername', paramValue: decodeURIComponent(second) };
  }
  return null;
}

async function fetchYouTubeJson(
  fetchFn: FetchLike,
  endpointUrl: string,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchFn(endpointUrl, {
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    throw new PlatformAdapterError({
      code: 'NETWORK_ERROR',
      platform: 'youtube',
      message: 'Network request to YouTube Data API failed.',
      userMessageUk:
        'Не вдалося з’єднатися з YouTube. Перевірте інтернет або порахуйте перегляди зі скопійованої сторінки.',
      fallbackRecommended: true,
      cause: error,
    });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    throw new PlatformAdapterError({
      code: 'PARSE_ERROR',
      platform: 'youtube',
      message: 'Failed to parse JSON response from YouTube Data API.',
      userMessageUk: 'Отримано некоректну відповідь від YouTube Data API.',
      fallbackRecommended: true,
      cause: error,
    });
  }

  if (!response.ok) {
    const errorObj = isRecord(body) && isRecord(body.error) ? body.error : undefined;
    const message =
      typeof errorObj?.message === 'string'
        ? errorObj.message
        : `HTTP ${String(response.status)}`;
    const lowerMessage = message.toLowerCase();

    if (
      response.status === 429 ||
      (response.status === 403 &&
        (lowerMessage.includes('quota') || lowerMessage.includes('rate limit')))
    ) {
      throw new PlatformAdapterError({
        code: 'RATE_LIMITED',
        platform: 'youtube',
        message: `YouTube Data API quota/rate limit exceeded: ${message}`,
        userMessageUk:
          'Сьогоднішній ліміт автоматичних запитів до YouTube вичерпано. Спробуйте пізніше або порахуйте зі скопійованої сторінки.',
        fallbackRecommended: true,
      });
    }

    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new PlatformAdapterError({
        code: 'AUTH_REQUIRED',
        platform: 'youtube',
        message: `YouTube Data API authentication error: ${message}`,
        userMessageUk:
          'Автоматичний доступ до YouTube зараз не налаштований або ключ доступу застарів. Можна порахувати перегляди зі скопійованої сторінки.',
        fallbackRecommended: true,
      });
    }

    if (response.status === 404) {
      throw new PlatformAdapterError({
        code: 'NOT_FOUND',
        platform: 'youtube',
        message: `YouTube resource not found: ${message}`,
        userMessageUk: 'Канал або плейлист YouTube за цим посиланням не знайдено.',
        fallbackRecommended: false,
      });
    }

    throw new PlatformAdapterError({
      code: 'NETWORK_ERROR',
      platform: 'youtube',
      message: `YouTube Data API error (${String(response.status)}): ${message}`,
      userMessageUk:
        'Сталася помилка YouTube Data API. Спробуйте ще раз або скористайтеся швидкою вставкою (Ctrl+V).',
      fallbackRecommended: true,
    });
  }

  if (!isRecord(body)) {
    throw new PlatformAdapterError({
      code: 'PARSE_ERROR',
      platform: 'youtube',
      message: 'YouTube Data API returned non-object JSON.',
      userMessageUk: 'Неочікуваний формат відповіді YouTube Data API.',
      fallbackRecommended: true,
    });
  }

  return body;
}

export class YouTubeAdapter implements PlatformAdapter {
  public readonly platform = 'youtube' as const;

  private readonly youtubeApiKey: string | undefined;
  private readonly hasExplicitApiKey: boolean;
  private readonly ytDlpRunner: YtDlpRunner;
  private readonly fetchFn: FetchLike;
  private readonly maxVideos: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;

  public constructor(options: YouTubeAdapterOptions = {}) {
    this.hasExplicitApiKey = options.youtubeApiKey !== undefined;
    this.youtubeApiKey = options.youtubeApiKey?.trim() || undefined;
    this.ytDlpRunner = options.ytDlpRunner ?? new YtDlpRunner();
    this.fetchFn = options.fetchFn ?? globalThis.fetch;
    this.maxVideos = options.maxVideos ?? DEFAULT_MAX_VIDEOS;
    this.maxRetries = Math.max(1, options.maxRetries ?? DEFAULT_MAX_RETRIES);
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);
  }

  public canHandle(url: string): boolean {
    return detectPlatformFromUrl(url) === 'youtube';
  }

  public async fetchVideos(url: string): Promise<AdapterFetchResult> {
    const normalizedUrl = normalizeYouTubeShortsUrl(url);
    const activeApiKey = this.hasExplicitApiKey
      ? this.youtubeApiKey
      : (process.env.YOUTUBE_API_KEY?.trim() || undefined);

    if (activeApiKey !== undefined) {
      const lookup = extractChannelLookup(new URL(normalizedUrl));
      if (lookup !== null) {
        return this.fetchViaYouTubeApi(lookup, activeApiKey);
      }
    }

    return this.fetchViaYtDlp(normalizedUrl);
  }

  private async fetchViaYtDlp(normalizedUrl: string): Promise<AdapterFetchResult> {
    const extracted = await this.ytDlpRunner.extractFlatPlaylist(normalizedUrl, 'youtube');

    const videos: VideoEntry[] = [...extracted.videos];
    let warnings: string[] = [...extracted.warnings];

    if (extracted.unresolvedEntries.length > 0) {
      const resolvedFromPlayer = await this.resolveExactViewsViaInnerTube(
        extracted.unresolvedEntries,
      );
      if (resolvedFromPlayer.videos.length > 0) {
        videos.push(...resolvedFromPlayer.videos);
        warnings = resolvedFromPlayer.warnings;
      }
    }

    if (videos.length === 0) {
      throw new PlatformAdapterError({
        code: 'NOT_FOUND',
        platform: 'youtube',
        message: `No YouTube Shorts found at ${normalizedUrl}`,
        userMessageUk:
          'На вкладці Shorts цього каналу поки немає коротких відео (або доступ до них обмежено). Перевірте посилання чи порахуйте зі скопійованої сторінки.',
        fallbackRecommended: true,
      });
    }

    return {
      platform: 'youtube',
      source: 'auto',
      provider: 'yt-dlp',
      videos,
      warnings,
    };
  }

  private async resolveExactViewsViaInnerTube(
    entries: readonly UnresolvedYtDlpEntry[],
  ): Promise<{ videos: VideoEntry[]; warnings: string[] }> {
    const resolvedByIndex = new Array<VideoEntry | null>(entries.length).fill(null);
    const warnings: string[] = [];
    let transientFailureCount = 0;
    let cursor = 0;

    const fetchSingleEntryWithRetry = async (
      entry: UnresolvedYtDlpEntry,
    ): Promise<
      | { kind: 'ok'; video: VideoEntry }
      | { kind: 'permanent_skip'; warning: string }
      | { kind: 'transient_fail'; warning: string }
    > => {
      let lastWarning = `Не вдалося отримати перегляди для відео "${entry.title ?? entry.externalId}".`;

      for (let attempt = 0; attempt < this.maxRetries; attempt += 1) {
        if (attempt > 0) {
          await sleepMs(this.retryDelayMs * Math.pow(2, attempt - 1));
        }

        try {
          const response = await this.fetchFn(INNERTUBE_PLAYER_ENDPOINT, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              context: {
                client: {
                  clientName: 'WEB',
                  clientVersion: '2.20250101.00.00',
                },
              },
              videoId: entry.externalId,
            }),
          });

          if (!response.ok) {
            lastWarning = `YouTube повернув статус ${String(response.status)} для відео "${entry.title ?? entry.externalId}".`;
            if (
              response.status === 429 ||
              response.status >= 500 ||
              response.status === 408
            ) {
              continue;
            }
            return { kind: 'transient_fail', warning: lastWarning };
          }

          const payload: unknown = await response.json();
          const details =
            isRecord(payload) && isRecord(payload.videoDetails)
              ? payload.videoDetails
              : undefined;
          const rawViews = details?.viewCount;
          const parsedViews =
            typeof rawViews === 'string'
              ? Number(rawViews)
              : typeof rawViews === 'number'
                ? rawViews
                : Number.NaN;

          if (!Number.isFinite(parsedViews) || parsedViews < 0) {
            if (isPermanentUnplayableStatus(payload)) {
              return {
                kind: 'permanent_skip',
                warning: `Відео "${entry.title ?? entry.externalId}" пропущено (недоступне або приватне).`,
              };
            }
            lastWarning = `Відео "${entry.title ?? entry.externalId}" тимчасово не повернуло лічильник переглядів.`;
            continue;
          }

          const resolvedTitle =
            entry.title ??
            (typeof details?.title === 'string' && details.title.trim()
              ? details.title.trim()
              : undefined);
          const publishedAt =
            extractInnerTubePublishDate(payload) ?? entry.publishedAt;

          return {
            kind: 'ok',
            video: {
              externalId: entry.externalId,
              url: entry.url ?? `https://www.youtube.com/shorts/${entry.externalId}`,
              views: Math.round(parsedViews),
              ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
              ...(publishedAt !== undefined ? { publishedAt } : {}),
            },
          };
        } catch {
          lastWarning = `Мережева помилка під час запиту відео "${entry.title ?? entry.externalId}".`;
        }
      }

      return { kind: 'transient_fail', warning: lastWarning };
    };

    const worker = async (): Promise<void> => {
      while (cursor < entries.length) {
        const index = cursor;
        cursor += 1;
        const entry = entries[index];
        if (!entry) {
          continue;
        }

        const outcome = await fetchSingleEntryWithRetry(entry);
        if (outcome.kind === 'ok') {
          resolvedByIndex[index] = outcome.video;
        } else {
          if (outcome.kind === 'transient_fail') {
            transientFailureCount += 1;
          }
          warnings.push(outcome.warning);
        }
      }
    };

    const workerCount = Math.min(INNERTUBE_CONCURRENCY, entries.length);
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    const videos = resolvedByIndex.filter(
      (item): item is VideoEntry => item !== null,
    );

    // Completeness Guard: never allow rate-limited partial scans (e.g. 23 of 71 videos) to overwrite real totals!
    if (
      transientFailureCount > 0 &&
      (videos.length === 0 ||
        (entries.length >= COMPLETENESS_MIN_ENTRIES &&
          videos.length < Math.ceil(entries.length * COMPLETENESS_MIN_RATIO)))
    ) {
      throw new PlatformAdapterError({
        code: 'RATE_LIMITED',
        platform: 'youtube',
        message: `Incomplete YouTube InnerTube resolution: resolved only ${String(videos.length)} of ${String(entries.length)} Shorts (${String(transientFailureCount)} transient failures).`,
        userMessageUk: `YouTube тимчасово обмежив часті запити (вдалося отримати лише ${String(videos.length)} із ${String(entries.length)} відео). Попередні точні дані збережено — зачекайте 1–2 хвилини та спробуйте ще раз.`,
        fallbackRecommended: false,
      });
    }

    return { videos, warnings };
  }

  private async fetchViaYouTubeApi(
    lookup: ChannelLookup,
    apiKey: string,
  ): Promise<AdapterFetchResult> {
    const baseUrl = 'https://www.googleapis.com/youtube/v3';
    const channelEndpoint = `${baseUrl}/channels?part=contentDetails&${lookup.paramName}=${encodeURIComponent(lookup.paramValue)}&key=${encodeURIComponent(apiKey)}`;

    const channelData = await fetchYouTubeJson(this.fetchFn, channelEndpoint);
    const channelItems = Array.isArray(channelData.items) ? channelData.items : [];
    const firstChannel = channelItems[0];

    if (!isRecord(firstChannel)) {
      throw new PlatformAdapterError({
        code: 'NOT_FOUND',
        platform: 'youtube',
        message: `YouTube channel not found for ${lookup.paramName}=${lookup.paramValue}`,
        userMessageUk: 'YouTube-канал за цим посиланням не знайдено.',
        fallbackRecommended: false,
      });
    }

    const contentDetails = isRecord(firstChannel.contentDetails)
      ? firstChannel.contentDetails
      : undefined;
    const relatedPlaylists =
      contentDetails && isRecord(contentDetails.relatedPlaylists)
        ? contentDetails.relatedPlaylists
        : undefined;
    const uploadsPlaylistId =
      typeof relatedPlaylists?.uploads === 'string' ? relatedPlaylists.uploads : undefined;

    if (!uploadsPlaylistId) {
      throw new PlatformAdapterError({
        code: 'NOT_FOUND',
        platform: 'youtube',
        message: 'Uploads playlist ID is missing on YouTube channel response.',
        userMessageUk: 'Не вдалося знайти список завантажених відео цього YouTube-каналу.',
        fallbackRecommended: true,
      });
    }

    const videoIds: string[] = [];
    let nextPageToken: string | undefined;

    while (videoIds.length < this.maxVideos) {
      const remaining = this.maxVideos - videoIds.length;
      const pageSize = Math.min(50, remaining);
      const tokenQuery = nextPageToken
        ? `&pageToken=${encodeURIComponent(nextPageToken)}`
        : '';
      const playlistUrl = `${baseUrl}/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=${String(pageSize)}${tokenQuery}&key=${encodeURIComponent(apiKey)}`;

      const playlistData = await fetchYouTubeJson(this.fetchFn, playlistUrl);
      const items = Array.isArray(playlistData.items) ? playlistData.items : [];

      for (const item of items) {
        if (isRecord(item) && isRecord(item.contentDetails)) {
          const vid = item.contentDetails.videoId;
          if (typeof vid === 'string' && vid.trim().length > 0) {
            videoIds.push(vid.trim());
          }
        }
      }

      nextPageToken =
        typeof playlistData.nextPageToken === 'string' && playlistData.nextPageToken
          ? playlistData.nextPageToken
          : undefined;

      if (nextPageToken === undefined || items.length === 0) {
        break;
      }
    }

    if (videoIds.length === 0) {
      throw new PlatformAdapterError({
        code: 'NOT_FOUND',
        platform: 'youtube',
        message: 'Channel uploads playlist contains zero videos.',
        userMessageUk: 'На цьому YouTube-каналі ще немає публічних відео.',
        fallbackRecommended: false,
      });
    }

    const videos: VideoEntry[] = [];
    const warnings: string[] = [];

    for (let offset = 0; offset < videoIds.length; offset += 50) {
      const batchIds = videoIds.slice(offset, offset + 50);
      const videosUrl = `${baseUrl}/videos?part=snippet,statistics,contentDetails&id=${encodeURIComponent(batchIds.join(','))}&key=${encodeURIComponent(apiKey)}`;
      const videosData = await fetchYouTubeJson(this.fetchFn, videosUrl);
      const items = Array.isArray(videosData.items) ? videosData.items : [];

      for (const item of items) {
        if (!isRecord(item)) {
          continue;
        }
        const id = typeof item.id === 'string' ? item.id : undefined;
        const snippet = isRecord(item.snippet) ? item.snippet : undefined;
        const statistics = isRecord(item.statistics) ? item.statistics : undefined;
        const itemContent = isRecord(item.contentDetails) ? item.contentDetails : undefined;

        const durationIso =
          typeof itemContent?.duration === 'string' ? itemContent.duration : '';
        const durationSeconds = parseIso8601DurationSeconds(durationIso);

        if (
          durationSeconds === null ||
          durationSeconds <= 0 ||
          durationSeconds > MAX_SHORT_DURATION_SECONDS
        ) {
          continue;
        }

        const rawViews = statistics?.viewCount;
        const parsedViews =
          typeof rawViews === 'string'
            ? Number(rawViews)
            : typeof rawViews === 'number'
              ? rawViews
              : Number.NaN;

        if (!Number.isFinite(parsedViews) || parsedViews < 0) {
          warnings.push(`Відео "${id ?? 'unknown'}" пропущено через відсутність лічильника переглядів.`);
          continue;
        }

        const title =
          typeof snippet?.title === 'string' && snippet.title.trim()
            ? snippet.title.trim()
            : undefined;
        const publishedAt =
          typeof snippet?.publishedAt === 'string' && snippet.publishedAt.trim()
            ? snippet.publishedAt.trim()
            : undefined;

        videos.push({
          views: Math.round(parsedViews),
          ...(id !== undefined ? { externalId: id, url: `https://www.youtube.com/shorts/${id}` } : {}),
          ...(title !== undefined ? { title } : {}),
          ...(publishedAt !== undefined ? { publishedAt } : {}),
        });
      }
    }

    return {
      platform: 'youtube',
      source: 'auto',
      provider: 'youtube-api',
      videos,
      warnings,
    };
  }
}
