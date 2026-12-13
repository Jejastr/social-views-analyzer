import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';

import {
  createDefaultAdapterRegistry,
  type AdapterRegistry,
} from '../adapters/adapterRegistry.js';
import { AccountScannerService } from '../adapters/scannerService.js';
import { PlatformAdapterError } from '../adapters/types.js';
import {
  checkYtDlpStatus,
  installYtDlpBinary,
  type YtDlpStatus,
} from '../adapters/ytDlpInstaller.js';
import {
  analyzeScopeWithGemini,
  analyzeVideoWithGemini,
  analyzeViralPlaybookWithGemini,
  GeminiAnalyzerError,
} from '../ai/geminiAnalyzer.js';
import { isIsoCalendarDate } from '../core/dateUtils.js';
import {
  FOLDER_COLORS,
  PLATFORMS,
  SNAPSHOT_SOURCES,
  type BackupPayload,
  type BackupSnapshotEntry,
  type CreateAccountInput,
  type Folder,
  type FolderColor,
  type Platform,
  type ReviewedVideoDigest,
  type ScopeAiSummaryResult,
  type SnapshotSource,
  type StoredAiAnalysis,
  type StoredVideoRecord,
  type UpdateAccountInput,
  type UpdateFolderInput,
  type VideoAiReviewResult,
  type VideoAnnotationRecord,
  type VideoEntry,
  type ViralPlaybookResult,
} from '../core/types.js';
import { AnalyticsRepository } from '../db/repository.js';
import {
  isValidGeminiModel,
  readGeminiRuntimeConfig,
  readMetaSettings,
  writeMetaSettings,
} from './envSettings.js';

export interface GeminiAnalyzerService {
  analyzeScope: typeof analyzeScopeWithGemini;
  analyzeVideo: typeof analyzeVideoWithGemini;
  analyzeViralPlaybook?: typeof analyzeViralPlaybookWithGemini;
}

