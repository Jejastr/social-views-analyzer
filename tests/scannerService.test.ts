import { afterEach, describe, expect, it } from 'vitest';

import { createDefaultAdapterRegistry } from '../src/adapters/adapterRegistry.js';
import { AccountScannerService } from '../src/adapters/scannerService.js';
import { AnalyticsRepository } from '../src/db/repository.js';

describe('AccountScannerService & AdapterRegistry', () => {
  const reposToClose: AnalyticsRepository[] = [];

  afterEach(() => {
    while (reposToClose.length > 0) {
      reposToClose.pop()?.close();
    }
  });

  function createMemoryRepo(): AnalyticsRepository {
    const repo = new AnalyticsRepository(':memory:');
    reposToClose.push(repo);
    return repo;
  }

  it('resolves adapters by URL and executes auto scan saving snapshot into SQLite', async () => {
    const repo = createMemoryRepo();
    const registry = createDefaultAdapterRegistry({
      execCommand: async () => ({
        stdout: [
          JSON.stringify({
            id: 'yt1',
            title: 'Auto Short 1',
            webpage_url: 'https://www.youtube.com/shorts/yt1',
            view_count: 10_000,
          }),
          JSON.stringify({
            id: 'yt2',
            title: 'Auto Short 2',
            webpage_url: 'https://www.youtube.com/shorts/yt2',
            view_count: 30_000,
          }),
        ].join('\n'),
        stderr: '',
      }),
    });

    expect(
      registry.resolveAdapterForUrl('https://www.youtube.com/@ua_channel').platform,
    ).toBe('youtube');

    const account = repo.createAccount({
      name: 'YouTube UA',
      url: 'https://www.youtube.com/@ua_channel',
    });

    const scanner = new AccountScannerService(repo, registry);
    const autoResult = await scanner.scanAccountAuto(account.id, {
      scannedAt: '2026-12-11T12:00:00.000Z',
    });

    expect(autoResult.provider).toBe('yt-dlp');
    expect(autoResult.snapshot.source).toBe('auto');
    expect(autoResult.snapshot.totalViews).toBe(40_000);
    expect(autoResult.snapshot.videoCount).toBe(2);
    expect(autoResult.snapshot.averageViews).toBe(20_000);
    expect(autoResult.snapshot.topVideo?.title).toBe('Auto Short 2');
  });

  it('supports fallback scan when auto scan fails with CONFIG_MISSING, and computes diff across scans', async () => {
    const repo = createMemoryRepo();
    const registry = createDefaultAdapterRegistry({
      metaAccessToken: '',
      instagramBusinessAccountId: '',
    });
    const scanner = new AccountScannerService(repo, registry);

    const igAccount = repo.createAccount({
      name: 'Мій Instagram Reels',
      url: 'https://www.instagram.com/my_reels/reels/',
    });

    await expect(scanner.scanAccountAuto(igAccount.id)).rejects.toMatchObject({
      code: 'CONFIG_MISSING',
      platform: 'instagram',
      fallbackRecommended: true,
    });

    const firstFallback = scanner.scanAccountFallback(
      igAccount.id,
      `
        12
        дописів
        4,2 тис.
        читачів
        15,5 тис.
        4 500
      `,
      { scannedAt: '2026-12-10T15:00:00.000Z' },
    );

    expect(firstFallback.ignoredHeaderStats).toBe(2);
    expect(firstFallback.snapshot.source).toBe('fallback');
    expect(firstFallback.snapshot.totalViews).toBe(20_000);

    const secondFallback = scanner.scanAccountFallback(
      igAccount.id,
      '18,0 тис.; 7 000; 5 000',
      { scannedAt: '2026-12-11T15:00:00.000Z' },
    );
    expect(secondFallback.snapshot.totalViews).toBe(30_000);

    const overview = repo.getAccountOverview(igAccount.id);
    expect(overview?.diff).toEqual({
      totalViewsDelta: 10_000,
      videoCountDelta: 1,
      averageViewsDelta: 0,
    });
  });

  it('throws PARSE_ERROR on fallback scan when pasted text contains zero view counts', () => {
    const repo = createMemoryRepo();
    const registry = createDefaultAdapterRegistry();
    const scanner = new AccountScannerService(repo, registry);

    const account = repo.createAccount({
      name: 'TikTok UA',
      url: 'https://www.tiktok.com/@ua',
    });

    expect(() =>
      scanner.scanAccountFallback(account.id, 'Просто текст без жодних чисел переглядів'),
    ).toThrowError(/не знайдено|zero view counts/i);
  });

  it('blocks truncated auto scans (< 50% of previous videoCount when >= 10) to preserve accurate snapshots', async () => {
    const repo = createMemoryRepo();
    let returnCount = 20;

    const registry = createDefaultAdapterRegistry({
      execCommand: async () => ({
        stdout: Array.from({ length: returnCount }, (_, idx) =>
          JSON.stringify({
            id: `tt_${String(idx)}`,
            title: `Clip ${String(idx)}`,
            view_count: 5_000,
            upload_date: '20261210',
          }),
        ).join('\n'),
        stderr: '',
      }),
    });

    const account = repo.createAccount({
      name: 'TikTok 20 Videos',
      url: 'https://www.tiktok.com/@creator20',
    });
    const scanner = new AccountScannerService(repo, registry);

    const initial = await scanner.scanAccountAuto(account.id);
    expect(initial.snapshot.videoCount).toBe(20);
    expect(initial.snapshot.totalViews).toBe(100_000);
    expect(repo.getSnapshotVideos(initial.snapshot.id)[0]?.publishedAt).toBe(
      '2026-12-10',
    );

    // Simulate TikTok cutting pagination off at 6 videos (< 50% of 20)
    returnCount = 6;
    await expect(scanner.scanAccountAuto(account.id)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      platform: 'tiktok',
    });

    // Previous 20-video snapshot remains untouched!
    const overview = repo.getAccountOverview(account.id);
    expect(overview?.latestSnapshot?.videoCount).toBe(20);
    expect(overview?.latestSnapshot?.totalViews).toBe(100_000);
  });
});
