import { Group, Select } from '@mantine/core';
import { ArrowUpDown } from 'lucide-react';

import type { Platform } from '../types';
import { PLATFORM_HEX, PLATFORM_LABELS } from '../utils/format';
import type { AccountSortBy } from '../utils/projects';

export interface PlatformCountChip {
  platform: Platform;
  count: number;
}

export interface ScopeFilterBarProps {
  availablePlatforms: readonly PlatformCountChip[];
  selectedPlatform: Platform | 'all';
  onSelectPlatform: (platform: Platform | 'all') => void;
  totalCountInFolder: number;
  visibleItemCount: number;
  sortBy: AccountSortBy;
  onChangeSortBy: (sort: AccountSortBy) => void;
}

export function ScopeFilterBar({
  availablePlatforms,
  selectedPlatform,
  onSelectPlatform,
  totalCountInFolder,
  visibleItemCount,
  sortBy,
  onChangeSortBy,
}: ScopeFilterBarProps) {
  const showPlatformChips = availablePlatforms.length >= 2;
  const showSortSelect = visibleItemCount >= 2;

  if (!showPlatformChips && !showSortSelect) {
    return null;
  }

  return (
    <search aria-label="Фільтр за платформами та сортування списку">
      <div className="obsidian-filter-bar">
        {showPlatformChips ? (
          <Group gap={6} wrap="wrap">
            <button
              type="button"
              className={`obsidian-filter-chip ${selectedPlatform === 'all' ? 'is-active' : ''}`}
              aria-pressed={selectedPlatform === 'all'}
              onClick={() => onSelectPlatform('all')}
            >
              <span>Усі</span>
              <span className="tabular-nums" style={{ opacity: 0.72 }}>
                {totalCountInFolder}
              </span>
            </button>

            {availablePlatforms.map(({ platform, count }) => {
              const isActive = selectedPlatform === platform;
              return (
                <button
                  key={platform}
                  type="button"
                  className={`obsidian-filter-chip ${isActive ? 'is-active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => onSelectPlatform(platform)}
                >
                  <span
                    className="color-dot"
                    style={{
                      width: 7,
                      height: 7,
                      backgroundColor: PLATFORM_HEX[platform],
                    }}
                    aria-hidden="true"
                  />
                  <span>{PLATFORM_LABELS[platform]}</span>
                  <span className="tabular-nums" style={{ opacity: 0.72 }}>
                    {count}
                  </span>
                </button>
              );
            })}
          </Group>
        ) : (
          <div />
        )}

        {showSortSelect && (
          <Select
            size="xs"
            w={210}
            radius="md"
            aria-label="Сортування сторінок"
            leftSection={<ArrowUpDown size={13} />}
            value={sortBy}
            onChange={(val) => {
              if (val === 'views' || val === 'name' || val === 'updated') {
                onChangeSortBy(val);
              }
            }}
            data={[
              { value: 'views', label: 'За переглядами' },
              { value: 'name', label: 'За назвою (А–Я)' },
              { value: 'updated', label: 'За датою оновлення' },
            ]}
          />
        )}
      </div>
    </search>
  );
}
