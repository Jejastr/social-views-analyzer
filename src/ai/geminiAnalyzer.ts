import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GoogleGenAI } from '@google/genai';

import { resolveYtDlpExecutable } from '../adapters/ytDlpInstaller.js';
import {
  GEMINI_MODELS,
  type AnalyzedVideoItem,
  type ContentAnalyzerResponse,
  type GeminiModelId,
  type ReviewedVideoDigest,
  type ScopeAiSummaryResult,
  type VideoAiReviewResult,
  type ViralPlaybookResult,
} from '../core/types.js';

export class GeminiAnalyzerError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  public constructor(code: string, message: string, statusCode = 502) {
    super(message);
    this.name = 'GeminiAnalyzerError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ModelExecutionResult<T> {
  result: T;
  modelUsed: GeminiModelId;
  fallbackUsed: boolean;
  attemptedModels: GeminiModelId[];
}

const FALLBACK_POOL: readonly GeminiModelId[] = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

export function buildModelFallbackChain(
  preferred: GeminiModelId = 'gemini-4-hydrogen',
): GeminiModelId[] {
  const ordered: GeminiModelId[] = [preferred];
  for (const candidate of FALLBACK_POOL) {
    if (!ordered.includes(candidate)) {
      ordered.push(candidate);
    }
  }
  return ordered;
}

function extractErrorText(error: unknown): string {
  if (error instanceof Error) {
    const extra = error as Error & { status?: number; code?: string | number };
    return `${String(extra.status ?? '')} ${String(extra.code ?? '')} ${error.message}`;
  }
  return String(error);
}

export function isAuthGeminiError(error: unknown): boolean {
  const text = extractErrorText(error).toLowerCase();
  return (
    /\b401\b/.test(text) ||
    text.includes('api_key_invalid') ||
    text.includes('api key not valid') ||
    text.includes('invalid api key') ||
    text.includes('unauthenticated')
  );
}

export function isRetryableGeminiError(error: unknown): boolean {
  if (isAuthGeminiError(error)) {
    return false;
  }
  const text = extractErrorText(error).toLowerCase();
  return (
    /\b(403|404|408|429|500|502|503|504)\b/.test(text) ||
    text.includes('resource_exhausted') ||
    text.includes('rate limit') ||
    text.includes('quota') ||
    text.includes('overloaded') ||
    text.includes('unavailable') ||
    text.includes('timeout') ||
    text.includes('timed out') ||
    text.includes('free tier') ||
    text.includes('not found') ||
    text.includes('permission_denied') ||
    text.includes('fetch failed') ||
    text.includes('econnreset')
  );
}

export async function executeWithModelFallback<T>(
  preferredModel: GeminiModelId,
  runner: (model: GeminiModelId) => Promise<T>,
): Promise<ModelExecutionResult<T>> {
  const chain = buildModelFallbackChain(preferredModel);
  const attemptedModels: GeminiModelId[] = [];
  let lastError: unknown = null;

  for (const model of chain) {
    attemptedModels.push(model);
    try {
      const result = await runner(model);
      return {
        result,
        modelUsed: model,
        fallbackUsed: model !== preferredModel,
        attemptedModels,
      };
    } catch (error) {
      lastError = error;
      if (isAuthGeminiError(error)) {
        throw new GeminiAnalyzerError(
          'GEMINI_AUTH_ERROR',
          'Ключ Gemini API недійсний або відхилений Google. Перевірте ключ у Налаштуваннях.',
          401,
        );
      }
      if (!isRetryableGeminiError(error)) {
        throw new GeminiAnalyzerError(
          'GEMINI_REQUEST_FAILED',
          error instanceof Error
            ? `Помилка звернення до Gemini API: ${error.message}`
            : 'Не вдалося отримати відповідь від Gemini API.',
          502,
        );
      }
    }
  }

  const detail = lastError instanceof Error ? lastError.message : '';
  throw new GeminiAnalyzerError(
    'GEMINI_UNAVAILABLE',
    `Жодна модель Gemini зараз не відповіла (перевантаження серверів Google або вичерпано ліміт безкоштовного ключа). Спробуйте за хвилину.${detail ? ` (${detail.slice(0, 140)})` : ''}`,
    503,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonResponse(rawText: string | null | undefined): unknown {
  if (!rawText) {
    throw new Error('Gemini повернув порожню відповідь.');
  }
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(unfenced);
}

const SCOPE_SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string' },
    whatWorks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          evidence: { type: 'string' },
        },
        required: ['pattern', 'evidence'],
      },
    },
    whatFails: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          issue: { type: 'string' },
          evidence: { type: 'string' },
        },
        required: ['issue', 'evidence'],
      },
    },
    nextIdeas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          why: { type: 'string' },
        },
        required: ['title', 'why'],
      },
    },
    actionPlan: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['verdict', 'whatWorks', 'whatFails', 'nextIdeas', 'actionPlan'],
} as const;

