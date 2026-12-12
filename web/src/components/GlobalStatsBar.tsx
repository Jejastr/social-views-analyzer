import { Paper, Text } from '@mantine/core';

import { formatNumber } from '../utils/format';

export interface GlobalStatsBarProps {
  totalViews: number;
  videoCount: number;
  averageViews: number;
  accountCount: number;
}

export function GlobalStatsBar({
  totalViews,
  videoCount,
  averageViews,
  accountCount,
}: GlobalStatsBarProps) {
  return (
    <Paper withBorder radius="md" style={{ overflow: 'hidden' }}>
      <div className="summary-strip">
        <div className="summary-cell">
          <Text size="xs" c="dimmed" fw={500}>
            Усього переглядів
          </Text>
          <Text fw={700} fz={26} lh={1.2} mt={4} className="tabular-nums">
            {formatNumber(totalViews)}
          </Text>
        </div>

        <div className="summary-cell">
          <Text size="xs" c="dimmed" fw={500}>
            Відео
          </Text>
          <Text fw={600} fz={21} lh={1.3} mt={6} className="tabular-nums">
            {formatNumber(videoCount)}
          </Text>
        </div>

        <div className="summary-cell">
          <Text size="xs" c="dimmed" fw={500}>
            У середньому на відео
          </Text>
          <Text fw={600} fz={21} lh={1.3} mt={6} className="tabular-nums">
            {formatNumber(averageViews)}
          </Text>
        </div>

        <div className="summary-cell">
          <Text size="xs" c="dimmed" fw={500}>
            Сторінок
          </Text>
          <Text fw={600} fz={21} lh={1.3} mt={6} className="tabular-nums">
            {formatNumber(accountCount)}
          </Text>
        </div>
      </div>
    </Paper>
  );
}
