import { describe, expect, it } from 'vitest';

import {
  analyzeAccountVideoSets,
  buildStableVideoKey,
  computeMedian,
  countTitleWords,
} from '../src/core/contentAnalyzer.js';
import { AnalyticsRepository } from '../src/db/repository.js';
import { buildServer } from '../src/server/app.js';

describe('v1.8 Content Analyzer & Video Knowledge Base', () => {
  it('computes accurate medians, stable video keys, and word counts', () => {
    expect(computeMedian([])).toBe(0);
    expect(computeMedian([1000])).toBe(1000);
    expect(computeMedian([100, 500, 10000])).toBe(500);
    expect(computeMedian([100, 400, 600, 9000])).toBe(500);

    expect(
      buildStableVideoKey({
        externalId: 'ABC123 ',
        url: 'https://youtube.com/shorts/abc123?si=999',
        title: 'Test',
      }),
    ).toBe('ext:abc123');

    expect(
      buildStableVideoKey({
        externalId: null,
        url: 'https://www.tiktok.com/@user/video/777/?lang=uk-UA',
        title: 'Test',
      }),
    ).toBe('url:https://www.tiktok.com/@user/video/777');

    expect(countTitleWords('Один два три')).toBe(3);
    expect(countTitleWords('Чому це сталось #shorts #fyp')).toBe(5);
    expect(countTitleWords(null)).toBe(0);
  });

  it('persists video annotations across new snapshots, computes tagStats, and preserves backward-compatible backups', () => {
    const repo = new AnalyticsRepository(':memory:');
    try {
      const ua = repo.createFolder({ name: 'Україна', color: 'blue' });
      const ytAcc = repo.createAccount({
        name: 'YT Тест',
        url: 'https://www.youtube.com/@yt_test',
        folderId: ua.id,
      });

      const snap1 = repo.createSnapshot({
        accountId: ytAcc.id,
        source: 'auto',
        scannedAt: '2026-12-10T10:00:00.000Z',
        videos: [
          {
            externalId: 'v1',
            title: 'Жорсткий байт',
            url: 'https://youtube.com/shorts/v1',
            views: 5000,
            publishedAt: '2026-12-09',
          },
          {
            externalId: 'v2',
            title: 'Спокійний уривок про роботу ввечері',
            url: 'https://youtube.com/shorts/v2',
            views: 1000,
            publishedAt: '2026-12-08',
          },
          {
            externalId: 'v3',
            title: 'Провал без інтриги',
            url: 'https://youtube.com/shorts/v3',
            views: 400,
            publishedAt: '2026-12-07',
          },
        ],
      });
      expect(snap1.totalViews).toBe(6400);

      repo.upsertVideoAnnotation({
        accountId: ytAcc.id,
        videoKey: 'ext:v1',
        tags: ['Байт', 'байт', 'Конфлікт'],
        note: 'Сильний старт на 1-й секунді',
        isFavorite: true,
      });

      // Re-scan creates a new snapshot, annotations remain linked by stable videoKey
      repo.createSnapshot({
        accountId: ytAcc.id,
        source: 'auto',
        scannedAt: '2026-12-12T10:00:00.000Z',
        videos: [
          {
            externalId: 'v1',
            title: 'Жорсткий байт',
            url: 'https://youtube.com/shorts/v1',
            views: 6000,
            publishedAt: '2026-12-09',
          },
          {
            externalId: 'v2',
            title: 'Спокійний уривок про роботу ввечері',
            url: 'https://youtube.com/shorts/v2',
            views: 1000,
            publishedAt: '2026-12-08',
          },
          {
            externalId: 'v3',
            title: 'Провал без інтриги',
            url: 'https://youtube.com/shorts/v3',
            views: 400,
            publishedAt: '2026-12-07',
          },
        ],
      });

      const report = repo.getContentAnalyzerReport({ folderId: ua.id });
      expect(report.summary.totalVideos).toBe(3);
      expect(report.summary.medianViews).toBe(1000);
      expect(report.summary.hitCount).toBe(1);
      expect(report.summary.underperformCount).toBe(1);
      expect(report.summary.favoriteCount).toBe(1);
      expect(report.summary.annotatedCount).toBe(1);

      const top = report.items[0];
      expect(top?.videoKey).toBe('ext:v1');
      expect(top?.outlierScore).toBe(6);
      expect(top?.tier).toBe('hit');
      expect(top?.tags).toEqual(['Байт', 'Конфлікт']);
      expect(top?.note).toBe('Сильний старт на 1-й секунді');

      expect(report.tagStats).toHaveLength(2);
      expect(report.tagStats[0]?.hitRatePercent).toBe(100);
      expect(report.tagStats[0]?.medianViews).toBe(6000);

      // Export & Restore keeps annotations intact
      const backup = repo.exportBackup();
      expect(backup.annotations).toHaveLength(1);

      const restoredRepo = new AnalyticsRepository(':memory:');
      try {
        restoredRepo.importBackup(backup);
        const restoredReport = restoredRepo.getContentAnalyzerReport();
        expect(restoredReport.summary.annotatedCount).toBe(1);
        expect(restoredReport.items[0]?.tags).toEqual(['Байт', 'Конфлікт']);

        // Old backup format without `annotations` still restores cleanly
        const legacyBackup = { ...backup };
        delete legacyBackup.annotations;
        restoredRepo.importBackup(legacyBackup);
        expect(restoredRepo.listVideoAnnotations()).toHaveLength(0);
      } finally {
        restoredRepo.close();
      }

      // Clearing tags, note and favorite removes the row cleanly
      repo.upsertVideoAnnotation({
        accountId: ytAcc.id,
        videoKey: 'ext:v1',
        tags: [],
        note: '   ',
        isFavorite: false,
      });
      expect(repo.listVideoAnnotations(ytAcc.id)).toHaveLength(0);
    } finally {
      repo.close();
    }
  });

  it('exposes GET /api/analyzer and PUT /api/analyzer/annotations with strict validation', async () => {
    const repo = new AnalyticsRepository(':memory:');
    const acc = repo.createAccount({
      name: 'TT Analyzer',
      url: 'https://www.tiktok.com/@tt_analyzer',
    });
    repo.createSnapshot({
      accountId: acc.id,
      source: 'auto',
      videos: [
        { externalId: 't1', title: 'Байт ролик', views: 9000, publishedAt: '2026-12-12' },
        { externalId: 't2', title: 'Звичайний', views: 1000, publishedAt: '2026-12-11' },
        { externalId: 't4', title: 'Середній', views: 800, publishedAt: '2026-12-10' },
        { externalId: 't3', title: 'Старий ролик', views: 1000, publishedAt: '2026-10-01' },
      ],
    });

    const app = await buildServer({ repository: repo });
    try {
      const putRes = await app.inject({
        method: 'PUT',
        url: '/api/analyzer/annotations',
        payload: {
          accountId: acc.id,
          videoKey: 'ext:t1',
          tags: ['байт'],
          note: 'Крутий початок',
          isFavorite: true,
        },
      });
      expect(putRes.statusCode).toBe(200);

      const getRes = await app.inject({
        method: 'GET',
        url: '/api/analyzer?from=2026-12-01&to=2026-12-31',
      });
      expect(getRes.statusCode).toBe(200);
      const body = getRes.json() as ReturnType<typeof analyzeAccountVideoSets>;
      expect(body.summary.totalVideos).toBe(3);
      expect(body.summary.hitCount).toBe(1);
      expect(body.items[0]?.tags).toEqual(['байт']);
      expect(body.items[0]?.isFavorite).toBe(true);

      const badRes = await app.inject({
        method: 'GET',
        url: '/api/analyzer?platform=unknown',
      });
      expect(badRes.statusCode).toBe(400);

      const badPutRes = await app.inject({
        method: 'PUT',
        url: '/api/analyzer/annotations',
        payload: { accountId: 9999, videoKey: 'ext:t1', tags: [], note: '', isFavorite: true },
      });
      expect(badPutRes.statusCode).toBe(404);
    } finally {
      await app.close();
      repo.close();
    }
  });
});