const VIDEO_REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    coreTopic: { type: 'string' },
    hookFirst3Sec: { type: 'string' },
    baitTrigger: { type: 'string' },
    retentionNotes: { type: 'string' },
    weakSpot: { type: 'string' },
    howToRepeat: { type: 'string' },
    suggestedTags: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: [
    'coreTopic',
    'hookFirst3Sec',
    'baitTrigger',
    'retentionNotes',
    'weakSpot',
    'howToRepeat',
    'suggestedTags',
  ],
} as const;

const VIRAL_PLAYBOOK_SCHEMA = {
  type: 'object',
  properties: {
    formulaSummary: { type: 'string' },
    editingChecklist: {
      type: 'array',
      items: { type: 'string' },
    },
    viralQuestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          why: { type: 'string' },
        },
        required: ['question', 'why'],
      },
    },
    titleTemplates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          template: { type: 'string' },
          example: { type: 'string' },
        },
        required: ['template', 'example'],
      },
    },
    subtitleTips: {
      type: 'array',
      items: { type: 'string' },
    },
    improvements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          area: { type: 'string' },
          action: { type: 'string' },
        },
        required: ['area', 'action'],
      },
    },
  },
  required: [
    'formulaSummary',
    'editingChecklist',
    'viralQuestions',
    'titleTemplates',
    'subtitleTips',
    'improvements',
  ],
} as const;

function validateScopeSummary(raw: unknown): ScopeAiSummaryResult {
  if (!isRecord(raw) || typeof raw.verdict !== 'string') {
    throw new Error('Некоректний формат AI-підсумку.');
  }

  const normalizePairs = <K1 extends string, K2 extends string>(
    list: unknown,
    k1: K1,
    k2: K2,
  ): Array<Record<K1 | K2, string>> => {
    if (!Array.isArray(list)) {
      return [];
    }
    const out: Array<Record<K1 | K2, string>> = [];
    for (const entry of list.slice(0, 6)) {
      if (isRecord(entry) && typeof entry[k1] === 'string' && typeof entry[k2] === 'string') {
        out.push({
          [k1]: entry[k1].trim(),
          [k2]: entry[k2].trim(),
        } as Record<K1 | K2, string>);
      }
    }
    return out;
  };

  const actionPlan = Array.isArray(raw.actionPlan)
    ? raw.actionPlan
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 5)
    : [];

  return {
    verdict: raw.verdict.trim(),
    whatWorks: normalizePairs(raw.whatWorks, 'pattern', 'evidence'),
    whatFails: normalizePairs(raw.whatFails, 'issue', 'evidence'),
    nextIdeas: normalizePairs(raw.nextIdeas, 'title', 'why'),
    actionPlan,
  };
}

