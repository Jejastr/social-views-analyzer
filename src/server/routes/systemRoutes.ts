import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';

const execFileAsync = promisify(execFile);

let cachedAppVersion: string | null = null;
function readAppVersion(): string {
  if (cachedAppVersion !== null) {
    return cachedAppVersion;
  }
  try {
    const raw = readFileSync(resolve(process.cwd(), 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    cachedAppVersion = typeof parsed.version === 'string' ? parsed.version : '0.0.0';
  } catch {
    cachedAppVersion = '0.0.0';
  }
  return cachedAppVersion;
}

import {
  checkYtDlpStatus,
  installYtDlpBinary,
  type YtDlpStatus,
} from '../../adapters/ytDlpInstaller.js';
import {
  SNAPSHOT_SOURCES,
  type BackupPayload,
  type BackupSnapshotEntry,
  type Folder,
  type SnapshotSource,
  type StoredAiAnalysis,
  type StoredVideoRecord,
  type VideoAnnotationRecord,
} from '../../core/types.js';
import type { AnalyticsRepository } from '../../db/repository.js';
import {
  isValidGeminiModel,
  readMetaSettings,
  writeMetaSettings,
} from '../envSettings.js';
import {
  isRecord,
  isValidFolderColor,
  isValidPlatform,
} from './routeUtils.js';

export interface RegisterSystemRoutesDeps {
  repository: AnalyticsRepository;
  checkYtDlpFn?: () => Promise<YtDlpStatus>;
  installYtDlpFn?: () => Promise<YtDlpStatus>;
  envFilePath?: string;
  dbPath?: string;
}

function isValidSnapshotSource(value: unknown): value is SnapshotSource {
  return (
    typeof value === 'string' &&
    (SNAPSHOT_SOURCES as readonly string[]).includes(value)
  );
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
        position:
          typeof v.position === 'number' && Number.isInteger(v.position)
            ? v.position
            : idx,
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
    exportedAt:
      typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    folders,
    accounts,
    snapshots,
    ...(raw.annotations !== undefined ? { annotations } : {}),
    ...(raw.aiAnalyses !== undefined ? { aiAnalyses } : {}),
  };
}

/**
 * Registers healthcheck, yt-dlp tool status/install, settings (.env), and backup/restore routes.
 */
export function registerSystemRoutes(
  app: FastifyInstance,
  deps: RegisterSystemRoutesDeps,
): void {
  const { repository, envFilePath, dbPath } = deps;

  app.get('/api/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
  }));

  const checkYtDlp =
    deps.checkYtDlpFn ??
    (() => checkYtDlpStatus({ configuredPath: process.env.YTDLP_PATH }));
  const installYtDlp = deps.installYtDlpFn ?? (() => installYtDlpBinary());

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

  app.get('/api/settings/meta', async () =>
    readMetaSettings(envFilePath !== undefined ? { envFilePath } : undefined),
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
        envFilePath !== undefined ? { envFilePath } : undefined,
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

  app.get('/api/system/info', async () => {
    const counts = repository.getSystemCounts();

    let dbSizeBytes = 0;
    if (dbPath && dbPath !== ':memory:') {
      for (const candidatePath of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
        if (!existsSync(candidatePath)) {
          continue;
        }
        try {
          dbSizeBytes += statSync(candidatePath).size;
        } catch {
          // Ignore unreadable sidecar stats
        }
      }
    }

    const ytStatus = await getCachedYtDlpStatus();
    return {
      version: readAppVersion(),
      foldersCount: counts.foldersCount,
      accountsCount: counts.accountsCount,
      snapshotsCount: counts.snapshotsCount,
      dbSizeBytes,
      ytDlpInstalled: ytStatus.installed,
    };
  });

  app.post('/api/backup/portable', async (request, reply) => {
    const includeEnv = isRecord(request.body) && request.body.includeEnv === true;
    const scriptPath = resolve(process.cwd(), 'scripts', 'export-portable.mjs');
    if (!existsSync(scriptPath)) {
      return reply.code(500).send({
        error: {
          code: 'EXPORT_SCRIPT_MISSING',
          userMessageUk: 'Скрипт створення переносного архіву не знайдено.',
        },
      });
    }

    const tempOutDir = mkdtempSync(join(tmpdir(), 'sva-zip-'));
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const args = [scriptPath, '--output-dir', tempOutDir];
      if (dbPath && dbPath !== ':memory:' && existsSync(dbPath)) {
        args.push('--db-path', resolve(dbPath));
      }
      if (includeEnv) {
        args.push('--include-env');
      }

      await execFileAsync(process.execPath, args, {
        cwd: process.cwd(),
        timeout: 60_000,
      });

      const filename = `SocialViewsAnalyzer-Portable-${todayIso}.zip`;
      const zipPath = join(tempOutDir, filename);
      if (!existsSync(zipPath)) {
        throw new Error('Архів не було створено.');
      }

      const zipBuffer = readFileSync(zipPath);
      return reply
        .header('Content-Type', 'application/zip')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(zipBuffer);
    } catch {
      return reply.code(500).send({
        error: {
          code: 'PORTABLE_EXPORT_FAILED',
          userMessageUk:
            'Не вдалося зібрати переносний ZIP-архів. Спробуйте ще раз або запустіть export-for-transfer.cmd.',
        },
      });
    } finally {
      rmSync(tempOutDir, { recursive: true, force: true });
    }
  });
}
