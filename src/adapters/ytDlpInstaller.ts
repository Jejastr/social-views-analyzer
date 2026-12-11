import { chmodSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import type { FetchLike } from './types.js';
import { defaultCommandExecutor, type CommandExecutor } from './ytDlpRunner.js';

export interface YtDlpStatus {
  installed: boolean;
  version: string | null;
  binaryPath: string;
}

export interface InstallYtDlpOptions {
  fetchFn?: FetchLike;
  execCommand?: CommandExecutor;
  baseDir?: string;
  platform?: NodeJS.Platform;
}

export function getLocalYtDlpBinaryPath(
  baseDir: string = process.cwd(),
  platform: NodeJS.Platform = process.platform,
): string {
  const binaryName = platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  return resolve(baseDir, 'bin', binaryName);
}

export function resolveYtDlpExecutable(
  configuredPath?: string,
  baseDir: string = process.cwd(),
  platform: NodeJS.Platform = process.platform,
): string {
  const trimmed = configuredPath?.trim();
  if (trimmed && trimmed !== 'yt-dlp') {
    return trimmed;
  }

  const localBinary = getLocalYtDlpBinaryPath(baseDir, platform);
  if (existsSync(localBinary)) {
    return localBinary;
  }

  return 'yt-dlp';
}

export function getYtDlpDownloadUrl(
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform === 'win32') {
    return 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
  }
  if (platform === 'darwin') {
    return 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos';
  }
  return 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';
}

export async function checkYtDlpStatus(options?: {
  configuredPath?: string;
  execCommand?: CommandExecutor;
  baseDir?: string;
  platform?: NodeJS.Platform;
}): Promise<YtDlpStatus> {
  const execCommand = options?.execCommand ?? defaultCommandExecutor;
  const binaryPath = resolveYtDlpExecutable(
    options?.configuredPath,
    options?.baseDir,
    options?.platform,
  );

  try {
    const result = await execCommand(binaryPath, ['--version'], {
      timeoutMs: 10_000,
    });
    const version = result.stdout.trim().split(/\r?\n/)[0]?.trim() || null;
    return {
      installed: true,
      version,
      binaryPath,
    };
  } catch {
    return {
      installed: false,
      version: null,
      binaryPath,
    };
  }
}

export async function installYtDlpBinary(
  options: InstallYtDlpOptions = {},
): Promise<YtDlpStatus> {
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  const execCommand = options.execCommand ?? defaultCommandExecutor;
  const platform = options.platform ?? process.platform;
  const destPath = getLocalYtDlpBinaryPath(options.baseDir, platform);
  const tempPath = `${destPath}.download`;
  const downloadUrl = getYtDlpDownloadUrl(platform);

  const response = await fetchFn(downloadUrl, {
    headers: {
      'User-Agent': 'social-views-analyzer/1.0',
    },
  });

  if (!response.ok) {
    throw new Error(
      'Не вдалося завантажити модуль підрахунку. Перевірте підключення до інтернету та спробуйте ще раз.',
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  const bytes = Buffer.from(arrayBuffer);
  if (bytes.byteLength < 1_024) {
    throw new Error('Завантажений файл пошкоджений. Спробуйте завантажити ще раз.');
  }

  mkdirSync(dirname(destPath), { recursive: true });
  writeFileSync(tempPath, bytes);
  if (platform !== 'win32') {
    chmodSync(tempPath, 0o755);
  }
  renameSync(tempPath, destPath);

  const status = await checkYtDlpStatus({
    configuredPath: destPath,
    execCommand,
    baseDir: options.baseDir,
    platform,
  });

  if (!status.installed) {
    throw new Error('Не вдалося запустити модуль підрахунку на цьому комп’ютері.');
  }

  return status;
}
