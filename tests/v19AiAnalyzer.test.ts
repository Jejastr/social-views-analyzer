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
import {
  analyzeAccountVideoSets,
  computeCrossPostComparisons,
  selectTopViralVideos,
  selectVideosForScopeReview,
} from '../src/core/contentAnalyzer.js';
import type { AnalyzedVideoItem, ReviewedVideoDigest } from '../src/core/types.js';
import { AnalyticsRepository } from '../src/db/repository.js';
import { buildServer } from '../src/server/app.js';
import {
  readGeminiRuntimeConfig,
  readMetaSettings,
  writeMetaSettings,
} from '../src/server/envSettings.js';
import {
  buildAnalyzerVideosCsv,
  buildCrossPostsCsv,
  buildScopeAiClipboardText,
  buildViralBriefClipboardText,
} from '../web/src/utils/export.js';

describe('v1.9 Auto-Insights, Gemini Model Fallback & AI Cache', () => {
  it('computes factual autoInsights from platforms and weekdays without caption-based heuristics', () => {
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
            { id: 5, snapshotId: 1, position: 4, externalId: '5', title: 'Ще один ролик', url: null, views: 600, isPinned: false, publishedAt: '2026-12-08' },
            { id: 6, snapshotId: 1, position: 5, externalId: '6', title: 'Третій ролик', url: null, views: 700, isPinned: false, publishedAt: '2026-12-08' },
            { id: 10, snapshotId: 1, position: 6, externalId: '10', title: 'Четвертий ролик', url: null, views: 800, isPinned: false, publishedAt: '2026-12-08' },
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

    expect(report.autoInsights.some((i) => i.id === 'platform-edge')).toBe(true);
    expect(report.autoInsights.some((i) => i.id === 'best-weekday')).toBe(true);
    expect(report.autoInsights.some((i) => i.id === 'hook-punctuation')).toBe(false);
    expect(report.autoInsights.some((i) => i.id === 'title-length')).toBe(false);
    expect(
      report.autoInsights.every((i) => !`${i.title} ${i.detail}`.toLowerCase().includes('медіан')),
    ).toBe(true);
  });

  it('selectVideosForScopeReview picks hits + underperformers, skips dead cross-post copies, and skips missing URLs', () => {
    const makeItem = (
      id: number,
      title: string | null,
      url: string | null,
      views: number,
      outlierScore: number,
      platform: AnalyzedVideoItem['platform'] = 'tiktok',
    ): AnalyzedVideoItem => ({
      videoKey: `ext:v${String(id)}`,
      accountId: platform === 'tiktok' ? 1 : 2,
      accountName: platform === 'tiktok' ? 'ТТ' : 'YT',
      platform,
      folderId: null,
      projectName: null,
      title,
      url,
      views,
      publishedAt: '2026-12-10',
      isPinned: false,
      channelMedianViews: 1000,
      outlierScore,
      tier: outlierScore >= 2.5 ? 'hit' : outlierScore <= 0.45 ? 'underperform' : 'normal',
      titleWordCount: title ? title.split(/\s+/).length : 0,
      tags: [],
      note: '',
      isFavorite: false,
    });

    const items: AnalyzedVideoItem[] = [
      makeItem(1, 'Спільний хіт тижня', null, 50000, 50), // missing URL -> skipped
      makeItem(2, 'Спільний хіт тижня', 'https://tiktok.com/@a/video/2', 40000, 40, 'tiktok'),
      makeItem(3, '  спільний   хіт тижня ', 'https://youtube.com/shorts/3', 30000, 30, 'youtube'), // cross-post dup -> skipped
      makeItem(4, 'Другий заліт без повтору', 'https://youtube.com/shorts/4', 12000, 12, 'youtube'),
      makeItem(5, 'Слабке відео 1', 'https://tiktok.com/@a/video/5', 90, 0.09, 'tiktok'),
      makeItem(6, 'Слабке відео 2', 'https://tiktok.com/@a/video/6', 150, 0.15, 'tiktok'),
      makeItem(7, 'Спільний хіт тижня', 'https://youtube.com/shorts/7', 1, 0, 'youtube'), // dead cross-post copy of TikTok hit -> excluded from underperformers!
    ];

    const selection = selectVideosForScopeReview(items, 2, 2);
    expect(selection.hits.map((h) => h.videoKey)).toEqual(['ext:v2', 'ext:v4']);
    expect(selection.underperformers.map((u) => u.videoKey)).toEqual(['ext:v5', 'ext:v6']);
    expect(selection.ordered.map((o) => `${o.role}:${o.item.videoKey}`)).toEqual([
      'hit:ext:v2',
      'hit:ext:v4',
      'underperform:ext:v5',
      'underperform:ext:v6',
    ]);

    const topViral = selectTopViralVideos(items, 3);
    expect(topViral.map((v) => v.videoKey)).toEqual(['ext:v2', 'ext:v4', 'ext:v6']);

    const cross = computeCrossPostComparisons([
      makeItem(1, 'Спільний хіт тижня', null, 50000, 50, 'tiktok'),
      makeItem(2, 'Спільний хіт тижня', 'https://youtube.com/shorts/2', 1000, 1, 'youtube'),
      makeItem(8, 'Хіт', 'https://tiktok.com/@a/video/8', 5000, 5, 'tiktok'), // < 6 chars -> skipped
      makeItem(9, 'Хіт', 'https://youtube.com/shorts/9', 500, 0.5, 'youtube'),
    ]);
    expect(cross).toHaveLength(1);
    expect(cross[0]).toMatchObject({
      title: 'Спільний хіт тижня',
      bestPlatform: 'tiktok',
      bestViews: 50000,
      worstViews: 1000,
      gapMultiplier: 50,
    });
    expect(cross[0]?.entries.map((e) => `${e.platform}:${String(e.views)}`)).toEqual([
      'tiktok:50000',
      'youtube:1000',
    ]);
  });

  it('formats 1-click Viral Brief clipboard text with all structured sections', () => {
    const brief = buildViralBriefClipboardText({
      scopeTitle: 'Україна',
      nowIso: '2026-12-13T18:00:00.000Z',
      playbook: {
        formulaSummary: 'Гостре питання в перші 2 секунди + швидкий монтаж.',
        editingChecklist: ['Прибрати паузи на старті', 'Додати крупні субтитри'],
        viralQuestions: [{ question: 'Чому це працює?', why: 'Провокує дискусію' }],
        titleTemplates: [{ template: 'Чому [тема]?', example: 'Чому ціни ростуть?' }],
        subtitleTips: ['Виділяти ключове слово жовтим'],
        improvements: [{ area: 'Фінал', action: 'Закінчувати відкритим питанням' }],
      },
    });
    expect(brief).toContain('Формула хітів — Україна');
    expect(brief).toContain('Головний принцип:');
    expect(brief).toContain('Чекліст перед публікацією:');
    expect(brief).toContain('Питання / перші фрази на старт:');
    expect(brief).toContain('Шаблони заголовків і плашок:');
    expect(brief).toContain('Субтитри та написи в кадрі:');
    expect(brief).toContain('Що покращити прямо зараз:');
    expect(brief).toContain('Чому ціни ростуть?');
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
    let viralCalls = 0;
    let lastReviewedPassed: readonly ReviewedVideoDigest[] = [];
    let lastViralHitsPassed: readonly ReviewedVideoDigest[] = [];
    const app = await buildServer({
      repository: repo,
      envFilePath,
      geminiAnalyzer: {
        analyzeScope: async ({ preferredModel, reviewedVideos = [] }) => {
          scopeCalls += 1;
          lastReviewedPassed = reviewedVideos;
          return {
            result: {
              verdict: 'Питання у перші секунди відео дає 9× приріст.',
              whatWorks: [{ pattern: 'Провокаційне питання', evidence: 'Хітовий Шортс? (9 000)' }],
              whatFails: [{ issue: 'Буденні теми', evidence: 'Третій ролик (900)' }],
              nextIdeas: [{ title: 'Чому це працює?', why: 'Закликає до дискусії' }],
              actionPlan: ['Ставити питання у перші 2 секунди'],
              reviewedVideosCount: reviewedVideos.length,
              reviewedHitsCount: reviewedVideos.filter((r) => r.tier === 'hit').length,
              reviewedUnderperformCount: reviewedVideos.filter((r) => r.tier !== 'hit').length,
            },
            modelUsed: 'gemini-3.5-flash-lite',
            fallbackUsed: preferredModel !== 'gemini-3.5-flash-lite',
            attemptedModels: [preferredModel, 'gemini-3.5-flash-lite'],
          };
        },
        analyzeVideo: async () => ({
          result: {
            coreTopic: 'Суперечка про ціни',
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
        analyzeViralPlaybook: async ({ viralVideos }) => {
          viralCalls += 1;
          lastViralHitsPassed = viralVideos;
          return {
            result: {
              formulaSummary: 'Короткий старт із гострого питання у перші 2 секунди.',
              editingChecklist: ['Поставити запитання в перші 2 секунди', 'Прибрати довгі паузи'],
              viralQuestions: [{ question: 'Чому це коштує стільки?', why: 'Провокує коментарі' }],
              titleTemplates: [{ template: 'Чому [тема]?', example: 'Чому ціни ростуть?' }],
              subtitleTips: ['Виділяти ключове слово жовтим кольором у перші 2 секунди'],
              improvements: [{ area: 'Звук', action: 'Додати чіткий акцент на фінальній фразі' }],
              analyzedHitsCount: viralVideos.length,
            },
            modelUsed: 'gemini-4-hydrogen',
            fallbackUsed: false,
            attemptedModels: ['gemini-4-hydrogen'],
          };
        },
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
        (videoRes.json() as { analysis: { result: { coreTopic?: string; suggestedTags: string[] } } }).analysis
          .result,
      ).toMatchObject({
        coreTopic: 'Суперечка про ціни',
        suggestedTags: ['байт', 'питання'],
      });

      // Analyzer report now exposes hasAiReview: true for reviewed video and crossPosts array
      const analyzerRes = await app.inject({ method: 'GET', url: '/api/analyzer' });
      expect(analyzerRes.statusCode).toBe(200);
      const analyzerJson = analyzerRes.json() as {
        items: AnalyzedVideoItem[];
        crossPosts?: unknown[];
      };
      expect(Array.isArray(analyzerJson.crossPosts)).toBe(true);
      expect(analyzerJson.items.find((i) => i.videoKey === 'ext:s1')?.hasAiReview).toBe(true);
      expect(analyzerJson.items.find((i) => i.videoKey === 'ext:s2')?.hasAiReview).toBe(false);

      // Refreshing scope AI passes cached video reviews (with coreTopic) into analyzeScope
      const refreshScopeRes = await app.inject({
        method: 'POST',
        url: '/api/analyzer/ai/scope',
        payload: {
          cacheKey: 'scope:f:all:a:all:p:all:*:*',
          scopeTitle: 'Усі сторінки',
          forceRefresh: true,
        },
      });
      expect(refreshScopeRes.statusCode).toBe(200);
      expect(lastReviewedPassed).toHaveLength(1);
      expect(lastReviewedPassed[0]).toMatchObject({
        videoKey: 'ext:s1',
        review: { coreTopic: 'Суперечка про ціни' },
      });

      // Viral playbook routes (GET + POST + caching)
      const viralInitRes = await app.inject({
        method: 'GET',
        url: '/api/analyzer/ai/viral?cacheKey=scope:f:all:a:all:p:all:*:*',
      });
      expect(viralInitRes.statusCode).toBe(200);
      expect((viralInitRes.json() as { analysis: unknown }).analysis).toBeNull();

      const viralGenRes = await app.inject({
        method: 'POST',
        url: '/api/analyzer/ai/viral',
        payload: {
          cacheKey: 'scope:f:all:a:all:p:all:*:*',
          scopeTitle: 'Усі сторінки',
        },
      });
      expect(viralGenRes.statusCode).toBe(200);
      expect(viralCalls).toBe(1);
      expect(lastViralHitsPassed).toHaveLength(1);
      expect(lastViralHitsPassed[0]?.videoKey).toBe('ext:s1');

      const viralCachedRes = await app.inject({
        method: 'POST',
        url: '/api/analyzer/ai/viral',
        payload: {
          cacheKey: 'scope:f:all:a:all:p:all:*:*',
          scopeTitle: 'Усі сторінки',
        },
      });
      expect(viralCachedRes.statusCode).toBe(200);
      expect((viralCachedRes.json() as { cached: boolean }).cached).toBe(true);
      expect(viralCalls).toBe(1);

      // Backup preserves aiAnalyses (scope + video + viral)
      const backup = repo.exportBackup();
      expect(backup.aiAnalyses).toHaveLength(3);
    } finally {
      await app.close();
      repo.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('formats 1-click Scope AI summary clipboard text with all non-empty sections', () => {
    const text = buildScopeAiClipboardText({
      scopeTitle: 'Усі сторінки (30 днів)',
      nowIso: '2026-12-13T18:00:00.000Z',
      analysis: {
        verdict: 'Глядачі найкраще додивляються короткі суперечки.',
        actionPlan: ['Зняти 3 нові історії', 'Прискорити вступ'],
        whatWorks: [
          {
            pattern: 'Гостре питання на 1-й секунді',
            evidence: 'Відео з цим форматом набрали в 4× більше.',
          },
        ],
        whatFails: [
          {
            issue: 'Повільний вступ без інтриги',
            evidence: 'Середні перегляди впали до 300.',
          },
        ],
        nextIdeas: [
          {
            title: 'Скільки коштує реальний ремонт?',
            why: 'Провокує коментарі.',
          },
        ],
      },
    });

    expect(text).toContain('AI-аналіз контенту — Усі сторінки (30 днів)');
    expect(text).toContain('Короткий висновок:\nГлядачі найкраще додивляються короткі суперечки.');
    expect(text).toContain('Що зробити цього тижня:\n1. Зняти 3 нові історії\n2. Прискорити вступ');
    expect(text).toContain('Що працює:\n• Гостре питання на 1-й секунді — Відео з цим форматом набрали в 4× більше.');
    expect(text).toContain('Що не заходить:\n• Повільний вступ без інтриги — Середні перегляди впали до 300.');
    expect(text).toContain('Ідеї для наступних відео:\n1. Скільки коштує реальний ремонт? — Провокує коментарі.');
  });

  it('exports filtered analyzer videos and cross-posts to UTF-8 BOM CSV with proper quoting', () => {
    const videosCsv = buildAnalyzerVideosCsv([
      {
        accountId: 1,
        accountName: 'Мій TikTok',
        platform: 'tiktok',
        folderId: null,
        projectName: null,
        videoKey: 'ext:v1',
        title: 'Секрет, про який "мовчать"',
        titleWordCount: 4,
        url: 'https://www.tiktok.com/@me/video/1',
        views: 42500,
        publishedAt: '2026-12-10T10:00:00.000Z',
        isPinned: false,
        channelMedianViews: 1000,
        outlierScore: 42.5,
        tier: 'hit',
        tags: ['байт', 'інтрига'],
        note: 'Гарний хук',
        isFavorite: true,
        hasAiReview: true,
      },
      {
        accountId: 2,
        accountName: 'Мій YT',
        platform: 'youtube',
        folderId: null,
        projectName: null,
        videoKey: 'ext:v2',
        title: 'Звичайний ролик',
        titleWordCount: 2,
        url: null,
        views: 120,
        publishedAt: null,
        isPinned: false,
        channelMedianViews: 1000,
        outlierScore: 0.12,
        tier: 'underperform',
        tags: [],
        note: '',
        isFavorite: false,
        hasAiReview: false,
      },
    ]);

    expect(videosCsv.startsWith('\uFEFF')).toBe(true);
    expect(videosCsv).toContain(
      'Сторінка,Платформа,Назва відео,Перегляди,Краще за норму (×),Статус,Дата публікації,Обране,Теги,Нотатка,Посилання',
    );
    expect(videosCsv).toContain(
      'Мій TikTok,TikTok,"Секрет, про який ""мовчать""",42500,43,Хіт,10.12.2026,Так,#байт #інтрига,Гарний хук,https://www.tiktok.com/@me/video/1',
    );
    expect(videosCsv).toContain(
      'Мій YT,YouTube Shorts,Звичайний ролик,120,0.1,Слабке,,Ні,,,',
    );

    const crossPostsCsv = buildCrossPostsCsv([
      {
        title: 'Секрет, про який мовчать',
        bestPlatform: 'tiktok',
        bestViews: 42500,
        worstViews: 120,
        gapMultiplier: 354.2,
        entries: [
          {
            accountId: 1,
            accountName: 'Мій TikTok',
            platform: 'tiktok',
            videoKey: 'ext:v1',
            url: 'https://www.tiktok.com/@me/video/1',
            views: 42500,
            outlierScore: 42.5,
            hasAiReview: true,
          },
          {
            accountId: 2,
            accountName: 'Мій YT',
            platform: 'youtube',
            videoKey: 'ext:v2',
            url: 'https://www.youtube.com/shorts/v2',
            views: 120,
            outlierScore: 0.1,
            hasAiReview: false,
          },
        ],
      },
    ]);

    expect(crossPostsCsv.startsWith('\uFEFF')).toBe(true);
    expect(crossPostsCsv).toContain(
      'Назва відео,Лідер,Макс. перегляди,Мін. перегляди,Розрив (×),Порівняння по платформах,Посилання лідера',
    );
    expect(crossPostsCsv).toContain(
      '"Секрет, про який мовчать",TikTok,42500,120,354,TikTok: 42500 | YouTube Shorts: 120,https://www.tiktok.com/@me/video/1',
    );
  });
});
