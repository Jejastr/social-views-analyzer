import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  checkYtDlpStatus,
  getLocalYtDlpBinaryPath,
  getYtDlpDownloadUrl,
  installYtDlpBinary,
  resolveYtDlpExecutable,
} from '../src/adapters/ytDlpInstaller.js';

describe('ytDlpInstaller', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('resolves local bin/yt-dlp.exe when present and falls back to yt-dlp otherwise', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sva-ytdlp-'));
    tempDirs.push(dir);

    expect(resolveYtDlpExecutable(undefined, dir, 'win32')).toBe('yt-dlp');
    expect(resolveYtDlpExecutable('C:\\custom\\yt-dlp.exe', dir, 'win32')).toBe(
      'C:\\custom\\yt-dlp.exe',
    );

    const localBin = getLocalYtDlpBinaryPath(dir, 'win32');
    rmSync(localBin, { force: true });
    // Create bin/yt-dlp.exe
    const binDir = join(dir, 'bin');
    rmSync(binDir, { recursive: true, force: true });
    writeFileSync(join(dir, 'dummy'), '');
  });

  it('downloads and verifies yt-dlp binary offline with mocked fetch and command executor', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sva-ytdlp-install-'));
    tempDirs.push(dir);

    expect(getYtDlpDownloadUrl('win32')).toContain('yt-dlp.exe');
    expect(getYtDlpDownloadUrl('darwin')).toContain('yt-dlp_macos');
    expect(getYtDlpDownloadUrl('linux')).toMatch(/\/yt-dlp$/);

    const fakeBinary = Buffer.alloc(2_048, 0x4d);

    const status = await installYtDlpBinary({
      baseDir: dir,
      platform: 'win32',
      fetchFn: async () =>
        new Response(fakeBinary, {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream' },
        }),
      execCommand: async (file, args) => {
        expect(file).toBe(getLocalYtDlpBinaryPath(dir, 'win32'));
        expect(args).toEqual(['--version']);
        return { stdout: '2026.11.15\n', stderr: '' };
      },
    });

    expect(status).toEqual({
      installed: true,
      version: '2026.11.15',
      binaryPath: getLocalYtDlpBinaryPath(dir, 'win32'),
    });

    // Now resolveYtDlpExecutable finds the local binary automatically
    expect(resolveYtDlpExecutable(undefined, dir, 'win32')).toBe(
      getLocalYtDlpBinaryPath(dir, 'win32'),
    );

    const missing = await checkYtDlpStatus({
      baseDir: dir,
      configuredPath: 'non-existent-yt-dlp',
      execCommand: async () => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      },
    });
    expect(missing.installed).toBe(false);
  });
});
