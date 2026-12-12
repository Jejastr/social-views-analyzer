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
  FOLDER_COLORS,
  PLATFORMS,
  type CreateAccountInput,
  type FolderColor,
  type Platform,
  type UpdateAccountInput,
  type UpdateFolderInput,
  type VideoEntry,
} from '../core/types.js';
import { AnalyticsRepository } from '../db/repository.js';
import { readMetaSettings, writeMetaSettings } from './envSettings.js';

export interface BuildServerOptions {
  repository?: AnalyticsRepository;
  registry?: AdapterRegistry;
  scannerService?: AccountScannerService;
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

  app.get('/api/tools/yt-dlp', async () => {
    const status = await checkYtDlp();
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

    if (
      (rawYtKey !== undefined && typeof rawYtKey !== 'string') ||
      (rawToken !== undefined && typeof rawToken !== 'string') ||
      (rawIgId !== undefined && typeof rawIgId !== 'string') ||
      (rawFbId !== undefined && typeof rawFbId !== 'string')
    ) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          userMessageUk: 'Перевірте текстові поля налаштувань.',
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
    try {
      const status = await installYtDlp();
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

  app.get('/api/dashboard', async () => repository.getDashboardSummary());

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

  const staticDir = options.staticDir ?? resolve(process.cwd(), 'web', 'dist');
  const hasBuiltFrontend = existsSync(join(staticDir, 'index.html'));

  if (hasBuiltFrontend) {
    await app.register(fastifyStatic, {
      root: staticDir,
      prefix: '/',
      wildcard: false,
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
