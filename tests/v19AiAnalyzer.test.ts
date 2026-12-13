import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildModelFallbackChain,
  executeWithModelFallback,
  GeminiAnalyzerError,
  isAuthGeminiError,
  isRetryableGeminiError,
} from '../src/ai/geminiAnalyzer.js';
import { analyzeAccountVideoSets } from '../src/core/contentAnalyzer.js';
import { AnalyticsRepository } from '../src/db/repository.js';
import { buildServer } from '../src/server/app.js';
import {
  readGeminiRuntimeConfig,
  readMetaSettings,
  writeMetaSettings,
} from '../src/server/envSettings.js';

describe('v1.9 Auto-Insights, Gemini Model Fallback & AI Cache', () => {
  it('computes factual autoInsights from video titles, platforms, and weekdays', () => {
    const baseAccount = {
      id: 1,
      name: 'ТТ Канал',
      platform: 'tiktok' as const,
      url: 'https://www.tiktok.com/@test',
      folderId: null,
      projectName: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    const ytAccount = {
      ...baseAccount,
      id: 2,
      name: 'YT Канал',
      platform: 'youtube' as const,
      url: 'https://www.youtube.com/@test',
    };

    const report = analyzeAccountVideoSets(
      [
        {
          account: baseAccount,
          videos: [
            { id: 1, snapshotId: 1, position: 0, externalId: '1', title: 'Шок?', url: null, views: 10000, isPinned: false, publishedAt: '2026-12-07' },
            { id: 2, snapshotId: 1, position: 1, externalId: '2', title: 'Байт…', url: null, views: 8000, isPinned: false, publishedAt: '2026-12-07' },
            { id: 3, snapshotId: 1, position: 2, externalId: '3', title: 'Питання?', url: null, views: 9000, isPinned: false, publishedAt: '2026-12-07' },
            { id: 4, snapshotId: 1, position: 3, externalId: '4', title: 'Звичайний заголовок дуже довгий про різні речі у житті', url: null, views: 500, isPinned: false, publishedAt: '2026-12-08' },
            { id: 5, snapshotId: 1, position: 4, externalId: '5', title: 'Ще один дуже довгий опис без жодної інтриги взагалі', url: null, views: 600, isPinned: false, publishedAt: '2026-12-08' },
            { id: 6, snapshotId: 1, position: 5, externalId: '6', title: 'Третій дуже спокійний та розлогий опис про будній день', url: null, views: 700, isPinned: false, publishedAt: '2026-12-08' },
          ],
        },
        {
          account: ytAccount,
          videos: [
            { id: 7, snapshotId: 2, position: 0, externalId: '7', title: 'Короткий', url: null, views: 900, isPinned: false, publishedAt: '2026-12-09' },
            { id: 8, snapshotId: 2, position: 1, externalId: '8', title: 'Другий', url: null, views: 800, isPinned: false, publishedAt: '2026-12-09' },
            { id: 9, snapshotId: 2, position: 2, externalId: '9', title: 'Третій', url: null, views: 850, isPinned: false, publishedAt: '2026-12-09' },
          ],
        },
      ],
      new Map(),
    );

    expect(report.autoInsights.length).toBeGreaterThanOrEqual(2);
    expect(report.autoInsights.some((i) => i.id === 'hook-punctuation')).toBe(true);
    expect(report.autoInsights.some((i) => i.id === 'title-length')).toBe(true);
  });

  it('automatically falls back across Gemini models on 503/429/403 and aborts immediately on 401 auth error', async () => {
    expect(buildModelFallbackChain('gemini-4-neon')).toEqual([
      'gemini-4-neon',
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ]);
    expect(buildModelFallbackChain('gemini-4-hydrogen')).toEqual([
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
    ]);

    expect(isRetryableGeminiError(new Error('503 Service Unavailable OVERLOADED'))).toBe(true);
    expect(isAuthGeminiError(new Error('401 API_KEY_INVALID'))).toBe(true);

    // Preferred paid model fails (403 free tier), hydrogen fails (503 overloaded), flash-lite succeeds!
    const fallbackExec = await executeWithModelFallback('gemini-4-neon', async (model) => {
      if (model === 'gemini-4-neon') {
        throw new Error('403 Not available on Free tier');
      }
      if (model === 'gemini-4-hydrogen') {
        throw new Error('503 UNAVAILABLE overloaded');
      }
      return { ok: true, model };
    });

    expect(fallbackExec.modelUsed).toBe('gemini-3.5-flash-lite');
    expect(fallbackExec.fallbackUsed).toBe(true);
    expect(fallbackExec.attemptedModels).toEqual([
      'gemini-4-neon',
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
    ]);

    // 401 stops chain immediately without trying other models
    const calls: string[] = [];
    await expect(
      executeWithModelFallback('gemini-4-hydrogen', async (model) => {
        calls.push(model);
        throw new Error('401 API_KEY_INVALID');
      }),
    ).rejects.toThrow(GeminiAnalyzerError);
    expect(calls).toEqual(['gemini-4-hydrogen']);
  });

  it('stores Gemini key/model safely in .env and serves cached scope & video AI analyses', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'sva-v19-'));
    const envFilePath = join(tempDir, '.env');
    const repo = new AnalyticsRepository(':memory:');

    const acc = repo.createAccount({
      name: 'YT Тест AI',
      url: 'https://www.youtube.com/@yt_ai',
    });
    repo.createSnapshot({
      accountId: acc.id,
      source: 'auto',
      videos: [
        { externalId: 's1', title: 'Хітовий Шортс?', url: 'https://youtube.com/shorts/s1', views: 9000, publishedAt: '2026-12-12' },
        { externalId: 's2', title: 'Нормальний ролик', url: 'https://youtube.com/shorts/s2', views: 1000, publishedAt: '2026-12-11' },
        { externalId: 's3', title: 'Третій ролик', url: 'https://youtube.com/shorts/s3', views: 900, publishedAt: '2026-12-10' },
      ],
    });

    let scopeCalls = 0;
    const app = await buildServer({
      repository: repo,
      envFilePath,
      geminiAnalyzer: {
        analyzeScope: async ({ preferredModel }) => {
          scopeCalls += 1;
          return {
            result: {
              verdict: 'Питання у заголовку дає 9× приріст.',
              whatWorks: [{ pattern: 'Провокаційне питання', evidence: 'Хітовий Шортс? (9 000)' }],
              whatFails: [{ issue: 'Буденні теми', evidence: 'Третій ролик (900)' }],
              nextIdeas: [{ title: 'Чому це працює?', why: 'Закликає до дискусії' }],
              actionPlan: ['Ставити питання у перші 2 слова'],
            },
            modelUsed: 'gemini-3.5-flash-lite',
            fallbackUsed: preferredModel !== 'gemini-3.5-flash-lite',
            attemptedModels: [preferredModel, 'gemini-3.5-flash-lite'],
          };
        },
        analyzeVideo: async () => ({
          result: {
            hookFirst3Sec: 'Різке питання з першої секунди',
            baitTrigger: 'Конфлікт очікувань',
            retentionNotes: 'Швидка нарізка без пауз',
            weakSpot: 'Тихий фінал',
            howToRepeat: 'Повторити структуру питання + 2-секундний крупний план',
            suggestedTags: ['байт', 'питання'],
          },
          modelUsed: 'gemini-4-hydrogen',
          fallbackUsed: false,
          attemptedModels: ['gemini-4-hydrogen'],
        }),
      },
    });

    try {
      // Without key -> missing key error (400 GEMINI_KEY_MISSING)
      const missingRes = await app.inject({
        method: 'POST',
        url: '/api/analyzer/ai/scope',
        payload: { cacheKey: 'scope:f:all:a:all:p:all:*:*', scopeTitle: 'Усі сторінки' },
      });
      expect(missingRes.statusCode).toBe(400);

      // Save key & model via settings
      const settingsRes = await app.inject({
        method: 'POST',
        url: '/api/settings/meta',
        payload: {
          geminiApiKey: 'AIzaSyFakeTestKeyForUnitTests',
          geminiModel: 'gemini-4-hydrogen',
        },
      });
      expect(settingsRes.statusCode).toBe(200);
      expect(readMetaSettings({ envFilePath, useProcessEnvFallback: false })).toMatchObject({
        hasGeminiApiKey: true,
        geminiModel: 'gemini-4-hydrogen',
      });
      expect(readGeminiRuntimeConfig({ envFilePath, useProcessEnvFallback: false }).apiKey).toBe(
        'AIzaSyFakeTestKeyForUnitTests',
      );

      // Generate scope AI analysis -> calls analyzer once, caches result
      const genScopeRes = await app.inject({
        method: 'POST',
        url: '/api/analyzer/ai/scope',
        payload: { cacheKey: 'scope:f:all:a:all:p:all:*:*', scopeTitle: 'Усі сторінки' },
      });
      expect(genScopeRes.statusCode).toBe(200);
      const body1 = genScopeRes.json() as {
        analysis: { modelUsed: string; fallbackUsed: boolean; result: { verdict: string } };
        cached: boolean;
      };
      expect(body1.cached).toBe(false);
      expect(body1.analysis.fallbackUsed).toBe(true);
      expect(body1.analysis.modelUsed).toBe('gemini-3.5-flash-lite');
      expect(scopeCalls).toBe(1);

      // Second request returns cached result without calling Gemini again
      const cachedScopeRes = await app.inject({
        method: 'POST',
        url: '/api/analyzer/ai/scope',
        payload: { cacheKey: 'scope:f:all:a:all:p:all:*:*', scopeTitle: 'Усі сторінки' },
      });
      expect(cachedScopeRes.statusCode).toBe(200);
      expect((cachedScopeRes.json() as { cached: boolean }).cached).toBe(true);
      expect(scopeCalls).toBe(1);

      // Video AI review route
      const videoRes = await app.inject({
        method: 'POST',
        url: '/api/analyzer/ai/video',
        payload: { accountId: acc.id, videoKey: 'ext:s1' },
      });
      expect(videoRes.statusCode).toBe(200);
      expect(
        (videoRes.json() as { analysis: { result: { suggestedTags: string[] } } }).analysis.result
          .suggestedTags,
      ).toEqual(['байт', 'питання']);

      // Backup preserves aiAnalyses
      const backup = repo.exportBackup();
      expect(backup.aiAnalyses).toHaveLength(2);
    } finally {
      await app.close();
      repo.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
