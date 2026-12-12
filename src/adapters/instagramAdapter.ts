import { detectPlatformFromUrl } from '../core/calculateMetrics.js';
import type { Platform, VideoEntry } from '../core/types.js';
import {
  PlatformAdapterError,
  type AdapterFetchResult,
  type FetchLike,
  type PlatformAdapter,
} from './types.js';

export interface InstagramAdapterOptions {
  metaAccessToken?: string;
  instagramBusinessAccountId?: string;
  graphApiVersion?: string;
  fetchFn?: FetchLike;
  maxPages?: number;
}

const DEFAULT_GRAPH_VERSION = 'v21.0';
const DEFAULT_MAX_PAGES = 5;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function fetchMetaGraphPage(
  fetchFn: FetchLike,
  endpointUrl: string,
  accessToken: string,
  platform: Platform,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchFn(endpointUrl, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch (error) {
    throw new PlatformAdapterError({
      code: 'NETWORK_ERROR',
      platform,
      message: `Network request to Meta Graph API failed for ${platform}.`,
      userMessageUk:
        'Не вдалося з’єднатися з сервісом Instagram / Facebook. Перевірте інтернет або порахуйте зі скопійованої сторінки.',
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
      platform,
      message: `Invalid JSON received from Meta Graph API for ${platform}.`,
      userMessageUk:
        'Отримано некоректну відповідь від Meta Graph API. Скористайтеся швидкою вставкою (Ctrl+V).',
      fallbackRecommended: true,
      cause: error,
    });
  }

  const metaError = isRecord(body) && isRecord(body.error) ? body.error : undefined;
  if (!response.ok || metaError !== undefined) {
    const errCode = typeof metaError?.code === 'number' ? metaError.code : undefined;
    const errMessage =
      typeof metaError?.message === 'string'
        ? metaError.message
        : `HTTP ${String(response.status)}`;

    if (
      response.status === 429 ||
      errCode === 4 ||
      errCode === 17 ||
      errCode === 32 ||
      errCode === 613
    ) {
      throw new PlatformAdapterError({
        code: 'RATE_LIMITED',
        platform,
        message: `Meta Graph API rate limit (${String(errCode ?? response.status)}): ${errMessage}`,
        userMessageUk:
          'Соцмережа тимчасово обмежила часті перевірки. Зачекайте кілька хвилин або порахуйте перегляди зі скопійованої сторінки.',
        fallbackRecommended: true,
      });
    }

    if (
      response.status === 401 ||
      response.status === 403 ||
      errCode === 10 ||
      errCode === 190 ||
      errCode === 200
    ) {
      throw new PlatformAdapterError({
        code: 'AUTH_REQUIRED',
        platform,
        message: `Meta Graph API auth error (${String(errCode ?? response.status)}): ${errMessage}`,
        userMessageUk:
          'Термін дії доступу до бізнес-акаунта закінчився. Ви можете порахувати перегляди за 5 секунд зі скопійованої сторінки.',
        fallbackRecommended: true,
      });
    }

    if (response.status === 404 || errCode === 803) {
      throw new PlatformAdapterError({
        code: 'NOT_FOUND',
        platform,
        message: `Meta Graph API object not found: ${errMessage}`,
        userMessageUk:
          'Акаунт або сторінку в Meta Graph API не знайдено. Перевірте ID у файлі .env.',
        fallbackRecommended: true,
      });
    }

    throw new PlatformAdapterError({
      code: 'NETWORK_ERROR',
      platform,
      message: `Meta Graph API error (${String(response.status)}): ${errMessage}`,
      userMessageUk:
        'Сталася помилка Meta Graph API. Скористайтеся швидкою вставкою тексту сторінки (Ctrl+V).',
      fallbackRecommended: true,
    });
  }

  if (!isRecord(body)) {
    throw new PlatformAdapterError({
      code: 'PARSE_ERROR',
      platform,
      message: 'Meta Graph API returned non-object payload.',
      userMessageUk: 'Неочікуваний формат даних від Meta Graph API.',
      fallbackRecommended: true,
    });
  }

  return body;
}

function extractFirstLineTitle(caption: unknown): string | undefined {
  if (typeof caption !== 'string') {
    return undefined;
  }
  const firstLine = caption.split(/\r?\n/)[0]?.trim() ?? '';
  if (firstLine.length === 0) {
    return undefined;
  }
  return firstLine.length > 120 ? `${firstLine.slice(0, 117)}...` : firstLine;
}

function extractInstagramReelViews(item: Record<string, unknown>): number | null {
  if (isRecord(item.insights) && Array.isArray(item.insights.data)) {
    let playsFallback: number | null = null;

    for (const metricEntry of item.insights.data) {
      if (!isRecord(metricEntry)) {
        continue;
      }
      const name = typeof metricEntry.name === 'string' ? metricEntry.name.toLowerCase() : '';
      const values = Array.isArray(metricEntry.values) ? metricEntry.values : [];
      const firstVal = isRecord(values[0]) ? values[0].value : undefined;

      if (typeof firstVal === 'number' && Number.isFinite(firstVal) && firstVal >= 0) {
        if (name === 'views') {
          return Math.round(firstVal);
        }
        if (name === 'plays') {
          playsFallback = Math.round(firstVal);
        }
      }
    }

    if (playsFallback !== null) {
      return playsFallback;
    }
  }

  if (
    typeof item.play_count === 'number' &&
    Number.isFinite(item.play_count) &&
    item.play_count >= 0
  ) {
    return Math.round(item.play_count);
  }

  if (
    typeof item.view_count === 'number' &&
    Number.isFinite(item.view_count) &&
    item.view_count >= 0
  ) {
    return Math.round(item.view_count);
  }

  return null;
}

export class InstagramAdapter implements PlatformAdapter {
  public readonly platform = 'instagram' as const;

  private readonly metaAccessToken: string | undefined;
  private readonly hasExplicitToken: boolean;
  private readonly instagramBusinessAccountId: string | undefined;
  private readonly hasExplicitAccountId: boolean;
  private readonly graphApiVersion: string;
  private readonly fetchFn: FetchLike;
  private readonly maxPages: number;

  public constructor(options: InstagramAdapterOptions = {}) {
    this.hasExplicitToken = options.metaAccessToken !== undefined;
    this.metaAccessToken = options.metaAccessToken?.trim() || undefined;
    this.hasExplicitAccountId = options.instagramBusinessAccountId !== undefined;
    this.instagramBusinessAccountId =
      options.instagramBusinessAccountId?.trim() || undefined;
    this.graphApiVersion = options.graphApiVersion?.trim() || DEFAULT_GRAPH_VERSION;
    this.fetchFn = options.fetchFn ?? globalThis.fetch;
    this.maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  }

  public canHandle(url: string): boolean {
    return detectPlatformFromUrl(url) === 'instagram';
  }

  public async fetchVideos(url: string): Promise<AdapterFetchResult> {
    if (!this.canHandle(url)) {
      throw new PlatformAdapterError({
        code: 'UNSUPPORTED_URL',
        platform: 'instagram',
        message: `URL is not a valid Instagram URL: "${url}"`,
        userMessageUk: 'Вказане посилання не належить до Instagram.',
        fallbackRecommended: false,
      });
    }

    const activeToken = this.hasExplicitToken
      ? this.metaAccessToken
      : (process.env.META_ACCESS_TOKEN?.trim() || undefined);
    const activeAccountId = this.hasExplicitAccountId
      ? this.instagramBusinessAccountId
      : (process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID?.trim() || undefined);

    if (!activeToken || !activeAccountId) {
      throw new PlatformAdapterError({
        code: 'CONFIG_MISSING',
        platform: 'instagram',
        message:
          'META_ACCESS_TOKEN or INSTAGRAM_BUSINESS_ACCOUNT_ID is not configured.',
        userMessageUk:
          'Instagram не віддає перегляди автоматично без входу. Натисніть «Порахувати Reels в 1 клік» за допомогою закладки браузера.',
        fallbackRecommended: true,
      });
    }

    const fields =
      'id,caption,media_type,media_product_type,permalink,timestamp,play_count,insights.metric(plays,views)';
    let nextUrl: string | undefined =
      `https://graph.facebook.com/${encodeURIComponent(this.graphApiVersion)}/${encodeURIComponent(activeAccountId)}/media?fields=${encodeURIComponent(fields)}&limit=50`;

    const videos: VideoEntry[] = [];
    const warnings: string[] = [];
    let pageCount = 0;

    while (nextUrl !== undefined && pageCount < this.maxPages) {
      pageCount += 1;
      const payload = await fetchMetaGraphPage(
        this.fetchFn,
        nextUrl,
        activeToken,
        'instagram',
      );

      const items = Array.isArray(payload.data) ? payload.data : [];
      for (const rawItem of items) {
        if (!isRecord(rawItem)) {
          continue;
        }

        const productType =
          typeof rawItem.media_product_type === 'string'
            ? rawItem.media_product_type.toUpperCase()
            : undefined;
        const mediaType =
          typeof rawItem.media_type === 'string'
            ? rawItem.media_type.toUpperCase()
            : undefined;

        const isReelOrVideo =
          productType === 'REELS' || (productType === undefined && mediaType === 'VIDEO');
        if (!isReelOrVideo) {
          continue;
        }

        const id = typeof rawItem.id === 'string' ? rawItem.id : undefined;
        const views = extractInstagramReelViews(rawItem);
        if (views === null) {
          warnings.push(
            `Reel "${id ?? 'unknown'}" пропущено, оскільки Meta Graph API не повернув метрику plays/views.`,
          );
          continue;
        }

        const title = extractFirstLineTitle(rawItem.caption);
        const permalink =
          typeof rawItem.permalink === 'string' && rawItem.permalink.trim()
            ? rawItem.permalink.trim()
            : undefined;
        const publishedAt =
          typeof rawItem.timestamp === 'string' && rawItem.timestamp.trim()
            ? rawItem.timestamp.trim()
            : undefined;

        videos.push({
          views,
          ...(id !== undefined ? { externalId: id } : {}),
          ...(title !== undefined ? { title } : {}),
          ...(permalink !== undefined ? { url: permalink } : {}),
          ...(publishedAt !== undefined ? { publishedAt } : {}),
        });
      }

      const paging = isRecord(payload.paging) ? payload.paging : undefined;
      nextUrl =
        typeof paging?.next === 'string' && paging.next.trim()
          ? paging.next.trim()
          : undefined;
    }

    return {
      platform: 'instagram',
      source: 'auto',
      provider: 'meta-graph-api',
      videos,
      warnings,
    };
  }
}
