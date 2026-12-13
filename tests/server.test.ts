import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { createDefaultAdapterRegistry } from '../src/adapters/adapterRegistry.js';
import { AnalyticsRepository } from '../src/db/repository.js';
import { buildServer } from '../src/server/app.js';

describe('Fastify REST API Server (src/server/app.ts)', () => {
  const appsToClose: FastifyInstance[] = [];
  const reposToClose: AnalyticsRepository[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
    while (reposToClose.length > 0) {
      reposToClose.pop()?.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  async function createTestApp(options?: {
    staticDir?: string;
    envFilePath?: string;
  }) {
    const repository = new AnalyticsRepository(':memory:');
    reposToClose.push(repository);

    const registry = createDefaultAdapterRegistry({
      metaAccessToken: '',
      instagramBusinessAccountId: '',
      execCommand: async (_file, args) => {
        const targetUrl = args[3] ?? '';
        if (targetUrl.includes('youtube.com')) {
          return {
            stdout: [
              JSON.stringify({
                id: 'yt_1',
                title: 'Short One',
                webpage_url: 'https://www.youtube.com/shorts/yt_1',
                view_count: 15_000,
              }),
              JSON.stringify({
                id: 'yt_2',
                title: 'Short Two',
                webpage_url: 'https://www.youtube.com/shorts/yt_2',
                view_count: 25_000,
              }),
            ].join('\n'),
            stderr: '',
          };
        }
        return { stdout: '', stderr: '' };
      },
    });

    const app = await buildServer({
      repository,
      registry,
      checkYtDlpFn: async () => ({
        installed: false,
        version: null,
        binaryPath: 'yt-dlp',
      }),
      installYtDlpFn: async () => ({
        installed: true,
        version: '2026.12.01',
        binaryPath: 'C:\\app\\bin\\yt-dlp.exe',
      }),
      ...(options?.staticDir !== undefined ? { staticDir: options.staticDir } : {}),
      ...(options?.envFilePath !== undefined
        ? { envFilePath: options.envFilePath }
        : {}),
    });
    appsToClose.push(app);
    return app;
  }

  it('exposes GET /api/tools/yt-dlp and POST /api/tools/yt-dlp/install', async () => {
    const app = await createTestApp();

    const statusRes = await app.inject({ method: 'GET', url: '/api/tools/yt-dlp' });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json()).toEqual({ installed: false, version: null });

    const installRes = await app.inject({
      method: 'POST',
      url: '/api/tools/yt-dlp/install',
    });
    expect(installRes.statusCode).toBe(200);
    expect(installRes.json()).toEqual({ installed: true, version: '2026.12.01' });
  });

  it('responds to GET /api/health and empty GET /api/dashboard', async () => {
    const app = await createTestApp();

    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json()).toMatchObject({ status: 'ok' });

    const dashRes = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(dashRes.statusCode).toBe(200);
    expect(dashRes.json()).toEqual({
      accounts: [],
      folders: [],
      totalAccounts: 0,
      globalTotalViews: 0,
      globalVideoCount: 0,
      globalAverageViews: 0,
    });
  });

  it('supports folders (GEO) REST endpoints and assigning accounts to folders', async () => {
    const app = await createTestApp();

    const folderRes = await app.inject({
      method: 'POST',
      url: '/api/folders',
      payload: { name: 'Україна', color: 'blue' },
    });
    expect(folderRes.statusCode).toBe(201);
    const folder = folderRes.json() as { id: number; name: string; color: string };
    expect(folder.name).toBe('Україна');

    const accRes = await app.inject({
      method: 'POST',
      url: '/api/accounts',
      payload: {
        name: 'YT UA',
        url: 'https://www.youtube.com/@yt_ua',
        folderId: folder.id,
      },
    });
    expect(accRes.statusCode).toBe(201);
    expect((accRes.json() as { folderId: number }).folderId).toBe(folder.id);

    const patchFolder = await app.inject({
      method: 'PATCH',
      url: `/api/folders/${String(folder.id)}`,
      payload: { name: 'Україна (Shorts)', color: 'teal' },
    });
    expect(patchFolder.statusCode).toBe(200);

    const delFolder = await app.inject({
      method: 'DELETE',
      url: `/api/folders/${String(folder.id)}`,
    });
    expect(delFolder.statusCode).toBe(204);
  });

  it('supports full account CRUD (POST, GET, PATCH, DELETE) and validates bad inputs', async () => {
    const app = await createTestApp();

    const badRes = await app.inject({
      method: 'POST',
      url: '/api/accounts',
      payload: { name: '', url: 'https://unknown.example' },
    });
    expect(badRes.statusCode).toBe(400);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/accounts',
      payload: {
        name: 'Мій YouTube Shorts',
        url: 'https://www.youtube.com/@ua_shorts',
        projectName: '  Спільний подкаст  ',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as {
      id: number;
      platform: string;
      name: string;
      projectName: string | null;
    };
    expect(created.platform).toBe('youtube');
    expect(created.projectName).toBe('Спільний подкаст');

    const listRes = await app.inject({ method: 'GET', url: '/api/accounts' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()).toHaveLength(1);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/accounts/${String(created.id)}`,
      payload: { name: 'Оновлений YouTube', projectName: '' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(
      patchRes.json() as { name: string; projectName: string | null },
    ).toMatchObject({
      name: 'Оновлений YouTube',
      projectName: null,
    });

    const missingPatch = await app.inject({
      method: 'PATCH',
      url: '/api/accounts/999',
      payload: { name: 'Ghost' },
    });
    expect(missingPatch.statusCode).toBe(404);

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/accounts/${String(created.id)}`,
    });
    expect(deleteRes.statusCode).toBe(204);

    const deleteAgainRes = await app.inject({
      method: 'DELETE',
      url: `/api/accounts/${String(created.id)}`,
    });
    expect(deleteAgainRes.statusCode).toBe(404);
  });

  it('executes auto scan, fallback scan, returns 422 with fallbackRecommended on missing Meta config, and lists history', async () => {
    const app = await createTestApp();

    const ytCreate = await app.inject({
      method: 'POST',
      url: '/api/accounts',
      payload: { name: 'YT Channel', url: 'https://www.youtube.com/@yt_test' },
    });
    const ytId = (ytCreate.json() as { id: number }).id;

    const autoRes = await app.inject({
      method: 'POST',
      url: `/api/accounts/${String(ytId)}/scan/auto`,
    });
    expect(autoRes.statusCode).toBe(200);
    const autoBody = autoRes.json() as {
      provider: string;
      snapshot: { id: number; totalViews: number; videoCount: number };
    };
    expect(autoBody.provider).toBe('yt-dlp');
    expect(autoBody.snapshot.totalViews).toBe(40_000);

    const videosRes = await app.inject({
      method: 'GET',
      url: `/api/snapshots/${String(autoBody.snapshot.id)}/videos`,
    });
    expect(videosRes.statusCode).toBe(200);
    expect(videosRes.json()).toHaveLength(2);

    // Instagram without META_ACCESS_TOKEN -> 422 with fallbackRecommended: true
    const igCreate = await app.inject({
      method: 'POST',
      url: '/api/accounts',
      payload: {
        name: 'Instagram UA',
        url: 'https://www.instagram.com/ua_creator/reels/',
      },
    });
    const igId = (igCreate.json() as { id: number }).id;

    const igAutoRes = await app.inject({
      method: 'POST',
      url: `/api/accounts/${String(igId)}/scan/auto`,
    });
    expect(igAutoRes.statusCode).toBe(422);
    expect(igAutoRes.json()).toMatchObject({
      error: {
        code: 'CONFIG_MISSING',
        platform: 'instagram',
        fallbackRecommended: true,
      },
    });

    // Fallback scan succeeds immediately
    const igFallbackRes = await app.inject({
      method: 'POST',
      url: `/api/accounts/${String(igId)}/scan/fallback`,
      payload: {
        rawText: '12,5 тис.\n7 500\n10 тис.',
        excludePinned: false,
      },
    });
    expect(igFallbackRes.statusCode).toBe(200);
    expect(
      (igFallbackRes.json() as { snapshot: { totalViews: number } }).snapshot.totalViews,
    ).toBe(30_000);

    const historyRes = await app.inject({
      method: 'GET',
      url: `/api/accounts/${String(igId)}/snapshots`,
    });
    expect(historyRes.statusCode).toBe(200);
    expect(historyRes.json()).toHaveLength(1);

    const dashRes = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(dashRes.json()).toMatchObject({
      totalAccounts: 2,
      globalTotalViews: 70_000,
      globalVideoCount: 5,
    });
  });

  it('serves static frontend index.html and returns 404 JSON for unknown /api/* routes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sva-static-test-'));
    tempDirs.push(dir);
    writeFileSync(
      join(dir, 'index.html'),
      '<!doctype html><html lang="uk"><body>SVA UI</body></html>',
      'utf8',
    );

    const app = await createTestApp({ staticDir: dir });

    const rootRes = await app.inject({ method: 'GET', url: '/' });
    expect(rootRes.statusCode).toBe(200);
    expect(rootRes.body).toContain('SVA UI');

    const spaFallbackRes = await app.inject({ method: 'GET', url: '/some/client/route' });
    expect(spaFallbackRes.statusCode).toBe(200);
    expect(spaFallbackRes.body).toContain('SVA UI');

    const unknownApiRes = await app.inject({ method: 'GET', url: '/api/does-not-exist' });
    expect(unknownApiRes.statusCode).toBe(404);
    expect(unknownApiRes.json()).toMatchObject({
      error: { code: 'NOT_FOUND' },
    });
  });

  it('supports POST /api/accounts/:id/scan/imported, SVA_IMPORT_V1 fallback paste, and safe Meta settings persistence', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sva-env-test-'));
    tempDirs.push(dir);
    const envPath = join(dir, '.env');
    writeFileSync(envPath, '# Local config\nPORT=3000\n', 'utf8');

    const app = await createTestApp({ envFilePath: envPath });

    const igRes = await app.inject({
      method: 'POST',
      url: '/api/accounts',
      payload: {
        name: 'Instagram Reels UA',
        url: 'https://www.instagram.com/budni_ua/reels/',
      },
    });
    const igId = (igRes.json() as { id: number }).id;

    const importedRes = await app.inject({
      method: 'POST',
      url: `/api/accounts/${String(igId)}/scan/imported`,
      payload: {
        videos: [
          {
            title: 'Reel 1',
            url: 'https://www.instagram.com/reel/abc1/',
            views: 12_500,
          },
          {
            title: 'Reel 2',
            url: 'https://www.instagram.com/reel/abc2/',
            views: 7_500,
          },
        ],
      },
    });
    expect(importedRes.statusCode).toBe(200);
    expect(
      (importedRes.json() as { snapshot: { totalViews: number; videoCount: number } })
        .snapshot,
    ).toMatchObject({
      totalViews: 20_000,
      videoCount: 2,
    });

    // Structured clipboard fallback paste (SVA_IMPORT_V1:)
    const clipPayload = `SVA_IMPORT_V1:${JSON.stringify({
      v: 1,
      platform: 'instagram',
      profileUrl: 'https://www.instagram.com/budni_ua/reels/',
      videos: [{ title: 'Reel 3', views: 35_000 }],
    })}`;
    const fbPasteRes = await app.inject({
      method: 'POST',
      url: `/api/accounts/${String(igId)}/scan/fallback`,
      payload: { rawText: clipPayload, excludePinned: false },
    });
    expect(fbPasteRes.statusCode).toBe(200);
    expect(
      (fbPasteRes.json() as { snapshot: { totalViews: number } }).snapshot
        .totalViews,
    ).toBe(35_000);

    // Settings: never leaks raw secret tokens/keys, and supports DELETE /api/snapshots/:id
    const metaInit = await app.inject({ method: 'GET', url: '/api/settings/meta' });
    expect(metaInit.statusCode).toBe(200);
    expect(metaInit.json()).toEqual({
      hasYoutubeApiKey: false,
      hasToken: false,
      instagramBusinessAccountId: '',
      facebookPageId: '',
      hasGeminiApiKey: false,
      geminiModel: 'gemini-4-hydrogen',
    });

    const metaSave = await app.inject({
      method: 'POST',
      url: '/api/settings/meta',
      payload: {
        youtubeApiKey: 'AIzaSy_secret_yt_key',
        metaAccessToken: 'EAAB_secret_token_123',
        instagramBusinessAccountId: '17841400001',
        facebookPageId: '9988776655',
      },
    });
    expect(metaSave.statusCode).toBe(200);
    const savedJson = metaSave.json() as Record<string, unknown>;
    expect(savedJson).toEqual({
      hasYoutubeApiKey: true,
      hasToken: true,
      instagramBusinessAccountId: '17841400001',
      facebookPageId: '9988776655',
      hasGeminiApiKey: false,
      geminiModel: 'gemini-4-hydrogen',
    });
    expect(JSON.stringify(savedJson)).not.toContain('EAAB_secret_token_123');
    expect(JSON.stringify(savedJson)).not.toContain('AIzaSy_secret_yt_key');

    const firstSnapId = (
      fbPasteRes.json() as { snapshot: { id: number } }
    ).snapshot.id;
    const delSnapRes = await app.inject({
      method: 'DELETE',
      url: `/api/snapshots/${String(firstSnapId)}`,
    });
    expect(delSnapRes.statusCode).toBe(204);

    const delMissingSnap = await app.inject({
      method: 'DELETE',
      url: `/api/snapshots/${String(firstSnapId)}`,
    });
    expect(delMissingSnap.statusCode).toBe(404);
  });
});
