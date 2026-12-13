import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { BackupPayload } from '../src/core/types.js';
import { AnalyticsRepository } from '../src/db/repository.js';
import { buildServer } from '../src/server/app.js';

describe('v2.5 / v2.6 Multi-Device Portability, Launchers & System Info', () => {
  it('validates runtime environment cleanly via scripts/launch.mjs --check-only', () => {
    const pkgJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
      version: string;
    };
    const stdout = execFileSync(
      process.execPath,
      [resolve('scripts/launch.mjs'), '--check-only'],
      { encoding: 'utf8' },
    );

    const status = JSON.parse(stdout.trim()) as {
      ok: boolean;
      nodeVersion: string;
      needsExperimentalSqlite: boolean;
      port: number;
      host: string;
      needsInstall: boolean;
      needsBuild: boolean;
      version: string;
    };

    expect(status.ok).toBe(true);
    expect(status.nodeVersion).toBe(process.versions.node);
    expect(status.port).toBe(3000);
    expect(status.host).toBe('127.0.0.1');
    expect(status.version).toBe(pkgJson.version);
  });

  it('creates an atomic WAL-safe portable snapshot excluding node_modules/.git and respects --include-env', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'sva-portable-test-'));
    const sourceDir = join(tempRoot, 'source');
    const outNoEnv = join(tempRoot, 'out-no-env');
    const outWithEnv = join(tempRoot, 'out-with-env');
    const dbPath = join(sourceDir, 'data', 'analytics.db');

    mkdirSync(join(sourceDir, 'src'), { recursive: true });
    mkdirSync(join(sourceDir, 'scripts'), { recursive: true });
    mkdirSync(join(sourceDir, 'node_modules', 'dummy'), { recursive: true });
    mkdirSync(join(sourceDir, '.git'), { recursive: true });

    writeFileSync(join(sourceDir, 'package.json'), '{"name":"test","version":"2.5.0"}\n');
    writeFileSync(join(sourceDir, 'start.cmd'), '@echo off\r\necho start\r\n');
    writeFileSync(join(sourceDir, 'start.command'), '#!/usr/bin/env bash\r\necho mac\r\n');
    writeFileSync(join(sourceDir, 'scripts', 'launch.mjs'), 'console.log("ok");\n');
    writeFileSync(join(sourceDir, 'node_modules', 'dummy', 'index.js'), 'module.exports={};');
    writeFileSync(join(sourceDir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    writeFileSync(join(sourceDir, '.env'), 'GEMINI_API_KEY=secret-test-key\n');

    const repo = new AnalyticsRepository(dbPath);
    try {
      const folder = repo.createFolder({ name: 'Україна', color: 'blue' });
      const acc = repo.createAccount({
        name: 'Мій TikTok',
        platform: 'tiktok',
        url: 'https://www.tiktok.com/@test',
        folderId: folder.id,
        projectName: 'Головний канал',
      });
      repo.createSnapshot({
        accountId: acc.id,
        source: 'auto',
        videos: [
          {
            externalId: 'vid-1',
            title: 'Хіт 1',
            url: 'https://www.tiktok.com/@test/video/1',
            views: 25000,
          },
          {
            externalId: 'vid-2',
            title: 'Ролик 2',
            url: 'https://www.tiktok.com/@test/video/2',
            views: 1500,
          },
        ],
      });
      repo.upsertVideoAnnotation({
        accountId: acc.id,
        videoKey: 'ext:vid-1',
        tags: ['інтрига'],
        note: 'Гарне питання на старті',
        isFavorite: true,
      });
      repo.saveAiAnalysis({
        cacheKey: 'video:1:ext:vid-1',
        kind: 'video',
        modelUsed: 'gemini-4-hydrogen',
        fallbackUsed: false,
        attemptedModels: ['gemini-4-hydrogen'],
        videoCount: 1,
        result: { coreTopic: 'Тест перенесення' },
        createdAt: '2026-12-13T18:00:00.000Z',
      });

      // Keep active repo connection open in WAL mode while exporting!
      const resNoEnv = execFileSync(
        process.execPath,
        [
          resolve('scripts/export-portable.mjs'),
          '--source-dir',
          sourceDir,
          '--output-dir',
          outNoEnv,
          '--no-zip',
        ],
        { encoding: 'utf8' },
      );
      const parsedNoEnv = JSON.parse(resNoEnv.trim()) as {
        ok: boolean;
        outputPath: string;
        hasDatabase: boolean;
        includedEnv: boolean;
      };

      expect(parsedNoEnv.ok).toBe(true);
      expect(parsedNoEnv.hasDatabase).toBe(true);
      expect(parsedNoEnv.includedEnv).toBe(false);

      const stageDir1 = parsedNoEnv.outputPath;
      expect(existsSync(join(stageDir1, 'start.cmd'))).toBe(true);
      expect(existsSync(join(stageDir1, 'ЯК_ЗАПУСТИТИ.txt'))).toBe(true);
      expect(readFileSync(join(stageDir1, 'start.command'), 'utf8')).not.toContain('\r\n');
      expect(existsSync(join(stageDir1, '.env'))).toBe(false);
      expect(existsSync(join(stageDir1, 'node_modules'))).toBe(false);
      expect(existsSync(join(stageDir1, '.git'))).toBe(false);
      expect(existsSync(join(stageDir1, 'data', 'analytics.db'))).toBe(true);
      expect(existsSync(join(stageDir1, 'data', 'analytics.db-wal'))).toBe(false);
      expect(existsSync(join(stageDir1, 'data', 'analytics.db-shm'))).toBe(false);
      expect(existsSync(join(stageDir1, 'data', 'backup-latest.json'))).toBe(true);

      // Verify atomic DB integrity on copied snapshot
      const exportedRepo = new AnalyticsRepository(
        join(stageDir1, 'data', 'analytics.db'),
      );
      try {
        expect(exportedRepo.listFolders()).toHaveLength(1);
        const accounts = exportedRepo.listAccounts();
        expect(accounts).toHaveLength(1);
        expect(accounts[0]?.projectName).toBe('Головний канал');
        const snaps = exportedRepo.listSnapshotsByAccount(acc.id);
        expect(snaps).toHaveLength(1);
        expect(snaps[0]?.totalViews).toBe(26500);
        expect(exportedRepo.listVideoAnnotations()).toHaveLength(1);
        expect(exportedRepo.listAiAnalyses()).toHaveLength(1);
      } finally {
        exportedRepo.close();
      }

      const backupJson = JSON.parse(
        readFileSync(join(stageDir1, 'data', 'backup-latest.json'), 'utf8'),
      ) as BackupPayload;
      expect(backupJson.format).toBe('social-views-analyzer-backup');
      expect(backupJson.accounts).toHaveLength(1);
      expect(backupJson.snapshots).toHaveLength(1);
      expect(backupJson.annotations).toHaveLength(1);
      expect(backupJson.aiAnalyses).toHaveLength(1);

      // Run 2: explicitly include .env
      const resWithEnv = execFileSync(
        process.execPath,
        [
          resolve('scripts/export-portable.mjs'),
          '--source-dir',
          sourceDir,
          '--output-dir',
          outWithEnv,
          '--include-env',
          '--no-zip',
        ],
        { encoding: 'utf8' },
      );
      const parsedWithEnv = JSON.parse(resWithEnv.trim()) as {
        ok: boolean;
        outputPath: string;
        includedEnv: boolean;
      };
      expect(parsedWithEnv.ok).toBe(true);
      expect(parsedWithEnv.includedEnv).toBe(true);
      expect(readFileSync(join(parsedWithEnv.outputPath, '.env'), 'utf8')).toBe(
        'GEMINI_API_KEY=secret-test-key\n',
      );
    } finally {
      repo.close();
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('serves GET /api/system/info and POST /api/backup/portable with a valid ZIP archive', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'sva-portable-api-'));
    const dbPath = join(tempDir, 'analytics.db');
    const repo = new AnalyticsRepository(dbPath);
    const folder = repo.createFolder({ name: 'США', color: 'blue' });
    const acc = repo.createAccount({
      name: 'API Test Account',
      platform: 'youtube',
      url: 'https://youtube.com/@test',
      folderId: folder.id,
    });
    repo.createSnapshot({
      accountId: acc.id,
      source: 'auto',
      videos: [{ title: 'Short 1', views: 1200 }],
    });

    const app = await buildServer({
      repository: repo,
      dbPath,
      checkYtDlpFn: async () => ({
        installed: true,
        version: '2026.01.01',
        binaryPath: 'yt-dlp',
      }),
    });

    try {
      const pkgJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
        version: string;
      };
      const infoRes = await app.inject({
        method: 'GET',
        url: '/api/system/info',
      });
      expect(infoRes.statusCode).toBe(200);
      expect(infoRes.json()).toMatchObject({
        version: pkgJson.version,
        foldersCount: 1,
        accountsCount: 1,
        snapshotsCount: 1,
        ytDlpInstalled: true,
      });
      expect((infoRes.json() as { dbSizeBytes: number }).dbSizeBytes).toBeGreaterThan(0);

      const zipRes = await app.inject({
        method: 'POST',
        url: '/api/backup/portable',
        payload: { includeEnv: false },
      });
      expect(zipRes.statusCode).toBe(200);
      expect(zipRes.headers['content-type']).toContain('application/zip');
      expect(zipRes.headers['content-disposition']).toContain(
        'SocialViewsAnalyzer-Portable-',
      );
      expect(zipRes.rawPayload.subarray(0, 2).toString('utf8')).toBe('PK');
    } finally {
      await app.close();
      repo.close();
      rmSync(tempDir, { recursive: true, force: true });
    }
  }, 20_000);
});
