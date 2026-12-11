const UNICODE_SPACES_REGEX = /[\u00A0\u202F\u2009\u2007]+/g;

const ZERO_VIEWS_PHRASES = new Set([
  'немає переглядів',
  'без переглядів',
  'no views',
  '0 переглядів',
  '0 views',
]);

const LEADING_VIEWS_LABEL_REGEX =
  /^(?:перегляди|переглядів|перегляд|відтворення|відтворень|просмотры|просмотров|views|plays)(?:\s*:\s*|\s+)/i;

const TRAILING_VIEWS_LABEL_REGEX =
  /\s+(?:переглядів|перегляди|перегляд|відтворень|відтворення|просмотров|просмотра|просмотр|views|view|plays|play)\.?$/i;

const FORBIDDEN_CHARS_REGEX = /[:/@#%+-]/;

const NUMBER_WITH_SUFFIX_REGEX =
  /^([0-9][0-9., ]*[0-9]|[0-9])\s*([a-zA-Zа-яА-ЯіїєґІЇЄҐ]+\.?)?$/;

const MULTIPLIERS: Readonly<Record<string, number>> = {
  k: 1_000,
  к: 1_000,
  тис: 1_000,
  тыс: 1_000,
  thousand: 1_000,
  m: 1_000_000,
  м: 1_000_000,
  млн: 1_000_000,
  mln: 1_000_000,
  million: 1_000_000,
  b: 1_000_000_000,
  млрд: 1_000_000_000,
  bln: 1_000_000_000,
  billion: 1_000_000_000,
};

const PLAIN_INTEGER_REGEX = /^(?:0|[1-9]\d*)$/;
const SPACE_GROUPED_INTEGER_REGEX = /^[1-9]\d{0,2}(?: \d{3})+$/;
const COMMA_GROUPED_INTEGER_REGEX = /^[1-9]\d{0,2}(?:,\d{3})+$/;
const DOT_GROUPED_INTEGER_REGEX = /^[1-9]\d{0,2}(?:\.\d{3})+$/;

const DECIMAL_NUMBER_REGEX = /^(?:0|[1-9]\d*)[.,]\d{1,3}$/;
const SPACE_GROUPED_DECIMAL_REGEX = /^[1-9]\d{0,2}(?: \d{3})+(?:[.,]\d{1,3})?$/;
const COMMA_GROUPED_DOT_DECIMAL_REGEX = /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,3})?$/;

function normalizeInput(raw: string): string {
  return raw.replace(UNICODE_SPACES_REGEX, ' ').trim();
}

/**
 * Checks whether a raw string explicitly mentions a "views" / "переглядів" / "plays" label.
 */
export function hasExplicitViewsKeyword(raw: string): boolean {
  const normalized = normalizeInput(raw);
  if (ZERO_VIEWS_PHRASES.has(normalized.toLowerCase())) {
    return true;
  }
  return (
    LEADING_VIEWS_LABEL_REGEX.test(normalized) ||
    TRAILING_VIEWS_LABEL_REGEX.test(normalized)
  );
}

function parseIntegerWithoutSuffix(numericPart: string): number | null {
  if (PLAIN_INTEGER_REGEX.test(numericPart)) {
    const value = Number(numericPart);
    return Number.isSafeInteger(value) ? value : null;
  }

  if (
    SPACE_GROUPED_INTEGER_REGEX.test(numericPart) ||
    COMMA_GROUPED_INTEGER_REGEX.test(numericPart) ||
    DOT_GROUPED_INTEGER_REGEX.test(numericPart)
  ) {
    const digitsOnly = numericPart.replace(/[ ,.]/g, '');
    const value = Number(digitsOnly);
    return Number.isSafeInteger(value) ? value : null;
  }

  return null;
}

function parseNumberWithMultiplier(numericPart: string, multiplier: number): number | null {
  let normalizedNumeric: string | null = null;

  if (PLAIN_INTEGER_REGEX.test(numericPart)) {
    normalizedNumeric = numericPart;
  } else if (DECIMAL_NUMBER_REGEX.test(numericPart)) {
    normalizedNumeric = numericPart.replace(',', '.');
  } else if (SPACE_GROUPED_DECIMAL_REGEX.test(numericPart)) {
    normalizedNumeric = numericPart.replace(/ /g, '').replace(',', '.');
  } else if (COMMA_GROUPED_DOT_DECIMAL_REGEX.test(numericPart)) {
    normalizedNumeric = numericPart.replace(/,/g, '');
  }

  if (normalizedNumeric === null) {
    return null;
  }

  const parsed = Number(normalizedNumeric);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  const scaled = Math.round(parsed * multiplier);
  return Number.isSafeInteger(scaled) ? scaled : null;
}

/**
 * Parses a localized view count string (UA / EN) into an exact non-negative integer.
 * Examples:
 * - "12,5 тис." -> 12500
 * - "1,2 млн" -> 1200000
 * - "12.5K" -> 12500
 * - "1.2M" -> 1200000
 * - "1 234" -> 1234
 * - "12,345" -> 12345
 * - "450" -> 450
 * - "12,5 тис. переглядів" -> 12500
 * Returns `null` if the string is not a valid view count.
 */
export function parseViewCount(raw: string): number | null {
  const normalized = normalizeInput(raw);
  if (normalized.length === 0) {
    return null;
  }

  const lower = normalized.toLowerCase();
  if (ZERO_VIEWS_PHRASES.has(lower)) {
    return 0;
  }

  const stripped = normalized
    .replace(LEADING_VIEWS_LABEL_REGEX, '')
    .replace(TRAILING_VIEWS_LABEL_REGEX, '')
    .trim();

  if (stripped.length === 0 || FORBIDDEN_CHARS_REGEX.test(stripped)) {
    return null;
  }

  const match = NUMBER_WITH_SUFFIX_REGEX.exec(stripped);
  if (!match) {
    return null;
  }

  const numericPart = match[1];
  if (numericPart === undefined) {
    return null;
  }

  const rawSuffix = match[2];
  if (rawSuffix === undefined || rawSuffix.length === 0) {
    return parseIntegerWithoutSuffix(numericPart);
  }

  const suffixKey = rawSuffix.toLowerCase().replace(/\.$/, '');
  const multiplier = MULTIPLIERS[suffixKey];
  if (multiplier === undefined) {
    return null;
  }

  return parseNumberWithMultiplier(numericPart, multiplier);
}