function validateVideoReview(raw: unknown): VideoAiReviewResult {
  if (
    !isRecord(raw) ||
    typeof raw.hookFirst3Sec !== 'string' ||
    typeof raw.baitTrigger !== 'string' ||
    typeof raw.retentionNotes !== 'string' ||
    typeof raw.weakSpot !== 'string' ||
    typeof raw.howToRepeat !== 'string'
  ) {
    throw new Error('Некоректний формат AI-розбору відео.');
  }

  const suggestedTags = Array.isArray(raw.suggestedTags)
    ? raw.suggestedTags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().replace(/^#+/, '').slice(0, 28))
        .slice(0, 5)
    : [];

  const coreTopic =
    typeof raw.coreTopic === 'string' && raw.coreTopic.trim().length > 0
      ? raw.coreTopic.trim()
      : undefined;

  return {
    ...(coreTopic !== undefined ? { coreTopic } : {}),
    hookFirst3Sec: raw.hookFirst3Sec.trim(),
    baitTrigger: raw.baitTrigger.trim(),
    retentionNotes: raw.retentionNotes.trim(),
    weakSpot: raw.weakSpot.trim(),
    howToRepeat: raw.howToRepeat.trim(),
    suggestedTags,
  };
}

function normalizeYoutubeWatchUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const shortsMatch = /^\/shorts\/([A-Za-z0-9_-]{6,})/.exec(parsed.pathname);
    if (shortsMatch?.[1]) {
      return `https://www.youtube.com/watch?v=${shortsMatch[1]}`;
    }
    if (parsed.hostname.includes('youtube.com') || parsed.hostname.includes('youtu.be')) {
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

async function downloadVideoToTempDir(url: string): Promise<{
  tempDir: string;
  filePath: string;
}> {
  const execPath = await resolveYtDlpExecutable(process.env.YTDLP_PATH);
  if (!execPath) {
    throw new GeminiAnalyzerError(
      'TOOL_MISSING',
      'Щоб розбирати відео з TikTok чи Reels, спершу увімкніть модуль yt-dlp на головній сторінці.',
      400,
    );
  }

  const tempDir = mkdtempSync(join(tmpdir(), 'sva-video-'));
  const outputTemplate = join(tempDir, 'clip.%(ext)s');

  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        execPath,
        [
          '--no-playlist',
          '--no-warnings',
          '--max-filesize',
          '20M',
          '-f',
          'mp4[height<=360]/mp4[height<=480]/worst[ext=mp4]/mp4/best',
          '-o',
          outputTemplate,
          url,
        ],
        {
          timeout: 90_000,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
        },
        (error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        },
      );
    });

    const files = readdirSync(tempDir)
      .filter((name) => !name.endsWith('.part') && !name.endsWith('.ytdl'))
      .map((name) => join(tempDir, name))
      .filter((p) => statSync(p).isFile() && statSync(p).size > 0);

    const downloaded = files[0];
    if (!downloaded) {
      throw new Error('Платформа не віддала відеофайл.');
    }

    return { tempDir, filePath: downloaded };
  } catch (error) {
    rmSync(tempDir, { recursive: true, force: true });
    if (error instanceof GeminiAnalyzerError) {
      throw error;
    }
    throw new GeminiAnalyzerError(
      'VIDEO_DOWNLOAD_FAILED',
      'Платформа обмежила завантаження цього відео (наприклад, закритий профіль чи вимога входу для Instagram/Facebook). Для YouTube Shorts розбір працює напряму за посиланням.',
      422,
    );
  }
}

