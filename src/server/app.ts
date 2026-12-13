import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';

import {
  createDefaultAdapterRegistry,
  type AdapterRegistry,
} from '../adapters/adapterRegistry.js';
import { AccountScannerService } from '../adapters/scannerService.js';
import type { YtDlpStatus } from '../adapters/ytDlpInstaller.js';
import { AnalyticsRepository } from '../db/repository.js';
import { registerAccountRoutes } from './routes/accountRoutes.js';
import {
  registerAnalyzerRoutes,
  type GeminiAnalyzerService,
} from './routes/analyzerRoutes.js';
import { registerSystemRoutes } from './routes/systemRoutes.js';

export type { GeminiAnalyzerService } from './routes/analyzerRoutes.js';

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

export async function buildServer(
  options: BuildServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
  });

  const ownsRepository = options.repository === undefined;
  const resolvedDbPath =
    options.dbPath !== undefined
      ? options.dbPath
      : ownsRepository
        ? './data/analytics.db'
        : undefined;
  const repository =
    options.repository ??
    new AnalyticsRepository(resolvedDbPath ?? './data/analytics.db');
  const registry = options.registry ?? createDefaultAdapterRegistry();
  const scanner =
    options.scannerService ?? new AccountScannerService(repository, registry);

  if (ownsRepository) {
    app.addHook('onClose', async () => {
      repository.close();
    });
  }

  registerSystemRoutes(app, {
    repository,
    ...(resolvedDbPath !== undefined ? { dbPath: resolvedDbPath } : {}),
    ...(options.checkYtDlpFn !== undefined
      ? { checkYtDlpFn: options.checkYtDlpFn }
      : {}),
    ...(options.installYtDlpFn !== undefined
      ? { installYtDlpFn: options.installYtDlpFn }
      : {}),
    ...(options.envFilePath !== undefined
      ? { envFilePath: options.envFilePath }
      : {}),
  });

  registerAccountRoutes(app, { repository, scanner });

  registerAnalyzerRoutes(app, {
    repository,
    ...(options.geminiAnalyzer !== undefined
      ? { geminiAnalyzer: options.geminiAnalyzer }
      : {}),
    ...(options.envFilePath !== undefined
      ? { envFilePath: options.envFilePath }
      : {}),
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
