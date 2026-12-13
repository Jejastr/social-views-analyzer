import type { FastifyInstance, FastifyReply } from 'fastify';

import {
  analyzeScopeWithGemini,
  analyzeVideoWithGemini,
  analyzeViralPlaybookWithGemini,
  GeminiAnalyzerError,
} from '../../ai/geminiAnalyzer.js';
import { isIsoCalendarDate } from '../../core/dateUtils.js';
import type {
  Platform,
  ReviewedVideoDigest,
  ScopeAiSummaryResult,
  StoredAiAnalysis,
  VideoAiReviewResult,
  ViralPlaybookResult,
} from '../../core/types.js';
import type { AnalyticsRepository } from '../../db/repository.js';
import { readGeminiRuntimeConfig } from '../envSettings.js';
import { isRecord, isValidPlatform, parsePositiveId } from './routeUtils.js';

export interface GeminiAnalyzerService {
  analyzeScope: typeof analyzeScopeWithGemini;
  analyzeVideo: typeof analyzeVideoWithGemini;
  analyzeViralPlaybook?: typeof analyzeViralPlaybookWithGemini;
}

export interface RegisterAnalyzerRoutesDeps {
  repository: AnalyticsRepository;
  geminiAnalyzer?: GeminiAnalyzerService;
  envFilePath?: string;
}

function parseScopeRequestBody(body: Record<string, unknown>): {
  from?: string;
  to?: string;
  folderId?: number | 'unassigned';
  accountId?: number;
  platform?: Platform;
  scopeTitle: string;
} {
  const from =
    typeof body.from === 'string' && body.from.trim().length > 0
      ? body.from.trim()
      : undefined;
  const to =
    typeof body.to === 'string' && body.to.trim().length > 0
      ? body.to.trim()
      : undefined;
  const folderId =
    body.folderId === 'unassigned'
      ? 'unassigned'
      : parsePositiveId(body.folderId) ?? undefined;
  const accountId = parsePositiveId(body.accountId) ?? undefined;
  const platform = isValidPlatform(body.platform) ? body.platform : undefined;
  const scopeTitle =
    typeof body.scopeTitle === 'string' && body.scopeTitle.trim().length > 0
      ? body.scopeTitle.trim()
      : 'Усі сторінки';

  return {
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
    ...(folderId !== undefined ? { folderId } : {}),
    ...(accountId !== undefined ? { accountId } : {}),
    ...(platform !== undefined ? { platform } : {}),
    scopeTitle,
  };
}

function sendGeminiError(
  reply: FastifyReply,
  error: unknown,
  fallbackUk: string,
): FastifyReply {
  if (error instanceof GeminiAnalyzerError) {
    return reply.code(error.statusCode).send({
      error: {
        code: error.code,
        userMessageUk: error.message,
      },
    });
  }
  return reply.code(502).send({
    error: {
      code: 'GEMINI_REQUEST_FAILED',
      userMessageUk: error instanceof Error ? error.message : fallbackUk,
    },
  });
}