export interface BuildServerOptions {
  repository?: AnalyticsRepository;
  registry?: AdapterRegistry;
  scannerService?: AccountScannerService;
  geminiAnalyzer?: GeminiAnalyzerService;
  checkYtDlpFn?: () => Promise<YtDlpStatus>;
  installYtDlpFn?: () => Promise<YtDlpStatus>;
  envFilePath?: string;
  dbPath?: string;
  staticDir?: string;
  logger?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidPlatform(value: unknown): value is Platform {
  return typeof value === 'string' && (PLATFORMS as readonly string[]).includes(value);
}

function isValidFolderColor(value: unknown): value is FolderColor {
  return typeof value === 'string' && (FOLDER_COLORS as readonly string[]).includes(value);
}

function isValidSnapshotSource(value: unknown): value is SnapshotSource {
  return typeof value === 'string' && (SNAPSHOT_SOURCES as readonly string[]).includes(value);
}

function parseBackupPayload(raw: unknown): BackupPayload | null {
  if (
    !isRecord(raw) ||
    raw.format !== 'social-views-analyzer-backup' ||
    raw.version !== 1 ||
    !Array.isArray(raw.folders) ||
    !Array.isArray(raw.accounts) ||
    !Array.isArray(raw.snapshots)
  ) {
    return null;
  }

  const folders: Folder[] = [];
  for (const item of raw.folders) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'number' ||
      !Number.isInteger(item.id) ||
      typeof item.name !== 'string' ||
      item.name.trim().length === 0 ||
      !isValidFolderColor(item.color) ||
      typeof item.createdAt !== 'string' ||
      typeof item.updatedAt !== 'string'
    ) {
      return null;
    }
    folders.push({
      id: item.id,
      name: item.name,
      color: item.color,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  const accounts: BackupPayload['accounts'] = [];
  for (const item of raw.accounts) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'number' ||
      !Number.isInteger(item.id) ||
      typeof item.name !== 'string' ||
      item.name.trim().length === 0 ||
      !isValidPlatform(item.platform) ||
      typeof item.url !== 'string' ||
      item.url.trim().length === 0 ||
      (item.folderId !== null &&
        (typeof item.folderId !== 'number' || !Number.isInteger(item.folderId))) ||
      (item.projectName !== null &&
        item.projectName !== undefined &&
        typeof item.projectName !== 'string') ||
      typeof item.createdAt !== 'string' ||
      typeof item.updatedAt !== 'string'
    ) {
      return null;
    }
    accounts.push({
      id: item.id,
      name: item.name,
      platform: item.platform,
      url: item.url,
      folderId: item.folderId,
      projectName: item.projectName ?? null,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  const snapshots: BackupSnapshotEntry[] = [];
  for (const item of raw.snapshots) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'number' ||
      !Number.isInteger(item.id) ||
      typeof item.accountId !== 'number' ||
      !Number.isInteger(item.accountId) ||
      !isValidSnapshotSource(item.source) ||
      typeof item.totalViews !== 'number' ||
      !Number.isFinite(item.totalViews) ||
      typeof item.videoCount !== 'number' ||
      !Number.isFinite(item.videoCount) ||
      typeof item.averageViews !== 'number' ||
      !Number.isFinite(item.averageViews) ||
      typeof item.scannedAt !== 'string' ||
      !Array.isArray(item.videos)
    ) {
      return null;
    }

    let topVideo: BackupSnapshotEntry['topVideo'] = null;
    if (item.topVideo !== null && item.topVideo !== undefined) {
      if (
        !isRecord(item.topVideo) ||
        typeof item.topVideo.views !== 'number' ||
        !Number.isFinite(item.topVideo.views)
      ) {
        return null;
      }
      topVideo = {
        views: item.topVideo.views,
        title: typeof item.topVideo.title === 'string' ? item.topVideo.title : null,
        url: typeof item.topVideo.url === 'string' ? item.topVideo.url : null,
      };
    }

    const videos: StoredVideoRecord[] = [];
    for (let idx = 0; idx < item.videos.length; idx += 1) {
      const v = item.videos[idx];
      if (
        !isRecord(v) ||
        typeof v.views !== 'number' ||
        !Number.isFinite(v.views) ||
        v.views < 0
      ) {
        return null;
      }
      videos.push({
        id: typeof v.id === 'number' && Number.isInteger(v.id) ? v.id : idx + 1,
        snapshotId: item.id,
        position: typeof v.position === 'number' && Number.isInteger(v.position) ? v.position : idx,
        externalId: typeof v.externalId === 'string' ? v.externalId : null,
        title: typeof v.title === 'string' ? v.title : null,
        url: typeof v.url === 'string' ? v.url : null,
        views: v.views,
        isPinned: v.isPinned === true,
        publishedAt: typeof v.publishedAt === 'string' ? v.publishedAt : null,
      });
    }

    snapshots.push({
      id: item.id,
      accountId: item.accountId,
      source: item.source,
      totalViews: item.totalViews,
      videoCount: item.videoCount,
      averageViews: item.averageViews,
      topVideo,
      scannedAt: item.scannedAt,
      videos,
    });
  }

  const annotations: VideoAnnotationRecord[] = [];
  if (raw.annotations !== undefined) {
    if (!Array.isArray(raw.annotations)) {
      return null;
    }
    for (const item of raw.annotations) {
      if (
        !isRecord(item) ||
        typeof item.accountId !== 'number' ||
        !Number.isInteger(item.accountId) ||
        typeof item.videoKey !== 'string' ||
        item.videoKey.trim().length === 0 ||
        !Array.isArray(item.tags) ||
        typeof item.note !== 'string' ||
        typeof item.isFavorite !== 'boolean' ||
        typeof item.updatedAt !== 'string'
      ) {
        return null;
      }
      const tags = item.tags.filter((t): t is string => typeof t === 'string');
      annotations.push({
        accountId: item.accountId,
        videoKey: item.videoKey,
        tags,
        note: item.note,
        isFavorite: item.isFavorite,
        updatedAt: item.updatedAt,
      });
    }
  }

  const aiAnalyses: StoredAiAnalysis<unknown>[] = [];
  if (raw.aiAnalyses !== undefined) {
    if (!Array.isArray(raw.aiAnalyses)) {
      return null;
    }
    for (const item of raw.aiAnalyses) {
      if (
        !isRecord(item) ||
        typeof item.cacheKey !== 'string' ||
        (item.kind !== 'scope' && item.kind !== 'video') ||
        typeof item.modelUsed !== 'string' ||
        typeof item.fallbackUsed !== 'boolean' ||
        typeof item.createdAt !== 'string' ||
        !isRecord(item.result)
      ) {
        return null;
      }
      aiAnalyses.push({
        cacheKey: item.cacheKey,
        kind: item.kind,
        modelUsed: item.modelUsed,
        fallbackUsed: item.fallbackUsed,
        attemptedModels: Array.isArray(item.attemptedModels)
          ? item.attemptedModels.filter((m): m is string => typeof m === 'string')
          : [],
        videoCount: typeof item.videoCount === 'number' ? item.videoCount : 0,
        result: item.result,
        createdAt: item.createdAt,
      });
    }
  }

  return {
    format: 'social-views-analyzer-backup',
    version: 1,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    folders,
    accounts,
    snapshots,
    ...(raw.annotations !== undefined ? { annotations } : {}),
    ...(raw.aiAnalyses !== undefined ? { aiAnalyses } : {}),
  };
}

function parsePositiveId(raw: unknown): number | null {
  const num = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isInteger(num) || num < 1) {
    return null;
  }
  return num;
}

