import { execFile } from 'node:child_process';

import { parseViewCount } from '../core/parseViewCount.js';
import type { Platform, VideoEntry } from '../core/types.js';
import { PlatformAdapterError } from './types.js';
import { resolveYtDlpExecutable } from './ytDlpInstaller.js';

export interface CommandExecutionResult {
  stdout: string;
  stderr: string;
}

export type CommandExecutor = (
  file: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<CommandExecutionResult>;

export interface YtDlpRunnerOptions {
  ytDlpPath?: string;
  timeoutMs?: number;
  execCommand?: CommandExecutor;
}

export interface UnresolvedYtDlpEntry {
  externalId: string;
  title?: string;
  url?: string;
  publishedAt?: string;
}

export interface YtDlpExtractResult {
  videos: VideoEntry[];
  unresolvedEntries: UnresolvedYtDlpEntry[];
  warnings: string[];
}

interface ExecErrorShape {
  code?: string | number | null;
  killed?: boolean;
  signal?: string | null;
  stdout?: string;
  stderr?: string;
  message?: string;
}

const DEFAULT_TIMEOUT_MS = 90_000;
const MAX_BUFFER_BYTES = 20 * 1024 * 1024;

export const defaultCommandExecutor: CommandExecutor = (file, args, options) =>
  new Promise<CommandExecutionResult>((resolve, reject) => {
    execFile(
      file,
      [...args],
      {
        timeout: options.timeoutMs,
        maxBuffer: MAX_BUFFER_BYTES,
        windowsHide: true,
        encoding: 'utf8',
      },
      (error, stdout, stderr) => {
        if (error) {
          const enriched: ExecErrorShape = {
            code: error.code,
            killed: error.killed,
            signal: error.signal,
            stdout,
            stderr,
            message: error.message,
          };
          reject(Object.assign(error, enriched));
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapExecError(error: unknown, platform: Platform): PlatformAdapterError {
  if (error instanceof PlatformAdapterError) {
    return error;
  }

  const shape = isRecord(error) ? (error as ExecErrorShape) : {};
  const errCode = shape.code;
  const combinedText = `${shape.stderr ?? ''}\n${shape.message ?? ''}`.toLowerCase();

  if (errCode === 'ENOENT') {
    return new PlatformAdapterError({
      code: 'TOOL_MISSING',
      platform,
      message: 'yt-dlp binary was not found (ENOENT).',
      userMessageUk:
        'Щоб рахувати перегляди автоматично за посиланням, натисніть кнопку нижче — програма сама завантажить потрібний модуль за кілька секунд.',
      fallbackRecommended: true,
      cause: error,
    });
  }

  if (shape.killed === true || errCode === 'ETIMEDOUT') {
    return new PlatformAdapterError({
      code: 'NETWORK_ERROR',
      platform,
      message: 'yt-dlp execution timed out.',
      userMessageUk:
        'Соцмережа відповідає занадто довго. Перевірте інтернет і спробуйте натиснути «Перерахувати» ще раз.',
      fallbackRecommended: true,
      cause: error,
    });
  }

  if (
    combinedText.includes('429') ||
    combinedText.includes('too many requests') ||
    combinedText.includes('rate limit')
  ) {
    return new PlatformAdapterError({
      code: 'RATE_LIMITED',
      platform,
      message: `Rate limit encountered while running yt-dlp for ${platform}.`,
      userMessageUk:
        'Соцмережа тимчасово обмежила часті перевірки. Зачекайте кілька хвилин або порахуйте перегляди зі скопійованої сторінки.',
      fallbackRecommended: true,
      cause: error,
    });
  }

  if (
    combinedText.includes('login') ||
    combinedText.includes('sign in') ||
    combinedText.includes('cookies') ||
    combinedText.includes('captcha') ||
    combinedText.includes('verify you are human') ||
    combinedText.includes('authentication') ||
    combinedText.includes('private') ||
    combinedText.includes('403') ||
    combinedText.includes('401')
  ) {
    return new PlatformAdapterError({
      code: 'AUTH_REQUIRED',
      platform,
      message: `Authentication or anti-bot gate encountered on ${platform}.`,
      userMessageUk:
        'Ця соцмережа зараз просить увійти в акаунт і не віддає перегляди автоматично. Ви можете порахувати їх за 5 секунд зі скопійованої сторінки.',
      fallbackRecommended: true,
      cause: error,
    });
  }

  if (
    combinedText.includes('404') ||
    combinedText.includes('not found') ||
    combinedText.includes('does not exist') ||
    combinedText.includes('unable to resolve')
  ) {
    return new PlatformAdapterError({
      code: 'NOT_FOUND',
      platform,
      message: `Profile or playlist not found on ${platform}.`,
      userMessageUk:
        'Не вдалося знайти сторінку за цим посиланням. Перевірте, чи правильно скопійовано адресу профілю.',
      fallbackRecommended: false,
      cause: error,
    });
  }

  return new PlatformAdapterError({
    code: 'NETWORK_ERROR',
    platform,
    message: `yt-dlp failed for ${platform}: ${shape.message ?? 'Unknown error'}`,
    userMessageUk:
      'Не вдалося завантажити дані за посиланням. Перевірте інтернет або порахуйте перегляди зі скопійованої сторінки.',
    fallbackRecommended: true,
    cause: error,
  });
}

function extractViewsFromJsonRecord(record: Record<string, unknown>): number | null {
  const rawViewCount = record.view_count;
  if (
    typeof rawViewCount === 'number' &&
    Number.isFinite(rawViewCount) &&
    rawViewCount >= 0
  ) {
    return Math.round(rawViewCount);
  }
  if (typeof rawViewCount === 'string') {
    return parseViewCount(rawViewCount);
  }
  return null;
}

function extractPublishedAtFromJsonRecord(
  record: Record<string, unknown>,
): string | undefined {
  const ts =
    typeof record.timestamp === 'number' && Number.isFinite(record.timestamp)
      ? record.timestamp
      : typeof record.release_timestamp === 'number' &&
          Number.isFinite(record.release_timestamp)
        ? record.release_timestamp
        : undefined;

  if (ts !== undefined && ts > 0) {
    const date = new Date(ts * 1000);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }

  if (typeof record.upload_date === 'string') {
    const raw = record.upload_date.trim();
    if (/^\d{8}$/.test(raw)) {
      return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
    }
  }

  return undefined;
}

export class YtDlpRunner {
  private readonly configuredPath: string | undefined;
  private readonly timeoutMs: number;
  private readonly execCommand: CommandExecutor;

  public constructor(options: YtDlpRunnerOptions = {}) {
    this.configuredPath = options.ytDlpPath?.trim() || undefined;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.execCommand = options.execCommand ?? defaultCommandExecutor;
  }

  public async extractFlatPlaylist(
    url: string,
    platform: Platform,
  ): Promise<YtDlpExtractResult> {
    const args = ['--flat-playlist', '--dump-json', '--no-warnings', url];
    const executable = resolveYtDlpExecutable(this.configuredPath);

    let result: CommandExecutionResult;
    try {
      result = await this.execCommand(executable, args, {
        timeoutMs: this.timeoutMs,
      });
    } catch (error) {
      throw mapExecError(error, platform);
    }

    const lines = result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length === 0) {
      return { videos: [], unresolvedEntries: [], warnings: [] };
    }

    const videos: VideoEntry[] = [];
    const unresolvedEntries: UnresolvedYtDlpEntry[] = [];
    const warnings: string[] = [];
    const seenExternalIds = new Set<string>();
    let validJsonObjects = 0;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line === undefined) {
        continue;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        warnings.push(`Рядок #${String(i + 1)} відповіді yt-dlp не є валідним JSON.`);
        continue;
      }

      if (!isRecord(parsed)) {
        warnings.push(`Рядок #${String(i + 1)} відповіді yt-dlp має неочікуваний формат.`);
        continue;
      }

      validJsonObjects += 1;

      const id = typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : undefined;
      if (id !== undefined) {
        if (seenExternalIds.has(id)) {
          continue;
        }
        seenExternalIds.add(id);
      }

      const views = extractViewsFromJsonRecord(parsed);
      const publishedAt = extractPublishedAtFromJsonRecord(parsed);
      const title =
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim()
          : undefined;
      const webpageUrl =
        typeof parsed.webpage_url === 'string' && /^https?:\/\//i.test(parsed.webpage_url)
          ? parsed.webpage_url.trim()
          : typeof parsed.url === 'string' && /^https?:\/\//i.test(parsed.url)
            ? parsed.url.trim()
            : undefined;

      if (views === null) {
        if (id !== undefined) {
          unresolvedEntries.push({
            externalId: id,
            ...(title !== undefined ? { title } : {}),
            ...(webpageUrl !== undefined ? { url: webpageUrl } : {}),
            ...(publishedAt !== undefined ? { publishedAt } : {}),
          });
        }
        const label = title ?? id ?? `#${String(i + 1)}`;
        warnings.push(`Відео "${label}" пропущено, оскільки поле view_count відсутнє.`);
        continue;
      }

      videos.push({
        views,
        ...(id !== undefined ? { externalId: id } : {}),
        ...(title !== undefined ? { title } : {}),
        ...(webpageUrl !== undefined ? { url: webpageUrl } : {}),
        ...(publishedAt !== undefined ? { publishedAt } : {}),
      });
    }

    if (validJsonObjects === 0) {
      throw new PlatformAdapterError({
        code: 'PARSE_ERROR',
        platform,
        message: 'yt-dlp returned output with zero valid JSON records.',
        userMessageUk:
          'Соцмережа повернула дані в незвичному форматі. Спробуйте ще раз або порахуйте перегляди зі скопійованої сторінки.',
        fallbackRecommended: true,
      });
    }

    return { videos, unresolvedEntries, warnings };
  }
}
