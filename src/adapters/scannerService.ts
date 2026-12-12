import { parseFallbackText } from '../core/parseFallbackText.js';
import type { SnapshotRecord } from '../core/types.js';
import type { AnalyticsRepository } from '../db/repository.js';
import type { AdapterRegistry } from './adapterRegistry.js';
import { PlatformAdapterError, type AdapterProvider } from './types.js';

export interface AutoScanOptions {
  scannedAt?: string;
  allowPartialDrop?: boolean;
}

export interface AutoScanResult {
  snapshot: SnapshotRecord;
  provider: AdapterProvider;
  warnings: string[];
}

export interface FallbackScanOptions {
  excludePinned?: boolean;
  scannedAt?: string;
}

export interface FallbackScanResult {
  snapshot: SnapshotRecord;
  ignoredHeaderStats: number;
}

export class AccountScannerService {
  private readonly repository: AnalyticsRepository;
  private readonly registry: AdapterRegistry;

  public constructor(repository: AnalyticsRepository, registry: AdapterRegistry) {
    this.repository = repository;
    this.registry = registry;
  }

  public async scanAccountAuto(
    accountId: number,
    options: AutoScanOptions = {},
  ): Promise<AutoScanResult> {
    const account = this.repository.getAccountById(accountId);
    if (account === null) {
      throw new Error(`Account with id ${String(accountId)} does not exist.`);
    }

    const adapter = this.registry.getAdapter(account.platform);
    const fetched = await adapter.fetchVideos(account.url);

    if (options.allowPartialDrop !== true) {
      const previous = this.repository.getAccountOverview(account.id)?.latestSnapshot;
      if (
        previous !== null &&
        previous !== undefined &&
        previous.videoCount >= 10 &&
        fetched.videos.length < Math.floor(previous.videoCount * 0.5)
      ) {
        throw new PlatformAdapterError({
          code: 'RATE_LIMITED',
          platform: account.platform,
          message: `Truncated auto scan blocked for account ${String(account.id)}: received ${String(fetched.videos.length)} videos vs previous ${String(previous.videoCount)}.`,
          userMessageUk: `Соцмережа повернула лише ${String(fetched.videos.length)} відео замість попередніх ${String(previous.videoCount)} (тимчасове обмеження на стороні сайту). Попередні точні дані збережено — зачекайте 1–2 хвилини та спробуйте ще раз.`,
          fallbackRecommended: false,
        });
      }
    }

    const snapshot = this.repository.createSnapshot({
      accountId: account.id,
      source: 'auto',
      videos: fetched.videos,
      ...(options.scannedAt !== undefined ? { scannedAt: options.scannedAt } : {}),
    });

    return {
      snapshot,
      provider: fetched.provider,
      warnings: fetched.warnings,
    };
  }

  public scanAccountFallback(
    accountId: number,
    rawText: string,
    options: FallbackScanOptions = {},
  ): FallbackScanResult {
    const account = this.repository.getAccountById(accountId);
    if (account === null) {
      throw new Error(`Account with id ${String(accountId)} does not exist.`);
    }

    const parsed = parseFallbackText(rawText, {
      platform: account.platform,
      ...(options.excludePinned !== undefined
        ? { excludePinned: options.excludePinned }
        : {}),
    });

    if (parsed.videos.length === 0) {
      throw new PlatformAdapterError({
        code: 'PARSE_ERROR',
        platform: account.platform,
        message: `Fallback text parser found zero view counts for account ${String(accountId)}.`,
        userMessageUk:
          'У вставленому тексті не знайшлося чисел із переглядами. Відкрийте вкладку з відео, натисніть Ctrl+A, потім Ctrl+C і вставте скопійований текст ще раз.',
        fallbackRecommended: false,
      });
    }

    const snapshot = this.repository.createSnapshot({
      accountId: account.id,
      source: 'fallback',
      videos: parsed.videos,
      ...(options.scannedAt !== undefined ? { scannedAt: options.scannedAt } : {}),
    });

    return {
      snapshot,
      ignoredHeaderStats: parsed.ignoredHeaderStats,
    };
  }
}
