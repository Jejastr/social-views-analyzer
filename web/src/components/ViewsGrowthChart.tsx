import { Group, Text } from '@mantine/core';
import { TrendingUp } from 'lucide-react';
import { useId, useMemo, useState } from 'react';

import type { SnapshotRecord } from '../types';
import { computeGrowthChartGeometry } from '../utils/chart';
import {
  formatDateTime,
  formatNumber,
  formatSignedDelta,
} from '../utils/format';

export interface ViewsGrowthChartProps {
  snapshots: readonly SnapshotRecord[];
}

export function ViewsGrowthChart({ snapshots }: ViewsGrowthChartProps) {
  const titleId = useId();
  const gradientId = useId();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const chart = useMemo(
    () => computeGrowthChartGeometry(snapshots),
    [snapshots],
  );

  if (chart === null) {
    return (
      <div className="obsidian-growth-chart-box">
        <Group gap={8} wrap="nowrap">
          <TrendingUp
            size={15}
            style={{ color: 'var(--obsidian-muted)', flexShrink: 0 }}
            aria-hidden="true"
          />
          <Text size="xs" c="dimmed">
            Зробіть ще один підрахунок пізніше, щоб тут з’явився реальний графік
            росту переглядів.
          </Text>
        </Group>
      </div>
    );
  }

  const strokeColor = chart.netViewsDelta >= 0 ? '#34d399' : '#f87171';
  const highlightedPoint =
    (activeIndex !== null ? chart.points[activeIndex] : undefined) ??
    chart.points[chart.points.length - 1];

  return (
    <figure className="obsidian-growth-chart-box">
      <figcaption>
        <Group justify="space-between" align="flex-start" gap="xs" mb={8} wrap="wrap">
          <div>
            <Text size="xs" fw={600}>
              Динаміка переглядів за {chart.points.length} підрахунками
            </Text>
            <Text size="xs" c="dimmed">
              {formatDateTime(chart.firstScannedAt)} —{' '}
              {formatDateTime(chart.lastScannedAt)}
            </Text>
          </div>

          <Group gap={8} align="center">
            {highlightedPoint && (
              <Text size="xs" c="dimmed" className="tabular-nums">
                {formatDateTime(highlightedPoint.scannedAt)}:{' '}
                <Text component="span" fw={700} c="var(--obsidian-fg)">
                  {formatNumber(highlightedPoint.totalViews)}
                </Text>
                {highlightedPoint.deltaFromPrevious !== null &&
                  highlightedPoint.deltaFromPrevious !== 0 && (
                    <Text
                      component="span"
                      fw={600}
                      ml={5}
                      style={{
                        color:
                          highlightedPoint.deltaFromPrevious > 0
                            ? 'var(--obsidian-positive)'
                            : '#f87171',
                      }}
                    >
                      ({formatSignedDelta(highlightedPoint.deltaFromPrevious)})
                    </Text>
                  )}
              </Text>
            )}

            {chart.netViewsDelta !== 0 && (
              <span
                className="obsidian-delta-pill tabular-nums"
                style={
                  chart.netViewsDelta < 0
                    ? {
                        backgroundColor: 'rgba(239, 68, 68, 0.14)',
                        color: '#f87171',
                      }
                    : undefined
                }
              >
                {formatSignedDelta(chart.netViewsDelta)} за період
              </span>
            )}
          </Group>
        </Group>
      </figcaption>

      <svg
        viewBox={`0 0 ${String(chart.width)} ${String(chart.height)}`}
        width="100%"
        height="136"
        role="img"
        aria-labelledby={titleId}
        style={{ display: 'block', overflow: 'visible' }}
      >
        <title id={titleId}>
          Графік переглядів від {formatNumber(chart.minViews)} до{' '}
          {formatNumber(chart.maxViews)}
        </title>

        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.26" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        <line
          x1={chart.padLeft}
          y1={chart.padTop}
          x2={chart.width - chart.padRight}
          y2={chart.padTop}
          stroke="var(--obsidian-border)"
          strokeDasharray="3 3"
        />
        <line
          x1={chart.padLeft}
          y1={chart.midlineY}
          x2={chart.width - chart.padRight}
          y2={chart.midlineY}
          stroke="var(--obsidian-border)"
          strokeDasharray="3 3"
        />
        <line
          x1={chart.padLeft}
          y1={chart.baselineY}
          x2={chart.width - chart.padRight}
          y2={chart.baselineY}
          stroke="var(--obsidian-border)"
        />

        <polygon points={chart.areaPointsAttr} fill={`url(#${gradientId})`} />

        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={chart.linePointsAttr}
        />

        {chart.points.map((point, idx) => {
          const isActive =
            activeIndex === idx ||
            (activeIndex === null && idx === chart.points.length - 1);
          return (
            <circle
              key={point.snapshotId}
              className="obsidian-chart-point"
              cx={point.x}
              cy={point.y}
              r={isActive ? 4.8 : 3.4}
              fill={isActive ? strokeColor : 'var(--obsidian-card)'}
              stroke={strokeColor}
              strokeWidth={2}
              tabIndex={0}
              aria-label={`${formatDateTime(point.scannedAt)}: ${formatNumber(point.totalViews)} переглядів`}
              onMouseEnter={() => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
              onFocus={() => setActiveIndex(idx)}
              onBlur={() => setActiveIndex(null)}
            />
          );
        })}
      </svg>
    </figure>
  );
}
