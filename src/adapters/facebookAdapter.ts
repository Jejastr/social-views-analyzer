import { detectPlatformFromUrl } from '../core/calculateMetrics.js';
import type { VideoEntry } from '../core/types.js';
import { fetchMetaGraphPage } from './instagramAdapter.js';
import {
  PlatformAdapterError,
  type AdapterFetchResult,
  type FetchLike,
  type PlatformAdapter,
} from './types.js';

export interface FacebookAdapterOptions {
  metaAccessToken?: string;
  facebookPageId?: string;
  graphApiVersion?: string;
  fetchFn?: FetchLike;
  maxPages?: number;
}

const DEFAULT_GRAPH_VERSION = 'v21.0';
const DEFAULT_MAX_PAGES = 5;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractFirstLineDescription(description: unknown): string | undefined {
  if (typeof description !== 'string') {
    return undefined;
  }
  const firstLine = description.split(/\r?\n/)[0]?.trim() ?? '';
  if (firstLine.length === 0) {
    return undefined;
  }
  return firstLine.length > 120 ? `${firstLine.slice(0, 117)}...` : firstLine;
}

function normalizeFacebookPermalink(permalink: unknown): string | undefined {
  if (typeof permalink !== 'string' || permalink.trim().length === 0) {
    return undefined;
  }
  const trimmed = permalink.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `https://www.facebook.com${trimmed}`;
  }
  return `https://www.facebook.com/${trimmed}`;
}

export class FacebookAdapter implements PlatformAdapter {
  public readonly platform = 'facebook' as const;

  private readonly metaAccessToken: string | undefined;
  private readonly hasExplicitToken: boolean;
  private readonly facebookPageId: string | undefined;
  private readonly hasExplicitPageId: boolean;
  private readonly graphApiVersion: string;
  private readonly fetchFn: FetchLike;
  private readonly maxPages: number;

  public constructor(options: FacebookAdapterOptions = {}) {
    this.hasExplicitToken = options.metaAccessToken !== undefined;
    this.metaAccessToken = options.metaAccessToken?.trim() || undefined;
    this.hasExplicitPageId = options.facebookPageId !== undefined;
    this.facebookPageId = options.facebookPageId?.trim() || undefined;
    this.graphApiVersion = options.graphApiVersion?.trim() || DEFAULT_GRAPH_VERSION;
    this.fetchFn = options.fetchFn ?? globalThis.fetch;
    this.maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  }

  public canHandle(url: string): boolean {
    return detectPlatformFromUrl(url) === 'facebook';
  }

  public async fetchVideos(url: string): Promise<AdapterFetchResult> {
    if (!this.canHandle(url)) {
      throw new PlatformAdapterError({
        code: 'UNSUPPORTED_URL',
        platform: 'facebook',
        message: `URL is not a valid Facebook URL: "${url}"`,
        userMessageUk: 'Вказане посилання не належить до Facebook.',
        fallbackRecommended: false,
      });
    }

    const activeToken = this.hasExplicitToken
      ? this.metaAccessToken
      : (process.env.META_ACCESS_TOKEN?.trim() || undefined);
    const activePageId = this.hasExplicitPageId
      ? this.facebookPageId
      : (process.env.FACEBOOK_PAGE_ID?.trim() || undefined);

    if (!activeToken || !activePageId) {
      throw new PlatformAdapterError({
        code: 'CONFIG_MISSING',
        platform: 'facebook',
        message: 'META_ACCESS_TOKEN or FACEBOOK_PAGE_ID is not configured.',
        userMessageUk:
          'Facebook не віддає перегляди автоматично без входу. Натисніть «Порахувати Reels в 1 клік» за допомогою закладки браузера.',
        fallbackRecommended: true,
      });
    }

    const fields = 'id,description,permalink_url,created_time,views';
    let nextUrl: string | undefined =
      `https://graph.facebook.com/${encodeURIComponent(this.graphApiVersion)}/${encodeURIComponent(activePageId)}/video_reels?fields=${encodeURIComponent(fields)}&limit=50`;

    const videos: VideoEntry[] = [];
    const warnings: string[] = [];
    let pageCount = 0;

    while (nextUrl !== undefined && pageCount < this.maxPages) {
      pageCount += 1;
      const payload = await fetchMetaGraphPage(
        this.fetchFn,
        nextUrl,
        activeToken,
        'facebook',
      );

      const items = Array.isArray(payload.data) ? payload.data : [];
      for (const rawItem of items) {
        if (!isRecord(rawItem)) {
          continue;
        }

        const id = typeof rawItem.id === 'string' ? rawItem.id : undefined;
        const rawViews = rawItem.views;
        const views =
          typeof rawViews === 'number' && Number.isFinite(rawViews) && rawViews >= 0
            ? Math.round(rawViews)
            : null;

        if (views === null) {
          warnings.push(
            `Facebook Reel "${id ?? 'unknown'}" пропущено через відсутність числового поля views.`,
          );
          continue;
        }

        const title = extractFirstLineDescription(rawItem.description);
        const permalink = normalizeFacebookPermalink(rawItem.permalink_url);
        const publishedAt =
          typeof rawItem.created_time === 'string' && rawItem.created_time.trim()
            ? rawItem.created_time.trim()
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
      platform: 'facebook',
      source: 'auto',
      provider: 'meta-graph-api',
      videos,
      warnings,
    };
  }
}
