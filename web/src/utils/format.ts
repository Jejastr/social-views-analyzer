import type { Platform, SnapshotSource } from '../types.js';

const numberFormatter = new Intl.NumberFormat('uk-UA');

const compactNumberFormatter = new Intl.NumberFormat('uk-UA', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

const dateTimeFormatter = new Intl.DateTimeFormat('uk-UA', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatNumber(value: number): string {
  return numberFormatter.format(Math.round(value));
}

export function formatCompactNumber(value: number): string {
  return compactNumberFormatter.format(Math.round(value));
}

export function formatSignedDelta(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded > 0) {
    return `+${numberFormatter.format(rounded)}`;
  }
  return numberFormatter.format(rounded);
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return dateTimeFormatter.format(date);
}

export const PLATFORM_LABELS: Readonly<Record<Platform, string>> = {
  tiktok: 'TikTok',
  youtube: 'YouTube Shorts',
  instagram: 'Instagram Reels',
  facebook: 'Facebook Reels',
};

export const PLATFORM_COLORS: Readonly<Record<Platform, string>> = {
  tiktok: 'teal',
  youtube: 'red',
  instagram: 'pink',
  facebook: 'blue',
};

export const PLATFORM_SHORT_CODES: Readonly<Record<Platform, string>> = {
  tiktok: 'TT',
  youtube: 'YT',
  instagram: 'IG',
  facebook: 'FB',
};

export const PLATFORM_HEX: Readonly<Record<Platform, string>> = {
  tiktok: '#14b8a6',
  youtube: '#ef4444',
  instagram: '#ec4899',
  facebook: '#3b82f6',
};

export const SOURCE_LABELS: Readonly<Record<SnapshotSource, string>> = {
  auto: 'За посиланням',
  fallback: 'Зі скопійованої сторінки',
  manual: 'Вручну',
};

export function detectPlatformClient(rawUrl: string): Platform | null {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let hostname: string;
  try {
    hostname = new URL(withProtocol).hostname.toLowerCase();
  } catch {
    return null;
  }

  if (hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com')) {
    return 'tiktok';
  }
  if (
    hostname === 'youtube.com' ||
    hostname.endsWith('.youtube.com') ||
    hostname === 'youtu.be'
  ) {
    return 'youtube';
  }
  if (hostname === 'instagram.com' || hostname.endsWith('.instagram.com')) {
    return 'instagram';
  }
  if (
    hostname === 'facebook.com' ||
    hostname.endsWith('.facebook.com') ||
    hostname === 'fb.com' ||
    hostname.endsWith('.fb.com') ||
    hostname === 'fb.watch'
  ) {
    return 'facebook';
  }
  return null;
}

export function deriveAccountNameFromUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const platform = detectPlatformClient(trimmed);
  const fallbackLabel = platform ? PLATFORM_LABELS[platform] : 'Акаунт';

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    const segments = parsed.pathname
      .split('/')
      .map((s) => decodeURIComponent(s.trim()))
      .filter(
        (s) =>
          s.length > 0 &&
          !['shorts', 'reels', 'videos', 'featured', 'channel', 'user', 'c'].includes(
            s.toLowerCase(),
          ),
      );
    const handle = segments[0];
    if (handle) {
      return handle;
    }
  } catch {
    // Ignore URL parsing errors and use fallback label
  }
  return fallbackLabel;
}