export function registerAnalyzerRoutes(
  app: FastifyInstance,
  deps: RegisterAnalyzerRoutesDeps,
): void {
  const { repository, envFilePath } = deps;
  const geminiAnalyzer: GeminiAnalyzerService = deps.geminiAnalyzer ?? {
    analyzeScope: analyzeScopeWithGemini,
    analyzeVideo: analyzeVideoWithGemini,
    analyzeViralPlaybook: analyzeViralPlaybookWithGemini,
  };

  const readRuntime = () =>
    readGeminiRuntimeConfig(
      envFilePath !== undefined ? { envFilePath } : undefined,
    );

  app.get<{
    Querystring: {
      from?: string;
      to?: string;
      folderId?: string;
      accountId?: string;
      platform?: string;
    };
  }>('/api/analyzer', async (request, reply) => {
    const rawFrom =
      typeof request.query.from === 'string' ? request.query.from.trim() : undefined;
    const rawTo =
      typeof request.query.to === 'string' ? request.query.to.trim() : undefined;
    const from = rawFrom && rawFrom.length > 0 ? rawFrom : undefined;
    const to = rawTo && rawTo.length > 0 ? rawTo : undefined;

    if (
      (from !== undefined && !isIsoCalendarDate(from)) ||
      (to !== undefined && !isIsoCalendarDate(to))
    ) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректний формат дати періоду (очікується РРРР-ММ-ДД).',
        },
      });
    }

    let folderId: number | 'unassigned' | undefined;
    const rawFolder = request.query.folderId?.trim();
    if (rawFolder && rawFolder.length > 0) {
      if (rawFolder === 'unassigned') {
        folderId = 'unassigned';
      } else {
        const parsedFolder = parsePositiveId(rawFolder);
        if (parsedFolder === null) {
          return reply.code(400).send({
            error: {
              code: 'VALIDATION_ERROR',
              userMessageUk: 'Некоректний ідентифікатор папки.',
            },
          });
        }
        folderId = parsedFolder;
      }
    }

    let accountId: number | undefined;
    const rawAccount = request.query.accountId?.trim();
    if (rawAccount && rawAccount.length > 0) {
      const parsedAcc = parsePositiveId(rawAccount);
      if (parsedAcc === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Некоректний ідентифікатор сторінки.',
          },
        });
      }
      accountId = parsedAcc;
    }

    let platform: Platform | undefined;
    const rawPlatform = request.query.platform?.trim();
    if (rawPlatform && rawPlatform.length > 0) {
      if (!isValidPlatform(rawPlatform)) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Непідтримувана соцмережа у фільтрі.',
          },
        });
      }
      platform = rawPlatform;
    }

    return repository.getContentAnalyzerReport({
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(folderId !== undefined ? { folderId } : {}),
      ...(accountId !== undefined ? { accountId } : {}),
      ...(platform !== undefined ? { platform } : {}),
    });
  });

  app.put('/api/analyzer/annotations', async (request, reply) => {
    if (!isRecord(request.body)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректні дані нотатки відео.',
        },
      });
    }

    const accountId = parsePositiveId(request.body.accountId);
    const rawKey = request.body.videoKey;
    const rawTags = request.body.tags;
    const rawNote = request.body.note;
    const rawFav = request.body.isFavorite;

    if (
      accountId === null ||
      typeof rawKey !== 'string' ||
      rawKey.trim().length === 0 ||
      !Array.isArray(rawTags) ||
      !rawTags.every((t) => typeof t === 'string') ||
      typeof rawNote !== 'string' ||
      typeof rawFav !== 'boolean'
    ) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Перевірте поля тегів та нотатки відео.',
        },
      });
    }

    if (repository.getAccountById(accountId) === null) {
      return reply.code(404).send({
        error: {
          code: 'NOT_FOUND',
          userMessageUk: 'Сторінку не знайдено.',
        },
      });
    }

    const saved = repository.upsertVideoAnnotation({
      accountId,
      videoKey: rawKey,
      tags: rawTags,
      note: rawNote,
      isFavorite: rawFav,
    });
    return reply.code(200).send(saved);
  });

  app.get<{ Querystring: { cacheKey?: string } }>(
    '/api/analyzer/ai/scope',
    async (request) => {
      const runtime = readRuntime();
      const cacheKey = request.query.cacheKey?.trim();
      const analysis =
        cacheKey && cacheKey.length > 0
          ? repository.getAiAnalysis<ScopeAiSummaryResult>(cacheKey)
          : null;
      return {
        hasGeminiApiKey: runtime.apiKey.length > 0,
        configuredModel: runtime.model,
        analysis,
      };
    },
  );

  app.post('/api/analyzer/ai/scope', async (request, reply) => {
    if (!isRecord(request.body) || typeof request.body.cacheKey !== 'string') {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректні параметри AI-підсумку.',
        },
      });
    }

    const cacheKey = request.body.cacheKey.trim();
    if (cacheKey.length === 0) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Не вказано ключ зрізу для аналізу.',
        },
      });
    }

    if (request.body.forceRefresh !== true) {
      const cached = repository.getAiAnalysis<ScopeAiSummaryResult>(cacheKey);
      if (cached !== null) {
        return reply.code(200).send({ analysis: cached, cached: true });
      }
    }

    const runtime = readRuntime();
    if (runtime.apiKey.length === 0) {
      return reply.code(400).send({
        error: {
          code: 'GEMINI_KEY_MISSING',
          userMessageUk:
            'Спочатку вставте безкоштовний ключ Gemini API у Налаштуваннях, щоб запускати AI-розбір.',
        },
      });
    }

    const { from, to, folderId, accountId, platform, scopeTitle } =
      parseScopeRequestBody(request.body);

    const report = repository.getContentAnalyzerReport({
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(folderId !== undefined ? { folderId } : {}),
      ...(accountId !== undefined ? { accountId } : {}),
      ...(platform !== undefined ? { platform } : {}),
    });

    if (report.summary.totalVideos === 0) {
      return reply.code(400).send({
        error: {
          code: 'EMPTY_SCOPE',
          userMessageUk: 'У цьому зрізі ще немає відео для AI-аналізу.',
        },
      });
    }

    try {
      const reviewedStrong: ReviewedVideoDigest[] = [];
      const reviewedWeak: ReviewedVideoDigest[] = [];

      for (const item of report.items) {
        const storedReview = repository.getAiAnalysis<VideoAiReviewResult>(
          `video:${String(item.accountId)}:${item.videoKey}`,
        );
        if (storedReview === null) {
          continue;
        }
        const digest: ReviewedVideoDigest = {
          accountId: item.accountId,
          videoKey: item.videoKey,
          title: item.title,
          platform: item.platform,
          accountName: item.accountName,
          views: item.views,
          outlierScore: item.outlierScore,
          tier: item.tier,
          review: storedReview.result,
        };
        if (item.tier === 'underperform' || (item.tier === 'normal' && item.outlierScore < 1.0)) {
          reviewedWeak.push(digest);
        } else {
          reviewedStrong.push(digest);
        }
      }

      reviewedStrong.sort((a, b) => b.outlierScore - a.outlierScore || b.views - a.views);
      reviewedWeak.sort((a, b) => a.outlierScore - b.outlierScore || a.views - b.views);
      const reviewedVideos = [
        ...reviewedStrong.slice(0, 8),
        ...reviewedWeak.slice(0, 5),
      ];

      const exec = await geminiAnalyzer.analyzeScope({
        apiKey: runtime.apiKey,
        preferredModel: runtime.model,
        scopeTitle,
        report,
        reviewedVideos,
      });
      const stored: StoredAiAnalysis<ScopeAiSummaryResult> = {
        cacheKey,
        kind: 'scope',
        modelUsed: exec.modelUsed,
        fallbackUsed: exec.fallbackUsed,
        attemptedModels: exec.attemptedModels,
        videoCount: report.summary.totalVideos,
        result: exec.result,
        createdAt: new Date().toISOString(),
      };
      repository.saveAiAnalysis(stored);
      return reply.code(200).send({ analysis: stored, cached: false });
    } catch (error) {
      return sendGeminiError(
        reply,
        error,
        'Не вдалося виконати AI-підсумок через Gemini.',
      );
    }
  });

  app.get<{ Querystring: { accountId?: string; videoKey?: string } }>(
    '/api/analyzer/ai/video',
    async (request) => {
      const runtime = readRuntime();
      const accountId = parsePositiveId(request.query.accountId);
      const videoKey = request.query.videoKey?.trim();
      const analysis =
        accountId !== null && videoKey && videoKey.length > 0
          ? repository.getAiAnalysis<VideoAiReviewResult>(
              `video:${String(accountId)}:${videoKey}`,
            )
          : null;
      return {
        hasGeminiApiKey: runtime.apiKey.length > 0,
        configuredModel: runtime.model,
        analysis,
      };
    },
  );

  app.post('/api/analyzer/ai/video', async (request, reply) => {
    if (!isRecord(request.body)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректні дані для розбору відео.',
        },
      });
    }

    const accountId = parsePositiveId(request.body.accountId);
    const videoKey =
      typeof request.body.videoKey === 'string' ? request.body.videoKey.trim() : '';
    if (accountId === null || videoKey.length === 0) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Вкажіть коректний канал і відео для розбору.',
        },
      });
    }

    const cacheKey = `video:${String(accountId)}:${videoKey}`;
    if (request.body.forceRefresh !== true) {
      const cached = repository.getAiAnalysis<VideoAiReviewResult>(cacheKey);
      if (cached !== null) {
        return reply.code(200).send({ analysis: cached, cached: true });
      }
    }

    const runtime = readRuntime();
    if (runtime.apiKey.length === 0) {
      return reply.code(400).send({
        error: {
          code: 'GEMINI_KEY_MISSING',
          userMessageUk:
            'Спочатку додайте безкоштовний ключ Gemini API у Налаштуваннях.',
        },
      });
    }

    const report = repository.getContentAnalyzerReport({ accountId });
    const targetItem = report.items.find((it) => it.videoKey === videoKey);
    if (!targetItem) {
      return reply.code(404).send({
        error: {
          code: 'NOT_FOUND',
          userMessageUk: 'Це відео не знайдено в останньому зрізі каналу.',
        },
      });
    }

    try {
      const exec = await geminiAnalyzer.analyzeVideo({
        apiKey: runtime.apiKey,
        preferredModel: runtime.model,
        item: targetItem,
      });
      const stored: StoredAiAnalysis<VideoAiReviewResult> = {
        cacheKey,
        kind: 'video',
        modelUsed: exec.modelUsed,
        fallbackUsed: exec.fallbackUsed,
        attemptedModels: exec.attemptedModels,
        videoCount: 1,
        result: exec.result,
        createdAt: new Date().toISOString(),
      };
      repository.saveAiAnalysis(stored);
      return reply.code(200).send({ analysis: stored, cached: false });
    } catch (error) {
      return sendGeminiError(
        reply,
        error,
        'Не вдалося розібрати відео через Gemini.',
      );
    }
  });

  app.get<{ Querystring: { cacheKey?: string } }>(
    '/api/analyzer/ai/viral',
    async (request) => {
      const runtime = readRuntime();
      const cacheKey = request.query.cacheKey?.trim();
      const analysis =
        cacheKey && cacheKey.length > 0
          ? repository.getAiAnalysis<ViralPlaybookResult>(`viral:${cacheKey}`)
          : null;
      return {
        hasGeminiApiKey: runtime.apiKey.length > 0,
        configuredModel: runtime.model,
        analysis,
      };
    },
  );

  app.post('/api/analyzer/ai/viral', async (request, reply) => {
    if (!isRecord(request.body) || typeof request.body.cacheKey !== 'string') {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректні параметри формули хітів.',
        },
      });
    }

    const cacheKey = request.body.cacheKey.trim();
    if (cacheKey.length === 0) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Не вказано ключ вибірки для формули хітів.',
        },
      });
    }

    const viralCacheKey = `viral:${cacheKey}`;
    if (request.body.forceRefresh !== true) {
      const cached = repository.getAiAnalysis<ViralPlaybookResult>(viralCacheKey);
      if (cached !== null) {
        return reply.code(200).send({ analysis: cached, cached: true });
      }
    }

    const runtime = readRuntime();
    if (runtime.apiKey.length === 0) {
      return reply.code(400).send({
        error: {
          code: 'GEMINI_KEY_MISSING',
          userMessageUk:
            'Спочатку вставте безкоштовний ключ Gemini API у Налаштуваннях, щоб збирати формулу хітів.',
        },
      });
    }

    const { from, to, folderId, accountId, platform, scopeTitle } =
      parseScopeRequestBody(request.body);

    const report = repository.getContentAnalyzerReport({
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      ...(folderId !== undefined ? { folderId } : {}),
      ...(accountId !== undefined ? { accountId } : {}),
      ...(platform !== undefined ? { platform } : {}),
    });

    if (report.summary.totalVideos === 0) {
      return reply.code(400).send({
        error: {
          code: 'EMPTY_SCOPE',
          userMessageUk: 'У цій вибірці ще немає відео для формули хітів.',
        },
      });
    }

    try {
      const reviewedViral: ReviewedVideoDigest[] = [];
      for (const item of report.items) {
        const storedReview = repository.getAiAnalysis<VideoAiReviewResult>(
          `video:${String(item.accountId)}:${item.videoKey}`,
        );
        if (storedReview === null) {
          continue;
        }
        reviewedViral.push({
          accountId: item.accountId,
          videoKey: item.videoKey,
          title: item.title,
          platform: item.platform,
          accountName: item.accountName,
          views: item.views,
          outlierScore: item.outlierScore,
          tier: item.tier,
          review: storedReview.result,
        });
      }

      reviewedViral.sort((a, b) => {
        const aHit = a.tier === 'hit' ? 1 : 0;
        const bHit = b.tier === 'hit' ? 1 : 0;
        if (aHit !== bHit) {
          return bHit - aHit;
        }
        return b.outlierScore - a.outlierScore || b.views - a.views;
      });

      const topViralDigests = reviewedViral.slice(0, 8);
      const runPlaybook =
        geminiAnalyzer.analyzeViralPlaybook ?? analyzeViralPlaybookWithGemini;
      const exec = await runPlaybook({
        apiKey: runtime.apiKey,
        preferredModel: runtime.model,
        scopeTitle,
        viralVideos: topViralDigests,
        report,
      });

      const stored: StoredAiAnalysis<ViralPlaybookResult> = {
        cacheKey: viralCacheKey,
        kind: 'scope',
        modelUsed: exec.modelUsed,
        fallbackUsed: exec.fallbackUsed,
        attemptedModels: exec.attemptedModels,
        videoCount:
          topViralDigests.length > 0 ? topViralDigests.length : report.summary.hitCount,
        result: exec.result,
        createdAt: new Date().toISOString(),
      };
      repository.saveAiAnalysis(stored);
      return reply.code(200).send({ analysis: stored, cached: false });
    } catch (error) {
      return sendGeminiError(
        reply,
        error,
        'Не вдалося сформувати формулу хітів через Gemini.',
      );
    }
  });
}
