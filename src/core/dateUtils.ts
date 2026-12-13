function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Extracts a location-agnostic `YYYY-MM-DD` calendar date without UTC midnight drift
 * on plain calendar strings (`"2026-12-08"` or `"20261208"`).
 */
export function extractIsoCalendarDate(
  publishedAt: string | null | undefined,
): string | null {
  if (!publishedAt) {
    return null;
  }
  const trimmed = publishedAt.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isIsoCalendarDate(trimmed) ? trimmed : null;
  }

  if (/^\d{8}$/.test(trimmed)) {
    const candidate = `${trimmed.slice(0, 4)}-${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
    return isIsoCalendarDate(candidate) ? candidate : null;
  }

  const leadingIso = /^(\d{4}-\d{2}-\d{2})T/.exec(trimmed);
  if (leadingIso?.[1] && !trimmed.endsWith('Z') && !trimmed.endsWith('z')) {
    return isIsoCalendarDate(leadingIso[1]) ? leadingIso[1] : null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return leadingIso?.[1] && isIsoCalendarDate(leadingIso[1])
      ? leadingIso[1]
      : null;
  }

  return `${String(parsed.getFullYear())}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
}

export function normalizeDateRange(
  from?: string,
  to?: string,
): { from: string | null; to: string | null } {
  const rawFrom = from?.trim() || null;
  const rawTo = to?.trim() || null;

  if (rawFrom !== null && rawTo !== null && rawFrom > rawTo) {
    return { from: rawTo, to: rawFrom };
  }
  return { from: rawFrom, to: rawTo };
}
