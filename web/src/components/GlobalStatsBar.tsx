import { Group, Paper, SimpleGrid, Text, ThemeIcon } from '@mantine/core';
import { Eye, Film, Layers, TrendingUp } from 'lucide-react';

import { formatNumber } from '../utils/format';

export interface GlobalStatsBarProps {
  totalViews: number;
  videoCount: number;
  averageViews: number;
  accountCount: number;
  scopeLabel: string;
}

export function GlobalStatsBar({
  totalViews,
  videoCount,
  averageViews,
  accountCount,
  scopeLabel,
}: GlobalStatsBarProps) {
  const items = [
    {
      label: 'Усього переглядів',
      value: formatNumber(totalViews),
      hint: scopeLabel,
      icon: Eye,
      color: 'blue',
    },
    {
      label: 'Кількість відео',
      value: formatNumber(videoCount),
      hint: 'коротких відео у вибірці',
      icon: Film,
      color: 'violet',
    },
    {
      label: 'У середньому на відео',
      value: formatNumber(averageViews),
      hint: 'середня кількість переглядів',
      icon: TrendingUp,
      color: 'teal',
    },
    {
      label: 'Сторінок у списку',
      value: formatNumber(accountCount),
      hint: scopeLabel,
      icon: Layers,
      color: 'orange',
    },
  ] as const;

  return (
    <SimpleGrid cols={{ base: 1, xs: 2, lg: 4 }} spacing="md">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Paper key={item.label} withBorder p="md" radius="md">
            <Group justify="space-between" align="flex-start" wrap="nowrap">
              <div>
                <Text size="xs" c="dimmed" fw={600} tt="uppercase">
                  {item.label}
                </Text>
                <Text fw={700} fz={24} lh={1.25} mt={6} className="tabular-nums">
                  {item.value}
                </Text>
                <Text size="xs" c="dimmed" mt={4}>
                  {item.hint}
                </Text>
              </div>
              <ThemeIcon size={38} radius="md" variant="light" color={item.color}>
                <Icon size={20} />
              </ThemeIcon>
            </Group>
          </Paper>
        );
      })}
    </SimpleGrid>
  );
}