function parseOptionalFolderId(
  raw: unknown,
): { valid: true; value: number | null } | { valid: false } {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: null };
  }
  const id = parsePositiveId(raw);
  if (id === null) {
    return { valid: false };
  }
  return { valid: true, value: id };
}

function parseOptionalProjectName(
  raw: unknown,
): { valid: true; value: string | null } | { valid: false } {
  if (raw === undefined || raw === null) {
    return { valid: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { valid: false };
  }
  const trimmed = raw.trim();
  return { valid: true, value: trimmed.length > 0 ? trimmed : null };
}

function parseImportedVideoEntries(rawVideos: unknown): VideoEntry[] | null {
  if (!Array.isArray(rawVideos) || rawVideos.length === 0 || rawVideos.length > 2000) {
    return null;
  }

  const parsed: VideoEntry[] = [];
  for (const item of rawVideos) {
    if (!isRecord(item)) {
      return null;
    }
    const rawViews = item.views;
    if (
      typeof rawViews !== 'number' ||
      !Number.isFinite(rawViews) ||
      rawViews < 0
    ) {
      return null;
    }

    const title =
      typeof item.title === 'string' && item.title.trim().length > 0
        ? item.title.trim().slice(0, 240)
        : undefined;
    const url =
      typeof item.url === 'string' && item.url.trim().length > 0
        ? item.url.trim().slice(0, 600)
        : undefined;
    const publishedAt =
      typeof item.publishedAt === 'string' && item.publishedAt.trim().length > 0
        ? item.publishedAt.trim().slice(0, 64)
        : undefined;
    const isPinned = item.isPinned === true;

    parsed.push({
      views: Math.round(rawViews),
      ...(title !== undefined ? { title } : {}),
      ...(url !== undefined ? { url } : {}),
      ...(publishedAt !== undefined ? { publishedAt } : {}),
      ...(isPinned ? { isPinned: true } : {}),
    });
  }

  return parsed;
}

const SVA_CLIPBOARD_PREFIX = 'SVA_IMPORT_V1:';

function tryParseClipboardImportText(rawText: string): VideoEntry[] | null {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith(SVA_CLIPBOARD_PREFIX)) {
    return null;
  }
  const jsonPart = trimmed.slice(SVA_CLIPBOARD_PREFIX.length).trim();
  try {
    const parsed: unknown = JSON.parse(jsonPart);
    if (!isRecord(parsed)) {
      return null;
    }
    return parseImportedVideoEntries(parsed.videos);
  } catch {
    return null;
  }
}

function translateAccountValidationError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/folder/i.test(message)) {
    return 'Обрану папку не знайдено. Оновіть сторінку та спробуйте ще раз.';
  }
  if (/name/i.test(message)) {
    return 'Впишіть назву для цієї сторінки, щоб легко її впізнати.';
  }
  if (/url/i.test(message) && /empty/i.test(message)) {
    return 'Вставте посилання на сторінку в соцмережі.';
  }
  if (/platform/i.test(message)) {
    return 'За цим посиланням не вдалося впізнати соцмережу. Підійде адреса сторінки з TikTok, YouTube, Instagram або Facebook.';
  }
  return 'Перевірте, чи правильно вказано назву та посилання на сторінку.';
}

