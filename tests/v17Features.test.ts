import { describe, expect, it } from 'vitest';

import { AnalyticsRepository } from '../src/db/repository.js';
import { buildServer } from '../src/server/app.js';

describe('v1.7 Global Period Filtering & Backup/Restore', () => {
  it('filters dashboard summary accurately by published date range and keeps all-time untouched', () => {
    const repo = new AnalyticsRepository(':memory:');
    try {
      const folderUa = repo.createFolder({ name: 'Україна', color: 'blue' });
      const ytAcc = repo.createAccount({
        name: 'Канал UA',
        url: 'https://www.youtube.com/@kanal_ua',
        folderId: folderUa.id,
        projectName: 'Проєкт Тест',
      });
      const ttAcc = repo.createAccount({
        name: 'TikTok UA',
        url: 'https://www.tiktok.com/@tiktok_ua',
        folderId: folderUa.id,
        projectName: 'Проєкт Тест',
      });

      // Older snapshot for YT (to verify diff becomes null during filtered view)
      repo.createSnapshot({
        accountId: ytAcc.id,
        source: 'auto',
        scannedAt: '2026-12-01T10:00:00.000Z',
        videos: [
          { title: 'Old YT', views: 500, publishedAt: '2026-11-20' },
        ],
      });

      repo.createSnapshot({
        accountId: ytAcc.id,
        source: 'auto',
        scannedAt: '2026-12-12T10:00:00.000Z',
        videos: [
          { title: 'In Dec 10', views: 1200, publishedAt: '2026-12-10T12:00:00-08:00' },
          { title: 'In Dec 05', views: 800, publishedAt: '2026-12-05' },
          { title: 'Too Old', views: 5000, publishedAt: '2026-11-15' },
          { title: 'Undated', views: 300 },
        ],
      });

      repo.createSnapshot({
        accountId: ttAcc.id,
        source: 'auto',
        scannedAt: '2026-12-12T11:00:00.000Z',
        videos: [
          { title: 'TT Dec 12', views: 2500, publishedAt: '20261212' },
          { title: 'TT Nov 01', views: 1000, publishedAt: '20261101' },
        ],
      });

      const allTime = repo.getDashboardSummary();
      expect(allTime.globalTotalViews).toBe(10800);
      expect(allTime.globalVideoCount).toBe(6);
      expect(allTime.periodFilter).toBeUndefined();
      expect(allTime.accounts[0]?.diff).not.toBeNull();

      // Reversed dates (to < from) should normalize automatically
      const decSummary = repo.getDashboardSummary({
        from: '2026-12-13',
        to: '2026-12-01',
      });

      expect(decSummary.periodFilter).toEqual({
        from: '2026-12-01',
        to: '2026-12-13',
        undatedVideoCount: 1,
      });
      expect(decSummary.globalTotalViews).toBe(4500);
      expect(decSummary.globalVideoCount).toBe(3);
      expect(decSummary.globalAverageViews).toBe(1500);

      const folderStat = decSummary.folders[0];
      expect(folderStat?.totalViews).toBe(4500);
      expect(folderStat?.videoCount).toBe(3);

      const ytFiltered = decSummary.accounts.find((a) => a.account.id === ytAcc.id);
      expect(ytFiltered?.latestSnapshot?.totalViews).toBe(2000);
      expect(ytFiltered?.latestSnapshot?.videoCount).toBe(2);
      expect(ytFiltered?.diff).toBeNull();
    } finally {
      repo.close();
    }
  });

  it('exports full backup JSON and restores atomically into another repository', () => {
    const sourceRepo = new AnalyticsRepository(':memory:');
    const targetRepo = new AnalyticsRepository(':memory:');
    try {
      const folder = sourceRepo.createFolder({ name: 'США', color: 'teal' });
      const acc = sourceRepo.createAccount({
        name: 'US Shorts',
        url: 'https://www.youtube.com/@us_shorts',
        folderId: folder.id,
        projectName: 'US Main',
      });
      sourceRepo.createSnapshot({
        accountId: acc.id,
        source: 'auto',
        scannedAt: '2026-12-12T15:00:00.000Z',
        videos: [
          {
            externalId: 'vid1',
            title: 'Pinned Hit',
            url: 'https://youtube.com/shorts/vid1',
            views: 4200,
            isPinned: true,
            publishedAt: '2026-12-11',
          },
        ],
      });

      const backup = sourceRepo.exportBackup();
      expect(backup.format).toBe('social-views-analyzer-backup');
      expect(backup.version).toBe(1);
      expect(backup.folders).toHaveLength(1);
      expect(backup.accounts).toHaveLength(1);
      expect(backup.snapshots).toHaveLength(1);
      expect(backup.snapshots[0]?.videos).toHaveLength(1);

      const restoreSummary = targetRepo.importBackup(backup);
      expect(restoreSummary).toEqual({
        foldersCount: 1,
        accountsCount: 1,
        snapshotsCount: 1,
        videosCount: 1,
      });

      const restoredDashboard = targetRepo.getDashboardSummary();
      expect(restoredDashboard.totalAccounts).toBe(1);
      expect(restoredDashboard.globalTotalViews).toBe(4200);
      expect(restoredDashboard.accounts[0]?.account.projectName).toBe('US Main');
      const restoredVideos = targetRepo.getSnapshotVideos(
        restoredDashboard.accounts[0]!.latestSnapshot!.id,
      );
      expect(restoredVideos[0]?.isPinned).toBe(true);
      expect(restoredVideos[0]?.publishedAt).toBe('2026-12-11');
    } finally {
      sourceRepo.close();
      targetRepo.close();
    }
  });

  it('serves /api/dashboard date query & /api/backup/export + /api/backup/restore and preserves DB on invalid restore', async () => {
    const repo = new AnalyticsRepository(':memory:');
    const folder = repo.createFolder({ name: 'Польща', color: 'orange' });
    const acc = repo.createAccount({
      name: 'PL Channel',
      url: 'https://www.youtube.com/@pl_channel',
      folderId: folder.id,
    });
    repo.createSnapshot({
      accountId: acc.id,
      source: 'auto',
      videos: [
        { title: 'Recent', views: 1500, publishedAt: '2026-12-10' },
        { title: 'Older', views: 3500, publishedAt: '2026-10-01' },
      ],
    });

    const app = await buildServer({ repository: repo });
    try {
      const badDateRes = await app.inject({
        method: 'GET',
        url: '/api/dashboard?from=2026-99-99',
      });
      expect(badDateRes.statusCode).toBe(400);

      const filteredRes = await app.inject({
        method: 'GET',
        url: '/api/dashboard?from=2026-12-01&to=2026-12-31',
      });
      expect(filteredRes.statusCode).toBe(200);
      const filteredBody = filteredRes.json() as {
        globalTotalViews: number;
        globalVideoCount: number;
      };
      expect(filteredBody.globalTotalViews).toBe(1500);
      expect(filteredBody.globalVideoCount).toBe(1);

      const exportRes = await app.inject({
        method: 'GET',
        url: '/api/backup/export',
      });
      expect(exportRes.statusCode).toBe(200);
      expect(exportRes.headers['content-disposition']).toContain('social-views-backup-');
      const exportedPayload = exportRes.json();

      // Reject broken restore payload without touching existing DB
      const badRestoreRes = await app.inject({
        method: 'POST',
        url: '/api/backup/restore',
        payload: { format: 'wrong', version: 1 },
      });
      expect(badRestoreRes.statusCode).toBe(400);
      expect(repo.getDashboardSummary().totalAccounts).toBe(1);

      // Modify current DB, then restore exported snapshot back
      repo.createAccount({
        name: 'Temp Account',
        url: 'https://www.tiktok.com/@temp',
      });
      expect(repo.getDashboardSummary().totalAccounts).toBe(2);

      const restoreRes = await app.inject({
        method: 'POST',
        url: '/api/backup/restore',
        payload: exportedPayload,
      });
      expect(restoreRes.statusCode).toBe(200);
      expect(restoreRes.json()).toEqual({
        foldersCount: 1,
        accountsCount: 1,
        snapshotsCount: 1,
        videosCount: 2,
      });
      expect(repo.getDashboardSummary().totalAccounts).toBe(1);
    } finally {
      await app.close();
      repo.close();
    }
  });
});
