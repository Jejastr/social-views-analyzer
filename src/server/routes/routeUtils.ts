import {
  FOLDER_COLORS,
  PLATFORMS,
  type FolderColor,
  type Platform,
} from '../../core/types.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidPlatform(value: unknown): value is Platform {
  return typeof value === 'string' && (PLATFORMS as readonly string[]).includes(value);
}

export function isValidFolderColor(value: unknown): value is FolderColor {
  return typeof value === 'string' && (FOLDER_COLORS as readonly string[]).includes(value);
}

export function parsePositiveId(raw: unknown): number | null {
  const num = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isInteger(num) || num < 1) {
    return null;
  }
  return num;
}