export async function analyzeScopeWithGemini(params: {
  apiKey: string;
  preferredModel: GeminiModelId;
  scopeTitle: string;
  report: ContentAnalyzerResponse;
  reviewedVideos?: readonly ReviewedVideoDigest[];
}): Promise<ModelExecutionResult<ScopeAiSummaryResult>> {
  const { apiKey, preferredModel, scopeTitle, report, reviewedVideos = [] } = params;
  const ai = new GoogleGenAI({ apiKey });

  const formatReviewedEntry = (entry: ReviewedVideoDigest) => ({
    label: entry.title ?? '(без назви)',
    platform: entry.platform,
    account: entry.accountName,
    views: entry.views,
    outlierScore: entry.outlierScore,
    coreTopic: entry.review.coreTopic ?? null,
    hookFirst3Sec: entry.review.hookFirst3Sec,
    baitTrigger: entry.review.baitTrigger,
    retentionNotes: entry.review.retentionNotes,
    weakSpot: entry.review.weakSpot,
    howToRepeat: entry.review.howToRepeat,
  });

  const sortedReviews = [...reviewedVideos].sort(
    (a, b) => b.outlierScore - a.outlierScore || b.views - a.views,
  );
  const watchedHits: ReviewedVideoDigest[] = [];
  const watchedUnderperformers: ReviewedVideoDigest[] = [];

  for (const entry of sortedReviews) {
    if (
      entry.tier === 'hit' ||
      (entry.tier === 'normal' && entry.outlierScore >= 1.0 && watchedHits.length < 4)
    ) {
      watchedHits.push(entry);
    } else {
      watchedUnderperformers.push(entry);
    }
  }
  watchedUnderperformers.sort(
    (a, b) => a.outlierScore - b.outlierScore || a.views - b.views,
  );

  const hits = report.items
    .filter((i) => i.views > 0)
    .slice(0, 15)
    .map((i) => ({
      label: i.title ?? '(без назви)',
      views: i.views,
      outlierScore: i.outlierScore,
      platform: i.platform,
      account: i.accountName,
      publishedAt: i.publishedAt,
      tags: i.tags,
    }));

  const underperformers = [...report.items]
    .sort((a, b) => a.outlierScore - b.outlierScore || a.views - b.views)
    .slice(0, 10)
    .map((i) => ({
      label: i.title ?? '(без назви)',
      views: i.views,
      outlierScore: i.outlierScore,
      platform: i.platform,
      account: i.accountName,
    }));

  const payloadContext = JSON.stringify({
    scopeTitle,
    summary: report.summary,
    autoInsights: report.autoInsights,
    watchedHits: watchedHits.map(formatReviewedEntry),
    watchedUnderperformers: watchedUnderperformers.map(formatReviewedEntry),
    topPerformersStats: hits,
    bottomPerformersStats: underperformers,
  });

  const systemInstruction =
    'Ти — практичний аналітик і режисер коротких відео (TikTok, YouTube Shorts, Reels). Аналізуй САМЕ ЗМІСТ ВІДЕО (про що там говорять, суть конфлікту чи тези, перші 0–3 секунди, подачу, ритм монтажу й утримання). КАТЕГОРИЧНО ЗАБОРОНЕНО аналізувати підписи або заголовки роликів, їхню довжину, кількість слів чи знаки пунктуації («?», «…») — підписи є вторинними. Пиши живою, стислою українською мовою без води, канцеляриту й емодзі. Опирайся ВИКЛЮЧНО на реальні дані. Поверни JSON строго за схемою.';

  const userPrompt =
    `Проаналізуй зріз "${scopeTitle}" на основі реально переглянутих відео (watchedHits vs watchedUnderperformers) та статистики, і сформуй максимально стислий, практичний висновок для автора:\n` +
    (reviewedVideos.length > 0
      ? `У пріоритеті — порівняй зміст, теми (coreTopic), перші 0–3 секунди (hookFirst3Sec), тригери (baitTrigger), утримання (retentionNotes) і слабкі місця (weakSpot) у watchedHits проти watchedUnderperformers.\n`
      : '') +
    `1) verdict: рівно 2 короткі речення (до 240 символів) — які теми, хуки 0–3 сек і подача у самих відео дають зальоти, а що тягне ролики вниз.\n` +
    `2) whatWorks: рівно 3 найсильніші змістові патерни з відео. Поле pattern — коротка теза (до 60 символів); поле evidence — 1 коротке речення (до 150 символів) про те, що саме спрацювало у відео (тема, фраза, емоція, подача).\n` +
    `3) whatFails: 2–3 головні причини просідання в самих роликах (не згадуй підписи/заголовки). Поле issue — до 60 символів; evidence — 1 коротке речення (до 150 символів).\n` +
    `4) nextIdeas: 5 готових ідей (title — конкретна тема або сюжет наступного ролика, що зняти чи нарізати; why — 1 коротке речення до 130 символів про конкретну першу фразу чи хук 0–3 сек і тригер).\n` +
    `5) actionPlan: рівно 3 короткі конкретні кроки для зйомки/монтажу на тиждень (до 130 символів кожен).\n\nДані:\n${payloadContext}`;

  return executeWithModelFallback(preferredModel, async (model) => {
    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input: userPrompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SCOPE_SUMMARY_SCHEMA,
      },
    });
    const parsed = parseJsonResponse(interaction.output_text);
    const validated = validateScopeSummary(parsed);
    return {
      ...validated,
      reviewedVideosCount: reviewedVideos.length,
      reviewedHitsCount: watchedHits.length,
      reviewedUnderperformCount: watchedUnderperformers.length,
    };
  });
}

