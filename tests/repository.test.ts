import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { AnalyticsRepository } from '../src/db/repository.js';

describe('AnalyticsRepository', () => {
  const reposToClose: AnalyticsRepository[] = [];
  const tempDirs: string[] = [];

  afterEach(() => {
    while (reposToClose.length > 0) {
      reposToClose.pop()?.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  function createMemoryRepo(): AnalyticsRepository {
    const repo = new AnalyticsRepository(':memory:');
    reposToClose.push(repo);
    return repo;
  }

  it('supports full account CRUD and automatic platform detection', () => {
    const repo = createMemoryRepo();

    const tiktok = repo.createAccount({
      name: '  Основний TikTok  ',
      url: 'https://www.tiktok.com/@my_account',
    });

    expect(tiktok.id).toBe(1);
    expect(tiktok.name).toBe('Основний TikTok');
    expect(tiktok.platform).toBe('tiktok');

    const youtube = repo.createAccount({
      name: 'YouTube Shorts UA',
      url: 'https://www.youtube.com/@my_channel/shorts',
    });

    expect(repo.listAccounts()).toHaveLength(2);
    expect(repo.getAccountById(youtube.id)?.platform).toBe('youtube');

    const updated = repo.updateAccount(tiktok.id, {
      name: 'Резерв Instagram Reels',
      url: 'https://www.instagram.com/my_account/reels/',
    });
    expect(updated?.name).toBe('Резерв Instagram Reels');
    expect(updated?.platform).toBe('instagram');
    expect(repo.updateAccount(999, { name: 'Missing' })).toBeNull();

    expect(repo.deleteAccount(youtube.id)).toBe(true);
    expect(repo.deleteAccount(youtube.id)).toBe(false);
    expect(repo.listAccounts()).toHaveLength(1);
  });

  it('supports folders (GEO groups) CRUD, moving accounts, and ON DELETE SET NULL', () => {
    const repo = createMemoryRepo();

    const uaFolder = repo.createFolder({ name: '  Україна  ', color: 'blue' });
    const usFolder = repo.createFolder({ name: 'США', color: 'teal' });
    expect(uaFolder.name).toBe('Україна');
    expect(repo.listFolders()).toHaveLength(2);

    const acc = repo.createAccount({
      name: 'Канал UA',
      url: 'https://www.youtube.com/@ua_shorts',
      folderId: uaFolder.id,
    });
    expect(acc.folderId).toBe(uaFolder.id);

    repo.createSnapshot({
      accountId: acc.id,
      source: 'auto',
      videos: [{ views: 25_000 }],
    });

    const summaryBefore = repo.getDashboardSummary();
    expect(summaryBefore.folders).toHaveLength(2);
    expect(summaryBefore.folders[0]).toMatchObject({
      accountCount: 1,
      totalViews: 25_000,
      videoCount: 1,
    });

    const moved = repo.updateAccount(acc.id, { folderId: usFolder.id });
    expect(moved?.folderId).toBe(usFolder.id);

    const renamed = repo.updateFolder(usFolder.id, { name: 'USA Tier-1', color: 'violet' });
    expect(renamed?.name).toBe('USA Tier-1');
    expect(renamed?.color).toBe('violet');

    // Deleting a folder preserves its accounts and resets their folderId to null
    expect(repo.deleteFolder(usFolder.id)).toBe(true);
    expect(repo.getAccountById(acc.id)?.folderId).toBeNull();
  });

  it('validates invalid account inputs', () => {
    const repo = createMemoryRepo();

    expect(() =>
      repo.createAccount({ name: '   ', url: 'https://www.tiktok.com/@a' }),
    ).toThrow(/name/i);

    expect(() =>
      repo.createAccount({ name: 'Test', url: 'https://unknown-social.example/user' }),
    ).toThrow(/platform/i);
  });

  it('stores snapshots and videos atomically, computes diffs, and cascades on account delete', () => {
    const repo = createMemoryRepo();
    const account = repo.createAccount({
      name: 'Основний TikTok',
      url: 'https://www.tiktok.com/@creator',
    });

    const firstSnapshot = repo.createSnapshot({
      accountId: account.id,
      source: 'fallback',
      scannedAt: '2026-12-10T10:00:00.000Z',
      videos: [
        { views: 10_000, title: 'Video A', isPinned: true },
        { views: 5_000, title: 'Video B' },
      ],
    });

    expect(firstSnapshot.totalViews).toBe(15_000);
    expect(firstSnapshot.videoCount).toBe(2);
    expect(firstSnapshot.averageViews).toBe(7_500);
    expect(firstSnapshot.topVideo).toEqual({
      views: 10_000,
      title: 'Video A',
      url: null,
    });

    const storedVideos = repo.getSnapshotVideos(firstSnapshot.id);
    expect(storedVideos).toHaveLength(2);
    expect(storedVideos[0]?.isPinned).toBe(true);
    expect(storedVideos[1]?.views).toBe(5_000);

    const secondSnapshot = repo.createSnapshot({
      accountId: account.id,
      source: 'auto',
      scannedAt: '2026-12-11T10:00:00.000Z',
      videos: [
        { views: 14_000, title: 'Video A', isPinned: true },
        { views: 6_000, title: 'Video B' },
        { views: 10_000, title: 'Video C' },
      ],
    });

    const overview = repo.getAccountOverview(account.id);
    expect(overview?.latestSnapshot?.id).toBe(secondSnapshot.id);
    expect(overview?.previousSnapshot?.id).toBe(firstSnapshot.id);
    expect(overview?.diff).toEqual({
      totalViewsDelta: 15_000,
      videoCountDelta: 1,
      averageViewsDelta: 2_500,
    });

    const ytAccount = repo.createAccount({
      name: 'YouTube Shorts',
      url: 'https://www.youtube.com/@creator/shorts',
    });
    repo.createSnapshot({
      accountId: ytAccount.id,
      source: 'auto',
      scannedAt: '2026-12-11T11:00:00.000Z',
      videos: [{ views: 20_000, title: 'Short 1' }],
    });

    const dashboard = repo.getDashboardSummary();
    expect(dashboard.totalAccounts).toBe(2);
    expect(dashboard.globalTotalViews).toBe(50_000);
    expect(dashboard.globalVideoCount).toBe(4);
    expect(dashboard.globalAverageViews).toBe(12_500);

    // Cascade delete verification
    repo.deleteAccount(account.id);
    expect(repo.getSnapshotById(firstSnapshot.id)).toBeNull();
    expect(repo.getSnapshotVideos(firstSnapshot.id)).toEqual([]);
  });

  it('persists data across re-opening a file-backed SQLite database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sva-db-test-'));
    tempDirs.push(dir);
    const dbPath = join(dir, 'nested', 'analytics.db');

    const repo1 = new AnalyticsRepository(dbPath);
    const created = repo1.createAccount({
      name: 'Instagram UA',
      url: 'https://www.instagram.com/ua_reels/reels/',
    });
    repo1.createSnapshot({
      accountId: created.id,
      source: 'fallback',
      videos: [{ views: 42_000 }],
    });
    repo1.close();

    const repo2 = new AnalyticsRepository(dbPath);
    reposToClose.push(repo2);
    const summary = repo2.getDashboardSummary();
    expect(summary.totalAccounts).toBe(1);
    expect(summary.globalTotalViews).toBe(42_000);
  });

  it('supports shared projectName grouping, normalization, and safe legacy SQLite migration', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const dir = mkdtempSync(join(tmpdir(), 'sva-legacy-mig-'));
    tempDirs.push(dir);
    const legacyDbPath = join(dir, 'legacy.db');

    // Create a v1.2.0-style database without project_name column
    const rawDb = new DatabaseSync(legacyDbPath);
    rawDb.exec(`
      CREATE TABLE folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT 'blue',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        url TEXT NOT NULL,
        folder_id INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO accounts (name, platform, url, folder_id, created_at, updated_at)
      VALUES ('Legacy YT', 'youtube', 'https://youtube.com/@legacy', NULL, '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z');
      CREATE TABLE snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        source TEXT NOT NULL,
        total_views INTEGER NOT NULL,
        video_count INTEGER NOT NULL,
        average_views INTEGER NOT NULL,
        top_video_views INTEGER,
        top_video_title TEXT,
        top_video_url TEXT,
        scanned_at TEXT NOT NULL
      );
      CREATE TABLE videos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        snapshot_id INTEGER NOT NULL,
        position INTEGER NOT NULL,
        external_id TEXT,
        title TEXT,
        url TEXT,
        views INTEGER NOT NULL,
        is_pinned INTEGER NOT NULL DEFAULT 0
      );
    `);
    rawDb.close();

    // Opening AnalyticsRepository migrates schema without losing existing rows
    const repo = new AnalyticsRepository(legacyDbPath);
    reposToClose.push(repo);

    const legacyAcc = repo.getAccountById(1);
    expect(legacyAcc?.projectName).toBeNull();

    const tt = repo.createAccount({
      name: 'Будні TikTok',
      url: 'https://www.tiktok.com/@budni',
      projectName: '  Будні без фільтрів  ',
    });
    expect(tt.projectName).toBe('Будні без фільтрів');

    const cleared = repo.updateAccount(tt.id, { projectName: '   ' });
    expect(cleared?.projectName).toBeNull();

    const snap = repo.createSnapshot({
      accountId: tt.id,
      source: 'auto',
      videos: [{ title: 'Dated Clip', views: 7_700, publishedAt: '2026-12-11' }],
    });
    expect(repo.getSnapshotVideos(snap.id)[0]?.publishedAt).toBe('2026-12-11');

    expect(repo.deleteSnapshot(snap.id)).toBe(true);
    expect(repo.deleteSnapshot(snap.id)).toBe(false);
    expect(repo.getSnapshotById(snap.id)).toBeNull();
    expect(repo.getSnapshotVideos(snap.id)).toEqual([]);
  });

  it('computes system counts and batched multi-account overviews/period summaries accurately', () => {
    const repo = new AnalyticsRepository(':memory:');
    reposToClose.push(repo);

    const folder = repo.createFolder({ name: 'UA', color: 'blue' });
    const acc1 = repo.createAccount({
      name: 'Channel A',
      url: 'https://www.tiktok.com/@ch_a',
      folderId: folder.id,
    });
    const acc2 = repo.createAccount({
      name: 'Channel B',
      url: 'https://www.youtube.com/@ch_b',
    });

    // 3 snapshots for acc1 so ROW_NUMBER() window picks latest (#3) and previous (#2)
    repo.createSnapshot({
      accountId: acc1.id,
      source: 'auto',
      scannedAt: '2026-12-01T10:00:00.000Z',
      videos: [{ title: 'Old clip', views: 500, publishedAt: '2026-12-01' }],
    });
    repo.createSnapshot({
      accountId: acc1.id,
      source: 'auto',
      scannedAt: '2026-12-05T10:00:00.000Z',
      videos: [{ title: 'Mid clip', views: 2_000, publishedAt: '2026-12-05' }],
    });
    repo.createSnapshot({
      accountId: acc1.id,
      source: 'auto',
      scannedAt: '2026-12-10T10:00:00.000Z',
      videos: [
        { title: 'Recent clip', views: 6_000, publishedAt: '2026-12-10' },
        { title: 'Oldest inside latest', views: 1_000, publishedAt: '2026-12-02' },
      ],
    });

    repo.createSnapshot({
      accountId: acc2.id,
      source: 'auto',
      scannedAt: '2026-12-11T10:00:00.000Z',
      videos: [
        { title: 'YT Dec 11', views: 4_000, publishedAt: '2026-12-11' },
        { title: 'Undated YT', views: 300 },
      ],
    });

    expect(repo.getSystemCounts()).toEqual({
      foldersCount: 1,
      accountsCount: 2,
      snapshotsCount: 4,
    });

    const overviews = repo.listAccountOverviews();
    expect(overviews).toHaveLength(2);
    expect(overviews[0]?.latestSnapshot?.totalViews).toBe(7_000);
    expect(overviews[0]?.previousSnapshot?.totalViews).toBe(2_000);
    expect(overviews[0]?.diff?.totalViewsDelta).toBe(5_000);
    expect(overviews[1]?.latestSnapshot?.totalViews).toBe(4_300);
    expect(overviews[1]?.previousSnapshot).toBeNull();

    const periodDashboard = repo.getDashboardSummary({
      from: '2026-12-08',
      to: '2026-12-12',
    });
    expect(periodDashboard.globalTotalViews).toBe(10_000);
    expect(periodDashboard.globalVideoCount).toBe(2);
    expect(periodDashboard.periodFilter?.undatedVideoCount).toBe(1);

    const analyzer = repo.getContentAnalyzerReport({ from: '2026-12-08', to: '2026-12-12' });
    expect(analyzer.summary.totalVideos).toBe(2);
    expect(analyzer.undatedVideoCount).toBe(1);
  });
});
