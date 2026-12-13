import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { GEMINI_MODELS, type GeminiModelId } from '../core/types.js';

export interface MetaSettingsPublicView {
  hasYoutubeApiKey: boolean;
  hasToken: boolean;
  instagramBusinessAccountId: string;
  facebookPageId: string;
  hasGeminiApiKey: boolean;
  geminiModel: GeminiModelId;
}

export interface UpdateMetaSettingsInput {
  youtubeApiKey?: string;
  clearYoutubeApiKey?: boolean;
  metaAccessToken?: string;
  clearToken?: boolean;
  instagramBusinessAccountId?: string;
  facebookPageId?: string;
  geminiApiKey?: string;
  clearGeminiApiKey?: boolean;
  geminiModel?: GeminiModelId;
}

export interface GeminiRuntimeConfig {
  apiKey: string;
  model: GeminiModelId;
}

export const DEFAULT_GEMINI_MODEL: GeminiModelId = 'gemini-4-hydrogen';

export function isValidGeminiModel(value: unknown): value is GeminiModelId {
  return (
    typeof value === 'string' &&
    (GEMINI_MODELS as readonly string[]).includes(value)
  );
}

function sanitizeEnvValue(raw: string): string {
  return raw.replace(/[\r\n]+/g, '').trim();
}

function parseEnvFileMap(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    map.set(key, val);
  }
  return map;
}

export function readMetaSettings(options?: {
  envFilePath?: string;
  useProcessEnvFallback?: boolean;
}): MetaSettingsPublicView {
  const envPath = options?.envFilePath ?? '.env';
  const useFallback = options?.useProcessEnvFallback ?? options?.envFilePath === undefined;

  const fileMap = existsSync(envPath)
    ? parseEnvFileMap(readFileSync(envPath, 'utf8'))
    : new Map<string, string>();

  const ytKey =
    fileMap.get('YOUTUBE_API_KEY') ??
    (useFallback ? (process.env.YOUTUBE_API_KEY ?? '') : '');
  const token =
    fileMap.get('META_ACCESS_TOKEN') ??
    (useFallback ? (process.env.META_ACCESS_TOKEN ?? '') : '');
  const igId =
    fileMap.get('INSTAGRAM_BUSINESS_ACCOUNT_ID') ??
    (useFallback ? (process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID ?? '') : '');
  const fbId =
    fileMap.get('FACEBOOK_PAGE_ID') ??
    (useFallback ? (process.env.FACEBOOK_PAGE_ID ?? '') : '');
  const geminiKey =
    fileMap.get('GEMINI_API_KEY') ??
    (useFallback ? (process.env.GEMINI_API_KEY ?? '') : '');
  const rawGeminiModel =
    fileMap.get('GEMINI_MODEL') ??
    (useFallback ? (process.env.GEMINI_MODEL ?? '') : '');
  const geminiModel: GeminiModelId = isValidGeminiModel(rawGeminiModel.trim())
    ? (rawGeminiModel.trim() as GeminiModelId)
    : DEFAULT_GEMINI_MODEL;

  return {
    hasYoutubeApiKey: ytKey.trim().length > 0,
    hasToken: token.trim().length > 0,
    instagramBusinessAccountId: igId.trim(),
    facebookPageId: fbId.trim(),
    hasGeminiApiKey: geminiKey.trim().length > 0,
    geminiModel,
  };
}

export function readGeminiRuntimeConfig(options?: {
  envFilePath?: string;
  useProcessEnvFallback?: boolean;
}): GeminiRuntimeConfig {
  const envPath = options?.envFilePath ?? '.env';
  const useFallback =
    options?.useProcessEnvFallback ?? options?.envFilePath === undefined;

  const fileMap = existsSync(envPath)
    ? parseEnvFileMap(readFileSync(envPath, 'utf8'))
    : new Map<string, string>();

  const geminiKey = (
    fileMap.get('GEMINI_API_KEY') ??
    (useFallback ? (process.env.GEMINI_API_KEY ?? '') : '')
  ).trim();
  const rawGeminiModel = (
    fileMap.get('GEMINI_MODEL') ??
    (useFallback ? (process.env.GEMINI_MODEL ?? '') : '')
  ).trim();

  return {
    apiKey: geminiKey,
    model: isValidGeminiModel(rawGeminiModel)
      ? rawGeminiModel
      : DEFAULT_GEMINI_MODEL,
  };
}

export function writeMetaSettings(
  input: UpdateMetaSettingsInput,
  options?: { envFilePath?: string; syncProcessEnv?: boolean },
): MetaSettingsPublicView {
  const envPath = options?.envFilePath ?? '.env';
  const syncEnv = options?.syncProcessEnv ?? options?.envFilePath === undefined;

  const updates = new Map<string, string>();

  if (input.clearYoutubeApiKey === true) {
    updates.set('YOUTUBE_API_KEY', '');
  } else if (
    input.youtubeApiKey !== undefined &&
    input.youtubeApiKey.trim().length > 0
  ) {
    updates.set('YOUTUBE_API_KEY', sanitizeEnvValue(input.youtubeApiKey));
  }

  if (input.clearToken === true) {
    updates.set('META_ACCESS_TOKEN', '');
  } else if (
    input.metaAccessToken !== undefined &&
    input.metaAccessToken.trim().length > 0
  ) {
    updates.set('META_ACCESS_TOKEN', sanitizeEnvValue(input.metaAccessToken));
  }

  if (input.instagramBusinessAccountId !== undefined) {
    updates.set(
      'INSTAGRAM_BUSINESS_ACCOUNT_ID',
      sanitizeEnvValue(input.instagramBusinessAccountId),
    );
  }

  if (input.facebookPageId !== undefined) {
    updates.set('FACEBOOK_PAGE_ID', sanitizeEnvValue(input.facebookPageId));
  }

  if (input.clearGeminiApiKey === true) {
    updates.set('GEMINI_API_KEY', '');
  } else if (
    input.geminiApiKey !== undefined &&
    input.geminiApiKey.trim().length > 0
  ) {
    updates.set('GEMINI_API_KEY', sanitizeEnvValue(input.geminiApiKey));
  }

  if (input.geminiModel !== undefined && isValidGeminiModel(input.geminiModel)) {
    updates.set('GEMINI_MODEL', input.geminiModel);
  }

  const existingLines = existsSync(envPath)
    ? readFileSync(envPath, 'utf8').split(/\r?\n/)
    : [];

  const touchedKeys = new Set<string>();
  const nextLines = existingLines.map((line) => {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      return line;
    }
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      return line;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    if (updates.has(key)) {
      touchedKeys.add(key);
      return `${key}=${updates.get(key) ?? ''}`;
    }
    return line;
  });

  for (const [key, val] of updates.entries()) {
    if (!touchedKeys.has(key)) {
      nextLines.push(`${key}=${val}`);
    }
  }

  const normalizedContent = `${nextLines.join('\n').replace(/\n+$/, '')}\n`;
  writeFileSync(envPath, normalizedContent, 'utf8');

  if (syncEnv) {
    for (const [key, val] of updates.entries()) {
      process.env[key] = val;
    }
  }

  return readMetaSettings({
    envFilePath: envPath,
    useProcessEnvFallback: syncEnv,
  });
}
