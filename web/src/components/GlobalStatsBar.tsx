import { Button, Group, SegmentedControl, Text, Tooltip } from '@mantine/core';
import { Check, Copy, Download, Layers, LayoutGrid, List } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { AccountOverview, Folder, Platform } from '../types';
import {
  copyTextToClipboard,
  triggerCsvDownload,
} from '../utils/browserActions';
import {
  buildAccountsCsv,
  buildSummaryClipboardText,
  sanitizeExportFilename,
} from '../utils/export';
import {
  formatNumber,
  formatSignedDelta,
  PLATFORM_HEX,
  PLATFORM_LABELS,
} from '../utils/format';
import type { ViewMode } from './DashboardHeader';

export interface GlobalStatsBarProps {
  sectionTitle: string;
  periodLabelUk?: string | null;
  accounts: readonly AccountOverview[];
  platformAccounts?: readonly AccountOverview[];
  selectedPlatform?: Platform | 'all';
  onSelectPlatform?: (platform: Platform | 'all') => void;
  folders: readonly Folder[];
  totalViews: number;
  videoCount: number;
  averageViews: number;
  accountCount: number;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  canMergeProjects: boolean;
  onOpenMergeModal: () => void;
}

interface PlatformShareItem {
  platform: Platform;
  label: string;
  color: string;
  views: number;
  percent: number;
}

const PLATFORM_ORDER: readonly Platform[] = [
  'youtube',
  'tiktok',
  'instagram',
  'facebook',
];

