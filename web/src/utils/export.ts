import type {
  AccountOverview,
  Folder,
  StoredVideoRecord,
  ViralPlaybookResult,
} from '../types.js';
import { formatCalendarDateUk } from './dateFilter.js';
import {
  formatDateTime,
  formatNumber,
  formatSignedDelta,
  PLATFORM_LABELS,
  PLATFORM_SHORT_CODES,
} from './format.js';
import { groupAndSortAccounts } from './projects.js';

const UTF8_BOM = '\uFEFF';

/**
 * Escapes a value according to RFC 4180 CSV rules and neutralizes spreadsheet
 * formula injection on string cells starting with `=`, `@`, `\t`, or `\r`.
 */
export function escapeCsvCell(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(Math.round(value)) : '';
  }

  let safeText = value;
  if (/^[=@\t\r]/.test(safeText) || /^[+-][A-Za-z(]/.test(safeText)) {
    safeText = `'${safeText}`;
  }

  if (/[",\r\n]/.test(safeText)) {
    return `"${safeText.replace(/"/g, '""')}"`;
  }
  return safeText;
}

function encodeCsvRows(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  const lines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}

export interface SummaryClipboardParams {
  sectionTitle: string;
  accounts: readonly AccountOverview[];
  totalViews: number;
  videoCount: number;
  averageViews: number;
  nowIso?: string;
}

export function buildSummaryClipboardText({
  sectionTitle,
  accounts,
  totalViews,
  videoCount,
  averageViews,
  nowIso,
}: SummaryClipboardParams): string {
  const dateStr = formatDateTime(nowIso ?? new Date().toISOString());
  const grouped = groupAndSortAccounts(accounts, 'views');

  const lines: string[] = [
    `Підсумок переглядів — ${sectionTitle} (${dateStr})`,
    `Усього переглядів: ${formatNumber(totalViews)}`,
    `Кількість відео: ${formatNumber(videoCount)} · Середній перегляд: ${formatNumber(averageViews)}`,
  ];

  if (grouped.length > 0) {
    lines.push('');
    for (const item of grouped) {
      if (item.kind === 'project') {
        const codes = item.members
          .map((m) => PLATFORM_SHORT_CODES[m.account.platform])
          .join(' + ');
        const deltaText =
          item.totalViewsDelta !== 0
            ? ` (${formatSignedDelta(item.totalViewsDelta)})`
            : '';
        lines.push(
          `• Проєкт «${item.projectName}» [${codes}]: ${formatNumber(item.totalViews)} переглядів${deltaText} (${formatNumber(item.videoCount)} відео)`,
        );
        for (const member of item.members) {
          const mViews = member.latestSnapshot
            ? `${formatNumber(member.latestSnapshot.totalViews)} (${formatNumber(member.latestSnapshot.videoCount)} відео)`
            : 'ще не рахували';
          lines.push(
            `   - ${PLATFORM_LABELS[member.account.platform]} (${member.account.name}): ${mViews}`,
          );
        }
      } else {
        const { account, latestSnapshot, diff } = item.overview;
        const viewsPart = latestSnapshot
          ? `${formatNumber(latestSnapshot.totalViews)} переглядів (${formatNumber(latestSnapshot.videoCount)} відео)`
          : 'ще не рахували';
        const deltaText =
          diff && diff.totalViewsDelta !== 0
            ? ` [${formatSignedDelta(diff.totalViewsDelta)}]`
            : '';
        lines.push(
          `• ${account.name} (${PLATFORM_LABELS[account.platform]}): ${viewsPart}${deltaText}`,
        );
      }
    }
  }

  return lines.join('\n');
}

export function buildAccountsCsv(
  accounts: readonly AccountOverview[],
  folders: readonly Folder[],
): string {
  const folderById = new Map<number, string>(
    folders.map((f) => [f.id, f.name]),
  );

  const header = [
    'Назва сторінки',
    'Спільний проєкт',
    'Платформа',
    'Папка / ГЕО',
    'Усього переглядів',
    'Кількість відео',
    'Середній перегляд',
    'Приріст переглядів',
    'Оновлено',
    'Посилання',
  ];

  const rows: (string | number | null)[][] = [header];

  for (const { account, latestSnapshot, diff } of accounts) {
    const folderName =
      account.folderId !== null ? (folderById.get(account.folderId) ?? '') : '';
    rows.push([
      account.name,
      account.projectName ?? '',
      PLATFORM_LABELS[account.platform],
      folderName,
      latestSnapshot ? latestSnapshot.totalViews : null,
      latestSnapshot ? latestSnapshot.videoCount : null,
      latestSnapshot ? latestSnapshot.averageViews : null,
      diff ? diff.totalViewsDelta : null,
      latestSnapshot ? formatDateTime(latestSnapshot.scannedAt) : '',
      account.url,
    ]);
  }

  return encodeCsvRows(rows);
}

export function buildVideosCsv(
  accountName: string,
  videos: readonly StoredVideoRecord[],
): string {
  const header = [
    '№ на каналі',
    'Сторінка',
    'Назва відео',
    'Дата публікації',
    'Перегляди',
    'Закріплене',
    'Посилання',
  ];

  const rows: (string | number | null)[][] = [header];
  for (const vid of videos) {
    const pubDate = vid.publishedAt ? formatCalendarDateUk(vid.publishedAt) : '';
    rows.push([
      vid.position + 1,
      accountName,
      vid.title ?? `Відео №${String(vid.position + 1)}`,
      pubDate === '—' ? '' : pubDate,
      vid.views,
      vid.isPinned ? 'Так' : 'Ні',
      vid.url ?? '',
    ]);
  }

  return encodeCsvRows(rows);
}

export function sanitizeExportFilename(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned.length > 0 ? cleaned : 'analiz-pereglyadiv';
}

export function buildViralBriefClipboardText(params: {
  scopeTitle: string;
  playbook: ViralPlaybookResult;
  nowIso?: string;
}): string {
  const { scopeTitle, playbook, nowIso } = params;
  const dateStr = formatDateTime(nowIso ?? new Date().toISOString());
  const lines: string[] = [
    `Формула хітів — ${scopeTitle} (${dateStr})`,
    '',
    'Головний принцип:',
    playbook.formulaSummary,
  ];

  if (playbook.editingChecklist.length > 0) {
    lines.push('', 'Чекліст перед публікацією:');
    playbook.editingChecklist.forEach((step, idx) => {
      lines.push(`${String(idx + 1)}. ${step}`);
    });
  }

  if (playbook.viralQuestions.length > 0) {
    lines.push('', 'Питання / перші фрази на старт:');
    playbook.viralQuestions.forEach((q, idx) => {
      lines.push(`${String(idx + 1)}. ${q.question} — ${q.why}`);
    });
  }

  if (playbook.titleTemplates.length > 0) {
    lines.push('', 'Шаблони заголовків і плашок:');
    playbook.titleTemplates.forEach((t, idx) => {
      lines.push(`${String(idx + 1)}. ${t.template} (приклад: «${t.example}»)`);
    });
  }

  if (playbook.subtitleTips.length > 0) {
    lines.push('', 'Субтитри та написи в кадрі:');
    playbook.subtitleTips.forEach((tip) => {
      lines.push(`• ${tip}`);
    });
  }

  if (playbook.improvements.length > 0) {
    lines.push('', 'Що покращити прямо зараз:');
    playbook.improvements.forEach((imp) => {
      lines.push(`• ${imp.area}: ${imp.action}`);
    });
  }

  return lines.join('\n');
}
