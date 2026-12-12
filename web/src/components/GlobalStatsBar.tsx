import { Group, SegmentedControl, Text } from '@mantine/core';
import { LayoutGrid, List } from 'lucide-react';
import { useMemo } from 'react';

import type { AccountOverview, Platform } from '../types';
import {
  formatNumber,
  formatSignedDelta,
  PLATFORM_HEX,
  PLATFORM_LABELS,
} from '../utils/format';
import type { ViewMode } from './DashboardHeader';

export interface GlobalStatsBarProps {
  sectionTitle: string;
  accounts: readonly AccountOverview[];
  totalViews: number;
  videoCount: number;
  averageViews: number;
  accountCount: number;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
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
  accounts,
  totalViews,
  videoCount,
  averageViews,
  accountCount,
  viewMode,
  onChangeViewMode,
}: GlobalStatsBarProps) {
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

    for (const item of accounts) {
      countByPlatform[item.account.platform] += 1;
      if (item.latestSnapshot) {
        viewsByPlatform[item.account.platform] += item.latestSnapshot.totalViews;
      }
    }

    const activePlatforms = PLATFORM_ORDER.filter((p) =>
      totalViews > 0 ? viewsByPlatform[p] > 0 : countByPlatform[p] > 0,
    );

    return activePlatforms.map((platform) => {
      const views = viewsByPlatform[platform];
      const percent =
        totalViews > 0
          ? Math.round((views / totalViews) * 100)
          : Math.round((countByPlatform[platform] / Math.max(accountCount, 1)) * 100);
      return {
        platform,
        label: PLATFORM_LABELS[platform],
        color: PLATFORM_HEX[platform],
        views,
        percent,
      };
    });
  }, [accounts, totalViews, accountCount]);

  return (
    <section className="obsidian-bento-grid" aria-label="Загальний підсумок">
      <div className="obsidian-bento-card">
        <Group justify="space-between" align="center" gap="xs">
          <Text size="xs" c="dimmed" fw={500}>
            Загальний обсяг · {sectionTitle}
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
            {formatNumber(videoCount)} відео · середнє {formatNumber(averageViews)}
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

            <Group gap="md" mt={8} wrap="wrap">
              {platformShares.map((item) => (
                <Group key={item.platform} gap={6} wrap="nowrap">
                  <span
                    className="color-dot"
                    style={{ backgroundColor: item.color }}
                  />
                  <Text size="xs" c="dimmed" className="tabular-nums">
                    {item.label} {item.percent}%
                  </Text>
                </Group>
              ))}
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

        <div>
          <Text fw={700} fz={28} lh={1.15} className="tabular-nums">
            {formatNumber(accountCount)}
          </Text>
          <Text size="xs" c="dimmed" mt={4}>
            {accountCount === 1
              ? 'активна сторінка у списку'
              : 'активних сторінок у списку'}
          </Text>
        </div>
      </div>
    </section>
  );
}