export async function buildServer(
  options: BuildServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
  });

  const ownsRepository = options.repository === undefined;
  const repository =
    options.repository ??
    new AnalyticsRepository(options.dbPath ?? './data/analytics.db');
  const registry = options.registry ?? createDefaultAdapterRegistry();
  const scanner =
    options.scannerService ?? new AccountScannerService(repository, registry);
  const geminiAnalyzer: GeminiAnalyzerService = options.geminiAnalyzer ?? {
    analyzeScope: analyzeScopeWithGemini,
    analyzeVideo: analyzeVideoWithGemini,
    analyzeViralPlaybook: analyzeViralPlaybookWithGemini,
  };

  if (ownsRepository) {
    app.addHook('onClose', async () => {
      repository.close();
    });
  }

  app.get('/api/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
  }));

  const checkYtDlp =
    options.checkYtDlpFn ??
    (() => checkYtDlpStatus({ configuredPath: process.env.YTDLP_PATH }));
  const installYtDlp = options.installYtDlpFn ?? (() => installYtDlpBinary());

  let cachedYtDlp: { value: YtDlpStatus; expiresAt: number } | null = null;
  let inFlightYtDlp: Promise<YtDlpStatus> | null = null;

  const getCachedYtDlpStatus = async (): Promise<YtDlpStatus> => {
    const now = Date.now();
    if (cachedYtDlp !== null && now < cachedYtDlp.expiresAt) {
      return cachedYtDlp.value;
    }
    if (inFlightYtDlp === null) {
      inFlightYtDlp = checkYtDlp()
        .then((status) => {
          const ttlMs = status.installed ? 300_000 : 10_000;
          cachedYtDlp = { value: status, expiresAt: Date.now() + ttlMs };
          return status;
        })
        .finally(() => {
          inFlightYtDlp = null;
        });
    }
    return inFlightYtDlp;
  };

  app.get('/api/tools/yt-dlp', async () => {
    const status = await getCachedYtDlpStatus();
    return {
      installed: status.installed,
      version: status.version,
    };
  });

  app.get('/api/settings/meta', async () =>
    readMetaSettings(
      options.envFilePath !== undefined
        ? { envFilePath: options.envFilePath }
        : undefined,
    ),
  );

  app.post('/api/settings/meta', async (request, reply) => {
    if (!isRecord(request.body)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректні дані налаштувань.',
        },
      });
    }

    const rawYtKey = request.body.youtubeApiKey;
    const rawClearYt = request.body.clearYoutubeApiKey;
    const rawToken = request.body.metaAccessToken;
    const rawClear = request.body.clearToken;
    const rawIgId = request.body.instagramBusinessAccountId;
    const rawFbId = request.body.facebookPageId;
    const rawGeminiKey = request.body.geminiApiKey;
    const rawClearGemini = request.body.clearGeminiApiKey;
    const rawGeminiModel = request.body.geminiModel;

    if (
      (rawYtKey !== undefined && typeof rawYtKey !== 'string') ||
      (rawToken !== undefined && typeof rawToken !== 'string') ||
      (rawIgId !== undefined && typeof rawIgId !== 'string') ||
      (rawFbId !== undefined && typeof rawFbId !== 'string') ||
      (rawGeminiKey !== undefined && typeof rawGeminiKey !== 'string') ||
      (rawGeminiModel !== undefined && !isValidGeminiModel(rawGeminiModel))
    ) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Перевірте поля налаштувань або обрану модель Gemini.',
        },
      });
    }

    try {
      const updated = writeMetaSettings(
        {
          ...(rawYtKey !== undefined ? { youtubeApiKey: rawYtKey } : {}),
          ...(rawClearYt === true ? { clearYoutubeApiKey: true } : {}),
          ...(rawToken !== undefined ? { metaAccessToken: rawToken } : {}),
          ...(rawClear === true ? { clearToken: true } : {}),
          ...(rawIgId !== undefined ? { instagramBusinessAccountId: rawIgId } : {}),
          ...(rawFbId !== undefined ? { facebookPageId: rawFbId } : {}),
          ...(rawGeminiKey !== undefined ? { geminiApiKey: rawGeminiKey } : {}),
          ...(rawClearGemini === true ? { clearGeminiApiKey: true } : {}),
          ...(rawGeminiModel !== undefined ? { geminiModel: rawGeminiModel } : {}),
        },
        options.envFilePath !== undefined
          ? { envFilePath: options.envFilePath }
          : undefined,
      );
      return reply.code(200).send(updated);
    } catch {
      return reply.code(500).send({
        error: {
          code: 'SETTINGS_WRITE_FAILED',
          userMessageUk: 'Не вдалося зберегти налаштування на диск.',
        },
      });
    }
  });

  app.post('/api/tools/yt-dlp/install', async (_request, reply) => {
    cachedYtDlp = null;
    try {
      const status = await installYtDlp();
      const ttlMs = status.installed ? 300_000 : 10_000;
      cachedYtDlp = { value: status, expiresAt: Date.now() + ttlMs };
      return reply.code(200).send({
        installed: status.installed,
        version: status.version,
      });
    } catch (error) {
      return reply.code(502).send({
        error: {
          code: 'INSTALL_FAILED',
          userMessageUk:
            error instanceof Error
              ? error.message
              : 'Не вдалося завантажити модуль автоматично. Перевірте інтернет і спробуйте ще раз.',
        },
      });
    }
  });

  app.get<{ Querystring: { from?: string; to?: string } }>(
    '/api/dashboard',
    async (request, reply) => {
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

      return repository.getDashboardSummary({
        ...(from !== undefined ? { from } : {}),
        ...(to !== undefined ? { to } : {}),
      });
    },
  );

  app.get('/api/backup/export', async (_request, reply) => {
    const payload = repository.exportBackup();
    const todayIso = new Date().toISOString().slice(0, 10);
    return reply
      .header(
        'Content-Disposition',
        `attachment; filename="social-views-backup-${todayIso}.json"`,
      )
      .send(payload);
  });

  app.post(
    '/api/backup/restore',
    { config: {}, bodyLimit: 15 * 1024 * 1024 },
    async (request, reply) => {
      const validated = parseBackupPayload(request.body);
      if (validated === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk:
              'Обраний файл не є дійсною резервною копією Social Views Analyzer.',
          },
        });
      }

      try {
        const result = repository.importBackup(validated);
        return reply.code(200).send(result);
      } catch (error) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk:
              error instanceof Error
                ? error.message
                : 'Не вдалося відновити дані з резервної копії.',
          },
        });
      }
    },
  );

  // Folders (GEO / Project groups) endpoints
  app.get('/api/folders', async () => repository.listFolders());

  app.post('/api/folders', async (request, reply) => {
    if (!isRecord(request.body) || typeof request.body.name !== 'string') {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Вкажіть назву папки (наприклад: Україна або США).',
        },
      });
    }

    const rawColor = request.body.color;
    if (rawColor !== undefined && rawColor !== '' && !isValidFolderColor(rawColor)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Обрано непідтримуваний колір папки.',
        },
      });
    }

    try {
      const folder = repository.createFolder({
        name: request.body.name,
        ...(isValidFolderColor(rawColor) ? { color: rawColor } : {}),
      });
      return reply.code(201).send(folder);
    } catch {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Назва папки не може бути порожньою.',
        },
      });
    }
  });

  app.patch<{ Params: { id: string } }>('/api/folders/:id', async (request, reply) => {
    const id = parsePositiveId(request.params.id);
    if (id === null) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректний ідентифікатор папки.',
        },
      });
    }

    if (!isRecord(request.body)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Перевірте дані для оновлення папки.',
        },
      });
    }

    const updateInput: UpdateFolderInput = {};
    if (request.body.name !== undefined) {
      if (typeof request.body.name !== 'string') {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', userMessageUk: 'Некоректна назва папки.' },
        });
      }
      updateInput.name = request.body.name;
    }

    if (request.body.color !== undefined) {
      if (!isValidFolderColor(request.body.color)) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', userMessageUk: 'Некоректний колір папки.' },
        });
      }
      updateInput.color = request.body.color;
    }

    try {
      const updated = repository.updateFolder(id, updateInput);
      if (updated === null) {
        return reply.code(404).send({
          error: { code: 'NOT_FOUND', userMessageUk: 'Папку не знайдено.' },
        });
      }
      return reply.code(200).send(updated);
    } catch {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Назва папки не може бути порожньою.',
        },
      });
    }
  });

  app.delete<{ Params: { id: string } }>('/api/folders/:id', async (request, reply) => {
    const id = parsePositiveId(request.params.id);
    if (id === null) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректний ідентифікатор папки.',
        },
      });
    }

    const deleted = repository.deleteFolder(id);
    if (!deleted) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', userMessageUk: 'Папку не знайдено.' },
      });
    }

    return reply.code(204).send();
  });

  // Accounts endpoints
  app.get('/api/accounts', async () => repository.listAccounts());

  app.post('/api/accounts', async (request, reply) => {
    if (!isRecord(request.body)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Будь ласка, вкажіть назву та посилання на сторінку.',
        },
      });
    }

    const rawName = request.body.name;
    const rawUrl = request.body.url;
    const rawPlatform = request.body.platform;
    const parsedFolder = parseOptionalFolderId(request.body.folderId);
    const parsedProject = parseOptionalProjectName(request.body.projectName);

    if (typeof rawName !== 'string' || typeof rawUrl !== 'string') {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Будь ласка, вкажіть назву та посилання на сторінку.',
        },
      });
    }

    if (!parsedFolder.valid) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Обрано некоректну папку.',
        },
      });
    }

    if (rawPlatform !== undefined && rawPlatform !== '' && !isValidPlatform(rawPlatform)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Вказано непідтримувану соцмережу.',
        },
      });
    }

    if (!parsedProject.valid) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректна назва спільного проєкту.',
        },
      });
    }

    const input: CreateAccountInput = {
      name: rawName,
      url: rawUrl,
      folderId: parsedFolder.value,
      projectName: parsedProject.value,
      ...(isValidPlatform(rawPlatform) ? { platform: rawPlatform } : {}),
    };

    try {
      const created = repository.createAccount(input);
      return reply.code(201).send(created);
    } catch (error) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: translateAccountValidationError(error),
        },
      });
    }
  });

  app.patch<{ Params: { id: string } }>('/api/accounts/:id', async (request, reply) => {
    const id = parsePositiveId(request.params.id);
    if (id === null) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректний ідентифікатор сторінки.',
        },
      });
    }

    if (!isRecord(request.body)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Перевірте дані для оновлення сторінки.',
        },
      });
    }

    const updateInput: UpdateAccountInput = {};
    if (request.body.name !== undefined) {
      if (typeof request.body.name !== 'string') {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', userMessageUk: 'Некоректна назва сторінки.' },
        });
      }
      updateInput.name = request.body.name;
    }

    if (request.body.url !== undefined) {
      if (typeof request.body.url !== 'string') {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', userMessageUk: 'Некоректне посилання.' },
        });
      }
      updateInput.url = request.body.url;
    }

    if (request.body.platform !== undefined && request.body.platform !== '') {
      if (!isValidPlatform(request.body.platform)) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Вказано непідтримувану соцмережу.',
          },
        });
      }
      updateInput.platform = request.body.platform;
    }

    if (request.body.folderId !== undefined) {
      const parsedFolder = parseOptionalFolderId(request.body.folderId);
      if (!parsedFolder.valid) {
        return reply.code(400).send({
          error: { code: 'VALIDATION_ERROR', userMessageUk: 'Обрано некоректну папку.' },
        });
      }
      updateInput.folderId = parsedFolder.value;
    }

    if (request.body.projectName !== undefined) {
      const parsedProject = parseOptionalProjectName(request.body.projectName);
      if (!parsedProject.valid) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Некоректна назва спільного проєкту.',
          },
        });
      }
      updateInput.projectName = parsedProject.value;
    }

    try {
      const updated = repository.updateAccount(id, updateInput);
      if (updated === null) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            userMessageUk: 'Сторінку не знайдено.',
          },
        });
      }
      return reply.code(200).send(updated);
    } catch (error) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: translateAccountValidationError(error),
        },
      });
    }
  });

  app.delete<{ Params: { id: string } }>('/api/accounts/:id', async (request, reply) => {
    const id = parsePositiveId(request.params.id);
    if (id === null) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Некоректний ідентифікатор сторінки.',
        },
      });
    }

    const deleted = repository.deleteAccount(id);
    if (!deleted) {
      return reply.code(404).send({
        error: {
          code: 'NOT_FOUND',
          userMessageUk: 'Сторінку не знайдено.',
        },
      });
    }

    return reply.code(204).send();
  });

  app.post<{ Params: { id: string } }>(
    '/api/accounts/:id/scan/auto',
    async (request, reply) => {
      const id = parsePositiveId(request.params.id);
      if (id === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Некоректний ідентифікатор сторінки.',
          },
        });
      }

      const account = repository.getAccountById(id);
      if (account === null) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            userMessageUk: 'Сторінку не знайдено.',
          },
        });
      }

      try {
        const result = await scanner.scanAccountAuto(id);
        return reply.code(200).send(result);
      } catch (error) {
        if (error instanceof PlatformAdapterError) {
          return reply.code(422).send({
            error: {
              code: error.code,
              platform: error.platform,
              userMessageUk: error.userMessageUk,
              fallbackRecommended: error.fallbackRecommended,
            },
          });
        }
        return reply.code(500).send({
          error: {
            code: 'INTERNAL_ERROR',
            userMessageUk:
              'Сталася внутрішня помилка під час підрахунку. Спробуйте ще раз або порахуйте зі скопійованої сторінки.',
            fallbackRecommended: true,
          },
        });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/accounts/:id/scan/fallback',
    async (request, reply) => {
      const id = parsePositiveId(request.params.id);
      if (id === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Некоректний ідентифікатор сторінки.',
          },
        });
      }

      const account = repository.getAccountById(id);
      if (account === null) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            userMessageUk: 'Сторінку не знайдено.',
          },
        });
      }

      if (!isRecord(request.body) || typeof request.body.rawText !== 'string') {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Вставте скопійований текст сторінки для підрахунку.',
          },
        });
      }

      const excludePinned = request.body.excludePinned === true;
      const structuredImport = tryParseClipboardImportText(request.body.rawText);
      if (structuredImport !== null) {
        const filteredVideos = excludePinned
          ? structuredImport.filter((v) => !v.isPinned)
          : structuredImport;
        if (filteredVideos.length === 0) {
          return reply.code(422).send({
            error: {
              code: 'PARSE_ERROR',
              platform: account.platform,
              userMessageUk: 'Список імпортованих відео порожній.',
              fallbackRecommended: true,
            },
          });
        }
        const snapshot = repository.createSnapshot({
          accountId: id,
          source: 'fallback',
          videos: filteredVideos,
        });
        return reply.code(200).send({
          snapshot,
          ignoredHeaderStats: 0,
        });
      }

      try {
        const result = scanner.scanAccountFallback(id, request.body.rawText, {
          excludePinned,
        });
        return reply.code(200).send(result);
      } catch (error) {
        if (error instanceof PlatformAdapterError) {
          return reply.code(422).send({
            error: {
              code: error.code,
              platform: error.platform,
              userMessageUk: error.userMessageUk,
              fallbackRecommended: error.fallbackRecommended,
            },
          });
        }
      return reply.code(500).send({
          error: {
            code: 'INTERNAL_ERROR',
            userMessageUk: 'Сталася помилка під час обробки вставленого тексту.',
          },
        });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/accounts/:id/scan/imported',
    async (request, reply) => {
      const id = parsePositiveId(request.params.id);
      if (id === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Некоректний ідентифікатор сторінки.',
          },
        });
      }

      const account = repository.getAccountById(id);
      if (account === null) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            userMessageUk: 'Сторінку не знайдено.',
          },
        });
      }

      if (!isRecord(request.body)) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Не передано список відео для збереження.',
          },
        });
      }

      const videos = parseImportedVideoEntries(request.body.videos);
      if (videos === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk:
              'Не вдалося розпізнати список відео. Прокрутіть вкладку Reels у браузері та спробуйте ще раз.',
          },
        });
      }

      const snapshot = repository.createSnapshot({
        accountId: id,
        source: 'fallback',
        videos,
      });

      return reply.code(200).send({ snapshot });
    },
  );

  app.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
    '/api/accounts/:id/snapshots',
    async (request, reply) => {
      const id = parsePositiveId(request.params.id);
      if (id === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Некоректний ідентифікатор сторінки.',
          },
        });
      }

      const account = repository.getAccountById(id);
      if (account === null) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            userMessageUk: 'Сторінку не знайдено.',
          },
        });
      }

      let limit: number | undefined;
      if (request.query.limit !== undefined) {
        const parsedLimit = parsePositiveId(request.query.limit);
        if (parsedLimit !== null) {
          limit = parsedLimit;
        }
      }

      return repository.listSnapshotsByAccount(id, limit);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/snapshots/:id/videos',
    async (request, reply) => {
      const id = parsePositiveId(request.params.id);
      if (id === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Некоректний ідентифікатор підрахунку.',
          },
        });
      }

      const snapshot = repository.getSnapshotById(id);
      if (snapshot === null) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            userMessageUk: 'Підрахунок не знайдено.',
          },
        });
      }

      return repository.getSnapshotVideos(id);
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/snapshots/:id',
    async (request, reply) => {
      const id = parsePositiveId(request.params.id);
      if (id === null) {
        return reply.code(400).send({
          error: {
            code: 'VALIDATION_ERROR',
            userMessageUk: 'Некоректний ідентифікатор підрахунку.',
          },
        });
      }

      const deleted = repository.deleteSnapshot(id);
      if (!deleted) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            userMessageUk: 'Підрахунок не знайдено.',
          },
        });
      }

      return reply.code(204).send();
    },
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
      const runtime = readGeminiRuntimeConfig(
        options.envFilePath !== undefined
          ? { envFilePath: options.envFilePath }
          : undefined,
      );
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

    const forceRefresh = request.body.forceRefresh === true;
    if (!forceRefresh) {
      const cached = repository.getAiAnalysis<ScopeAiSummaryResult>(cacheKey);
      if (cached !== null) {
        return reply.code(200).send({ analysis: cached, cached: true });
      }
    }

    const runtime = readGeminiRuntimeConfig(
      options.envFilePath !== undefined
        ? { envFilePath: options.envFilePath }
        : undefined,
    );
    if (runtime.apiKey.length === 0) {
      return reply.code(400).send({
        error: {
          code: 'GEMINI_KEY_MISSING',
          userMessageUk:
            'Спочатку вставте безкоштовний ключ Gemini API у Налаштуваннях, щоб запускати AI-розбір.',
        },
      });
    }

    const from =
      typeof request.body.from === 'string' && request.body.from.trim().length > 0
        ? request.body.from.trim()
        : undefined;
    const to =
      typeof request.body.to === 'string' && request.body.to.trim().length > 0
        ? request.body.to.trim()
        : undefined;
    const folderId =
      request.body.folderId === 'unassigned'
        ? 'unassigned'
        : parsePositiveId(request.body.folderId) ?? undefined;
    const accountId = parsePositiveId(request.body.accountId) ?? undefined;
    const platform = isValidPlatform(request.body.platform)
      ? request.body.platform
      : undefined;
    const scopeTitle =
      typeof request.body.scopeTitle === 'string' &&
      request.body.scopeTitle.trim().length > 0
        ? request.body.scopeTitle.trim()
        : 'Усі сторінки';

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
          userMessageUk:
            error instanceof Error
              ? error.message
              : 'Не вдалося виконати AI-підсумок через Gemini.',
        },
      });
    }
  });

  app.get<{ Querystring: { accountId?: string; videoKey?: string } }>(
    '/api/analyzer/ai/video',
    async (request) => {
      const runtime = readGeminiRuntimeConfig(
        options.envFilePath !== undefined
          ? { envFilePath: options.envFilePath }
          : undefined,
      );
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
    const forceRefresh = request.body.forceRefresh === true;
    if (!forceRefresh) {
      const cached = repository.getAiAnalysis<VideoAiReviewResult>(cacheKey);
      if (cached !== null) {
        return reply.code(200).send({ analysis: cached, cached: true });
      }
    }

    const runtime = readGeminiRuntimeConfig(
      options.envFilePath !== undefined
        ? { envFilePath: options.envFilePath }
        : undefined,
    );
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
          userMessageUk:
            error instanceof Error
              ? error.message
              : 'Не вдалося розібрати відео через Gemini.',
        },
      });
    }
  });

  app.get<{ Querystring: { cacheKey?: string } }>(
    '/api/analyzer/ai/viral',
    async (request) => {
      const runtime = readGeminiRuntimeConfig(
        options.envFilePath !== undefined
          ? { envFilePath: options.envFilePath }
          : undefined,
      );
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
    const forceRefresh = request.body.forceRefresh === true;
    if (!forceRefresh) {
      const cached = repository.getAiAnalysis<ViralPlaybookResult>(viralCacheKey);
      if (cached !== null) {
        return reply.code(200).send({ analysis: cached, cached: true });
      }
    }

    const runtime = readGeminiRuntimeConfig(
      options.envFilePath !== undefined
        ? { envFilePath: options.envFilePath }
        : undefined,
    );
    if (runtime.apiKey.length === 0) {
      return reply.code(400).send({
        error: {
          code: 'GEMINI_KEY_MISSING',
          userMessageUk:
            'Спочатку вставте безкоштовний ключ Gemini API у Налаштуваннях, щоб збирати формулу хітів.',
        },
      });
    }

    const from =
      typeof request.body.from === 'string' && request.body.from.trim().length > 0
        ? request.body.from.trim()
        : undefined;
    const to =
      typeof request.body.to === 'string' && request.body.to.trim().length > 0
        ? request.body.to.trim()
        : undefined;
    const folderId =
      request.body.folderId === 'unassigned'
        ? 'unassigned'
        : parsePositiveId(request.body.folderId) ?? undefined;
    const accountId = parsePositiveId(request.body.accountId) ?? undefined;
    const platform = isValidPlatform(request.body.platform)
      ? request.body.platform
      : undefined;
    const scopeTitle =
      typeof request.body.scopeTitle === 'string' &&
      request.body.scopeTitle.trim().length > 0
        ? request.body.scopeTitle.trim()
        : 'Усі сторінки';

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
          userMessageUk:
            error instanceof Error
              ? error.message
              : 'Не вдалося сформувати формулу хітів через Gemini.',
        },
      });
    }
  });

  const staticDir = options.staticDir ?? resolve(process.cwd(), 'web', 'dist');
  const hasBuiltFrontend = existsSync(join(staticDir, 'index.html'));

  if (hasBuiltFrontend) {
    await app.register(fastifyStatic, {
      root: staticDir,
      prefix: '/',
      wildcard: false,
      cacheControl: false,
      setHeaders: (res, filePath) => {
        if (filePath.includes('/assets/') || filePath.includes('\\assets\\')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    });
  }

  app.setNotFoundHandler(async (request, reply) => {
    if (request.url.startsWith('/api/')) {
      return reply.code(404).send({
        error: {
          code: 'NOT_FOUND',
          userMessageUk: 'Маршрут API не знайдено.',
        },
      });
    }

    if (hasBuiltFrontend && request.method === 'GET') {
      return reply.sendFile('index.html');
    }

    return reply.code(404).send({
      error: {
        code: 'FRONTEND_NOT_BUILT',
        userMessageUk:
          'Фронтенд ще не зібрано. Виконайте "npm run build" або запустіть dev-сервер "npm run dev:web".',
      },
    });
  });

  return app;
}