export async function analyzeVideoWithGemini(params: {
  apiKey: string;
  preferredModel: GeminiModelId;
  item: AnalyzedVideoItem;
}): Promise<ModelExecutionResult<VideoAiReviewResult>> {
  const { apiKey, preferredModel, item } = params;
  const ai = new GoogleGenAI({ apiKey });

  if (!item.url) {
    throw new GeminiAnalyzerError(
      'VIDEO_URL_MISSING',
      'У цього відео немає посилання для мультимодального розбору.',
      400,
    );
  }

  const systemInstruction =
    'Ти — режисер монтажу і стратег коротких відео (TikTok, YouTube Shorts, Reels). Аналізуй САМЕ ВІДЕО (про що говорять, голос, інтонацію, кадр, написи в кадрі, динаміку), а НЕ текстовий підпис під постом. Пиши максимально стисло та по суті українською (кожне поле — 1–2 короткі речення до 170 символів, без води). Поверни JSON строго за схемою.';

  const contextPrompt = `Контекст ролика з бази:\n` +
    `- Орієнтир назви: ${item.title ?? '(без назви)'}\n` +
    `- Платформа: ${item.platform}, канал: ${item.accountName}\n` +
    `- Перегляди: ${String(item.views)} (медіана каналу ${String(item.channelMedianViews)}, індекс ${String(item.outlierScore)}×)\n` +
    `Поверни стислий, конкретний розбір (до 170 символів на пункт):\n` +
    `- coreTopic: про що саме йдеться у відео (головна тема, теза, про що говорять у кадрі — без переказу підпису)\n` +
    `- hookFirst3Sec: що відбувається в перші 0–3 секунди (кадр, текст у відео, перша фраза)\n` +
    `- baitTrigger: який емоційний гачок або тригер чіпляє глядача\n` +
    `- retentionNotes: що тримає додивляння (темп, монтаж, напруга, гумор)\n` +
    `- weakSpot: що можна посилити або чому не зайшло\n` +
    `- howToRepeat: як повторити цей прийом у новому ролику\n` +
    `- suggestedTags: 2–4 короткі теги українською (байт, конфлікт, інтрига, нарізка)`;

  if (item.platform === 'youtube') {
    const watchUrl = normalizeYoutubeWatchUrl(item.url);
    if (!watchUrl) {
      throw new GeminiAnalyzerError(
        'VIDEO_URL_INVALID',
        'Не вдалося розпізнати коректне посилання YouTube для аналізу.',
        400,
      );
    }

    return executeWithModelFallback(preferredModel, async (model) => {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: [
          { type: 'video', uri: watchUrl },
          { type: 'text', text: contextPrompt },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: VIDEO_REVIEW_SCHEMA,
        },
      });
      const parsed = parseJsonResponse(interaction.output_text);
      return validateVideoReview(parsed);
    });
  }

  // TikTok / Instagram / Facebook: temp download via yt-dlp -> Gemini Files API -> cleanup
  const { tempDir, filePath } = await downloadVideoToTempDir(item.url);
  let uploadedFileName: string | null = null;

  try {
    const uploaded = await ai.files.upload({
      file: filePath,
      config: { mimeType: 'video/mp4' },
    });
    uploadedFileName = uploaded.name ?? null;

    let activeFile = uploaded;
    if (uploadedFileName) {
      for (let attempt = 0; attempt < 45; attempt += 1) {
        const stateName = String(activeFile.state ?? '');
        if (stateName === 'ACTIVE') {
          break;
        }
        if (stateName === 'FAILED') {
          throw new GeminiAnalyzerError(
            'FILE_PROCESSING_FAILED',
            'Сервер Google не зміг обробити цей відеофайл.',
            502,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 1200));
        activeFile = await ai.files.get({ name: uploadedFileName });
      }
    }

    if (!activeFile.uri) {
      throw new GeminiAnalyzerError(
        'FILE_PROCESSING_FAILED',
        'Не вдалося підготувати відеофайл для Gemini.',
        502,
      );
    }

    const fileUri = activeFile.uri;
    const mimeType = activeFile.mimeType ?? 'video/mp4';

    return await executeWithModelFallback(preferredModel, async (model) => {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: [
          { type: 'video', uri: fileUri, mime_type: mimeType },
          { type: 'text', text: contextPrompt },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: VIDEO_REVIEW_SCHEMA,
        },
      });
      const parsed = parseJsonResponse(interaction.output_text);
      return validateVideoReview(parsed);
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => {
        // Ignore cleanup failure for expired remote temp file
      });
    }
  }
}

export function isSupportedGeminiModel(model: unknown): model is GeminiModelId {
  return typeof model === 'string' && (GEMINI_MODELS as readonly string[]).includes(model);
}

