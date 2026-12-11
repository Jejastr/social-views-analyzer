import { hasExplicitViewsKeyword, parseViewCount } from './parseViewCount.js';
import type { Platform, VideoEntry } from './types.js';

export interface FallbackParseOptions {
  platform?: Platform;
  excludePinned?: boolean;
}

export interface FallbackParseResult {
  videos: VideoEntry[];
  ignoredHeaderStats: number;
}

interface CandidateVideo {
  entry: VideoEntry;
  hasExplicitKeyword: boolean;
}

const FOLLOWING_STAT_LABEL_REGEX =
  /^(?:підписники|підписників|підписки|підписок|вподобання|вподобань|лайки|лайків|читачі|читачів|стежить|стежать|відстежуються|дописи|дописів|публікації|публікацій|друзі|друзів|коментарі|коментарів|поширення|поширень|збереження|followers|follower|following|likes|like|posts|post|subscribers|subscriber|friends|friend|comments|shares|saves):?\.?$/i;

const PRECEDING_COLON_STAT_LABEL_REGEX =
  /^(?:підписники|підписки|вподобання|лайки|читачі|стежить|стежать|дописи|публікації|друзі|коментарі|поширення|followers|following|likes|posts|subscribers|friends|comments|shares)\s*:$/i;

const INLINE_HEADER_STAT_LINE_REGEX =
  /^\d[\d.,\s]*(?:[a-zA-Zа-яА-ЯіїєґІЇЄҐ]+\.?\s+)?(?:підписник\p{L}*|підписк\p{L}*|підписок|читач\p{L}*|стежит\p{L}*|стежат\p{L}*|вподобан\p{L}*|лайк\p{L}*|допис\p{L}*|публікац\p{L}*|коментар\p{L}*|поширен\p{L}*|друз\p{L}*|відео|followers?|following|subscribers?|likes?|posts?|comments?|shares?|friends?|videos?)(?!\p{L})/iu;

const PINNED_LABEL_REGEX = /^(?:закріплено|закріплений|pinned)$/i;

const UI_CHROME_LABEL_REGEX =
  /^(?:youtube|shorts|reels|tiktok|instagram|facebook|відео|videos|головна|home|підписки|subscriptions|популярні|popular|найновіші|latest|найстаріші|oldest|репости|reposts|позначені|tagged|пошук|search|створити|create|профіль|profile|повідомлення|messages|сповіщення|notifications)$/i;

function isCandidateTitle(line: string): boolean {
  if (line.length < 2 || line.length > 200) {
    return false;
  }
  if (parseViewCount(line) !== null) {
    return false;
  }
  if (PINNED_LABEL_REGEX.test(line)) {
    return false;
  }
  if (FOLLOWING_STAT_LABEL_REGEX.test(line) || PRECEDING_COLON_STAT_LABEL_REGEX.test(line)) {
    return false;
  }
  if (INLINE_HEADER_STAT_LINE_REGEX.test(line)) {
    return false;
  }
  if (UI_CHROME_LABEL_REGEX.test(line)) {
    return false;
  }
  return true;
}

function trySplitMultiTokenLine(line: string): number[] | null {
  const parts = line.split(/\s+/).filter((part) => part.length > 0);
  if (parts.length < 2) {
    return null;
  }

  const parsedValues: number[] = [];
  for (const part of parts) {
    const parsed = parseViewCount(part);
    if (parsed === null) {
      return null;
    }
    parsedValues.push(parsed);
  }

  return parsedValues;
}

/**
 * Extracts video view counts from copied profile page text (`Ctrl+A -> Ctrl+C -> Ctrl+V`)
 * or a pasted list of numbers across TikTok, YouTube Shorts, Instagram Reels, and Facebook Reels.
 *
 * Automatically filters out profile header counters (followers, following, total likes, posts).
 */
export function parseFallbackText(
  rawText: string,
  options: FallbackParseOptions = {},
): FallbackParseResult {
  if (rawText.trim().length === 0) {
    return { videos: [], ignoredHeaderStats: 0 };
  }

  const lines = rawText
    .split(/[\r\n;\t]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);

  const candidates: CandidateVideo[] = [];
  let ignoredHeaderStats = 0;
  let nonNumericLines = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined) {
      continue;
    }

    const explicitKeyword = hasExplicitViewsKeyword(line);
    if (!explicitKeyword && INLINE_HEADER_STAT_LINE_REGEX.test(line)) {
      nonNumericLines += 1;
      continue;
    }

    const singleParsed = parseViewCount(line);
    if (singleParsed !== null) {
      const nextLine = lines[i + 1];
      const prevLine = i > 0 ? lines[i - 1] : undefined;

      if (!explicitKeyword) {
        if (nextLine !== undefined && FOLLOWING_STAT_LABEL_REGEX.test(nextLine)) {
          ignoredHeaderStats += 1;
          i += 1; // Skip the consumed stat label line as well
          continue;
        }
        if (prevLine !== undefined && PRECEDING_COLON_STAT_LABEL_REGEX.test(prevLine)) {
          ignoredHeaderStats += 1;
          continue;
        }
      }

      const isPinned = prevLine !== undefined && PINNED_LABEL_REGEX.test(prevLine);

      let title: string | undefined;
      if (explicitKeyword && prevLine !== undefined) {
        if (isPinned) {
          const lineBeforePin = i > 1 ? lines[i - 2] : undefined;
          if (lineBeforePin !== undefined && isCandidateTitle(lineBeforePin)) {
            title = lineBeforePin;
          }
        } else if (isCandidateTitle(prevLine)) {
          title = prevLine;
        }
      }

      const entry: VideoEntry = {
        views: singleParsed,
        ...(title !== undefined ? { title } : {}),
        ...(isPinned ? { isPinned: true } : {}),
      };

      candidates.push({
        entry,
        hasExplicitKeyword: explicitKeyword,
      });
      continue;
    }

    const multiTokens = trySplitMultiTokenLine(line);
    if (multiTokens !== null) {
      for (const views of multiTokens) {
        candidates.push({
          entry: { views },
          hasExplicitKeyword: false,
        });
      }
      continue;
    }

    nonNumericLines += 1;
  }

  const explicitCount = candidates.filter((c) => c.hasExplicitKeyword).length;
  const shouldFilterToExplicit =
    explicitCount > 0 &&
    (options.platform === 'youtube' || (explicitCount >= 2 && nonNumericLines >= 5));

  let filtered = shouldFilterToExplicit
    ? candidates.filter((c) => c.hasExplicitKeyword).map((c) => c.entry)
    : candidates.map((c) => c.entry);

  if (options.excludePinned === true) {
    filtered = filtered.filter((video) => video.isPinned !== true);
  }

  return {
    videos: filtered,
    ignoredHeaderStats,
  };
}
