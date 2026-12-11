import type { Platform, SnapshotSource } from '../types';

const numberFormatter = new Intl.NumberFormat('uk-UA');

const dateTimeFormatter = new Intl.DateTimeFormat('uk-UA', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatNumber(value: number): string {
  return numberFormatter.format(Math.round(value));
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

export const SOURCE_LABELS: Readonly<Record<SnapshotSource, string>> = {
  auto: 'Автозбір',
  fallback: 'Швидка вставка',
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