function validateViralPlaybook(raw: unknown): ViralPlaybookResult {
  if (!isRecord(raw) || typeof raw.formulaSummary !== 'string') {
    throw new Error('Некоректний формат формули хітів.');
  }

  const normalizeStrings = (list: unknown, maxCount: number): string[] =>
    Array.isArray(list)
      ? list
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
          .slice(0, maxCount)
      : [];

  const normalizePairs = <K1 extends string, K2 extends string>(
    list: unknown,
    k1: K1,
    k2: K2,
    maxCount: number,
  ): Array<Record<K1 | K2, string>> => {
    if (!Array.isArray(list)) {
      return [];
    }
    const out: Array<Record<K1 | K2, string>> = [];
    for (const entry of list.slice(0, maxCount)) {
      if (isRecord(entry) && typeof entry[k1] === 'string' && typeof entry[k2] === 'string') {
        out.push({
          [k1]: entry[k1].trim(),
          [k2]: entry[k2].trim(),
        } as Record<K1 | K2, string>);
      }
    }
    return out;
  };

  return {
    formulaSummary: raw.formulaSummary.trim(),
    editingChecklist: normalizeStrings(raw.editingChecklist, 6),
    viralQuestions: normalizePairs(raw.viralQuestions, 'question', 'why', 6),
    titleTemplates: normalizePairs(raw.titleTemplates, 'template', 'example', 5),
    subtitleTips: normalizeStrings(raw.subtitleTips, 5),
    improvements: normalizePairs(raw.improvements, 'area', 'action', 5),
  };
}

export async function analyzeViralPlaybookWithGemini(params: {
  apiKey: string;
  preferredModel: GeminiModelId;
  scopeTitle: string;
  viralVideos: readonly ReviewedVideoDigest[];
  report: ContentAnalyzerResponse;
}): Promise<ModelExecutionResult<ViralPlaybookResult>> {
  const { apiKey, preferredModel, scopeTitle, viralVideos, report } = params;
  const ai = new GoogleGenAI({ apiKey });

  const hitsContext = viralVideos.map((entry) => ({
    label: entry.title ?? '(без назви)',
    platform: entry.platform,
    account: entry.accountName,
    views: entry.views,
    outlierScore: entry.outlierScore,
    coreTopic: entry.review.coreTopic ?? null,
    hookFirst3Sec: entry.review.hookFirst3Sec,
    baitTrigger: entry.review.baitTrigger,
    retentionNotes: entry.review.retentionNotes,
    weakSpot: entry.review.weakSpot,
    howToRepeat: entry.review.howToRepeat,
  }));

  const payloadContext = JSON.stringify({
    scopeTitle,
    summary: {
      totalVideos: report.summary.totalVideos,
      hitCount: report.summary.hitCount,
      medianViews: report.summary.medianViews,
    },
    reviewedViralHits: hitsContext,
  });

  const systemInstruction =
    'Ти — практичний продюсер і режисер вірусних коротких відео (TikTok, YouTube Shorts, Reels). Спілкуйся простою, живою українською мовою без води, канцеляриту й емодзі. Опирайся ВИКЛЮЧНО на реальні переглянуті хіти автора та їхній зміст, звук і подачу. Поверни JSON строго за схемою.';

  const userPrompt =
    `Збери практичний рецепт успіху («Формула хітів») для вибірки "${scopeTitle}" на основі Топ-${String(viralVideos.length)} переглянутих вірусних відео:\n` +
    `1) formulaSummary: 2 короткі речення (до 240 символів) — спільна формула, завдяки якій саме ці ролики автора залетіли.\n` +
    `2) editingChecklist: 4–5 конкретних пунктів перевірки перед публікацією нового відео (до 130 символів кожен).\n` +
    `3) viralQuestions: 5 готових питань або перших фраз для старту відео (question — готова фраза до 100 символів; why — чому чіпляє глядача до 120 символів).\n` +
    `4) titleTemplates: 4 короткі шаблони плашок/заголовків на перші кадри або підпис (template — шаблон з пробілом/підстановкою до 80 символів; example — приклад під нішу автора до 110 символів).\n` +
    `5) subtitleTips: 3–4 конкретні поради по субтитрах і написах у кадрі (які слова виділяти, колір/акцент, ритм зміни рядків у перші 2 секунди — до 140 символів кожна).\n` +
    `6) improvements: 3–4 конкретні речі, що посилити прямо зараз у зйомці чи монтажі (area — коротка зона до 45 символів; action — конкретна дія до 140 символів).\n\nДані:\n${payloadContext}`;

  return executeWithModelFallback(preferredModel, async (model) => {
    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input: userPrompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: VIRAL_PLAYBOOK_SCHEMA,
      },
    });
    const parsed = parseJsonResponse(interaction.output_text);
    const validated = validateViralPlaybook(parsed);
    return {
      ...validated,
      analyzedHitsCount: viralVideos.length,
    };
  });
}