export function GlobalStatsBar({
  sectionTitle,
  periodLabelUk,
  accounts,
  platformAccounts,
  selectedPlatform = 'all',
  onSelectPlatform,
  folders,
  totalViews,
  videoCount,
  averageViews,
  accountCount,
  viewMode,
  onChangeViewMode,
  canMergeProjects,
  onOpenMergeModal,
}: GlobalStatsBarProps) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [liveMessage, setLiveMessage] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAnnouncementRef = useRef('');

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const realTotalDelta = useMemo(() => {
    let delta = 0;
    for (const item of accounts) {
      if (item.diff) {
        delta += item.diff.totalViewsDelta;
      }
    }
    return delta;
  }, [accounts]);

  const platformShares = useMemo<readonly PlatformShareItem[]>(() => {
    const sourceAccounts = platformAccounts ?? accounts;
    const viewsByPlatform: Record<Platform, number> = {
      youtube: 0,
      tiktok: 0,
      instagram: 0,
      facebook: 0,
    };
    const countByPlatform: Record<Platform, number> = {
      youtube: 0,
      tiktok: 0,
      instagram: 0,
      facebook: 0,
    };

    let sourceTotalViews = 0;
    for (const item of sourceAccounts) {
      countByPlatform[item.account.platform] += 1;
      if (item.latestSnapshot) {
        viewsByPlatform[item.account.platform] += item.latestSnapshot.totalViews;
        sourceTotalViews += item.latestSnapshot.totalViews;
      }
    }

    const activePlatforms = PLATFORM_ORDER.filter((p) =>
      sourceTotalViews > 0 ? viewsByPlatform[p] > 0 : countByPlatform[p] > 0,
    );

    return activePlatforms.map((platform) => {
      const views = viewsByPlatform[platform];
      const percent =
        sourceTotalViews > 0
          ? Math.round((views / sourceTotalViews) * 100)
          : Math.round(
              (countByPlatform[platform] / Math.max(sourceAccounts.length, 1)) * 100,
            );
      return {
        platform,
        label: PLATFORM_LABELS[platform],
        color: PLATFORM_HEX[platform],
        views,
        percent,
      };
    });
  }, [platformAccounts, accounts]);

  const scopedTitle = periodLabelUk
    ? `${sectionTitle} · ${periodLabelUk}`
    : sectionTitle;

  const handleCopySummary = async (): Promise<void> => {
    const text = buildSummaryClipboardText({
      sectionTitle: scopedTitle,
      accounts,
      totalViews,
      videoCount,
      averageViews,
    });
    const ok = await copyTextToClipboard(text);

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    setCopyState(ok ? 'copied' : 'failed');

    let nextAnnouncement = ok
      ? 'Підсумок скопійовано в буфер обміну'
      : 'Не вдалося скопіювати підсумок';
    if (nextAnnouncement === lastAnnouncementRef.current) {
      nextAnnouncement += '\u00A0';
    }
    lastAnnouncementRef.current = nextAnnouncement;
    setLiveMessage(nextAnnouncement);

    timerRef.current = setTimeout(() => {
      setCopyState('idle');
      setLiveMessage('');
    }, 2200);
  };

  const handleExportCsv = (): void => {
    const csv = buildAccountsCsv(accounts, folders);
    const filename = `${sanitizeExportFilename(scopedTitle)}-підсумок.csv`;
    triggerCsvDownload(filename, csv);
  };

  return (
    <section className="obsidian-bento-grid" aria-label="Загальний підсумок">
      <div className="obsidian-bento-card">
        <Group justify="space-between" align="center" gap="xs">
          <Text size="xs" c="dimmed" fw={500}>
            Усього переглядів · {scopedTitle}
          </Text>
          {realTotalDelta !== 0 && (
            <span
              className="obsidian-delta-pill tabular-nums"
              style={
                realTotalDelta < 0
                  ? {
                      backgroundColor: 'rgba(239, 68, 68, 0.14)',
                      color: '#f87171',
                    }
                  : undefined
              }
            >
              {formatSignedDelta(realTotalDelta)} приріст
            </span>
          )}
        </Group>

        <Group gap="md" align="baseline" wrap="wrap">
          <Text fw={700} fz={32} lh={1.1} className="tabular-nums">
            {formatNumber(totalViews)}
          </Text>
          <Text size="xs" c="dimmed" className="tabular-nums">
            {formatNumber(videoCount)} відео · у середньому {formatNumber(averageViews)} на відео
          </Text>
        </Group>

        {platformShares.length > 0 && (
          <div>
            <div className="obsidian-platform-bar" aria-hidden="true">
              {platformShares.map((item) => (
                <div
                  key={item.platform}
                  className="obsidian-platform-segment"
                  style={{
                    width: `${String(Math.max(item.percent, 4))}%`,
                    backgroundColor: item.color,
                  }}
                />
              ))}
            </div>

            <Group gap={onSelectPlatform && platformShares.length > 1 ? 6 : 'md'} mt={8} wrap="wrap">
              {platformShares.map((item) => {
                const isInteractive = Boolean(onSelectPlatform) && platformShares.length > 1;
                const isActive = selectedPlatform === item.platform;
                const content = (
                  <>
                    <span
                      className="color-dot"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <Text size="xs" c={isActive ? undefined : 'dimmed'} fw={isActive ? 600 : 400} className="tabular-nums">
                      {item.label} {item.percent}%
                      {item.views > 0 ? ` (${formatNumber(item.views)})` : ''}
                    </Text>
                  </>
                );

                return isInteractive ? (
                  <button
                    key={item.platform}
                    type="button"
                    className={`obsidian-platform-legend-btn ${isActive ? 'is-active' : ''}`}
                    aria-pressed={isActive}
                    onClick={() => onSelectPlatform?.(isActive ? 'all' : item.platform)}
                  >
                    {content}
                  </button>
                ) : (
                  <Group key={item.platform} gap={6} wrap="nowrap">
                    {content}
                  </Group>
                );
              })}
            </Group>
          </div>
        )}
      </div>

      <div className="obsidian-bento-card">
        <Group justify="space-between" align="center" gap="xs">
          <Text size="xs" c="dimmed" fw={500}>
            Вигляд
          </Text>
          <SegmentedControl
            size="xs"
            radius="md"
            value={viewMode}
            onChange={(val) => onChangeViewMode(val as ViewMode)}
            data={[
              {
                value: 'table',
                label: (
                  <Group gap={5} wrap="nowrap">
                    <List size={13} />
                    <span>Список</span>
                  </Group>
                ),
              },
              {
                value: 'cards',
                label: (
                  <Group gap={5} wrap="nowrap">
                    <LayoutGrid size={13} />
                    <span>Картки</span>
                  </Group>
                ),
              },
            ]}
          />
        </Group>

        <Group justify="space-between" align="flex-end" gap="xs" wrap="wrap">
          <div>
            <Text fw={700} fz={28} lh={1.15} className="tabular-nums">
              {formatNumber(accountCount)}
            </Text>
            <Text size="xs" c="dimmed" mt={3}>
              {accountCount === 1
                ? 'активна сторінка'
                : 'активних сторінок'}
            </Text>
          </div>

          <Group gap={6} wrap="wrap" justify="flex-end">
            {canMergeProjects && (
              <Tooltip label="Об’єднати сторінки у спільний проєкт">
                <Button
                  type="button"
                  variant="subtle"
                  color="gray"
                  size="compact-xs"
                  leftSection={<Layers size={13} aria-hidden="true" />}
                  onClick={onOpenMergeModal}
                >
                  Проєкти
                </Button>
              </Tooltip>
            )}

            <span>
              <Tooltip label="Скопіювати текстовий звіт у буфер обміну">
                <Button
                  type="button"
                  variant="subtle"
                  color={copyState === 'copied' ? 'teal' : copyState === 'failed' ? 'red' : 'gray'}
                  size="compact-xs"
                  data-copied={copyState === 'copied' ? '' : undefined}
                  data-failed={copyState === 'failed' ? '' : undefined}
                  leftSection={
                    copyState === 'copied' ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )
                  }
                  onClick={() => void handleCopySummary()}
                >
                  {copyState === 'copied'
                    ? 'Скопійовано'
                    : copyState === 'failed'
                      ? 'Помилка'
                      : 'Звіт'}
                </Button>
              </Tooltip>
              <span role="status" className="visually-hidden">
                {liveMessage}
              </span>
            </span>

            <Tooltip label="Завантажити таблицю у форматі CSV (Excel)">
              <Button
                type="button"
                variant="subtle"
                color="gray"
                size="compact-xs"
                leftSection={<Download size={13} aria-hidden="true" />}
                onClick={handleExportCsv}
              >
                CSV
              </Button>
            </Tooltip>
          </Group>
        </Group>
      </div>
    </section>
  );
}
