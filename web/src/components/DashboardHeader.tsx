import {
  ActionIcon,
  Burger,
  Button,
  Group,
  SegmentedControl,
  Text,
  ThemeIcon,
  Tooltip,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import {
  BarChart3,
  LayoutGrid,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  TableProperties,
} from 'lucide-react';

export type ViewMode = 'cards' | 'table';

export interface DashboardHeaderProps {
  navOpened: boolean;
  onToggleNav: () => void;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  onAddAccount: () => void;
  onRefreshScope: () => void;
  isBusy: boolean;
  hasAccountsInScope: boolean;
}

export function DashboardHeader({
  navOpened,
  onToggleNav,
  viewMode,
  onChangeViewMode,
  onAddAccount,
  onRefreshScope,
  isBusy,
  hasAccountsInScope,
}: DashboardHeaderProps) {
  const { setColorScheme } = useMantineColorScheme();
  const computedColorScheme = useComputedColorScheme('dark', {
    getInitialValueInEffect: true,
  });

  const handleToggleTheme = (): void => {
    setColorScheme(computedColorScheme === 'dark' ? 'light' : 'dark');
  };

  return (
    <Group h="100%" px="md" justify="space-between" wrap="nowrap">
      <Group gap="sm" wrap="nowrap">
        <Burger
          opened={navOpened}
          onClick={onToggleNav}
          hiddenFrom="sm"
          size="sm"
          aria-label="Відкрити меню папок"
        />
        <ThemeIcon size={36} radius="md" variant="filled" color="blue">
          <BarChart3 size={20} strokeWidth={2} />
        </ThemeIcon>
        <div>
          <Text fw={700} size="md" lh={1.2}>
            Підрахунок переглядів
          </Text>
          <Text size="xs" c="dimmed" visibleFrom="md">
            TikTok • YouTube Shorts • Instagram Reels • Facebook Reels
          </Text>
        </div>
      </Group>

      <Group gap="xs" wrap="nowrap">
        <SegmentedControl
          size="xs"
          value={viewMode}
          onChange={(val) => onChangeViewMode(val as ViewMode)}
          visibleFrom="xs"
          data={[
            {
              value: 'cards',
              label: (
                <Group gap={6} wrap="nowrap">
                  <LayoutGrid size={14} />
                  <span>Картки</span>
                </Group>
              ),
            },
            {
              value: 'table',
              label: (
                <Group gap={6} wrap="nowrap">
                  <TableProperties size={14} />
                  <span>Таблиця</span>
                </Group>
              ),
            },
          ]}
        />

        {hasAccountsInScope && (
          <Button
            variant="default"
            size="xs"
            leftSection={<RefreshCw size={14} />}
            onClick={onRefreshScope}
            loading={isBusy}
          >
            Перерахувати
          </Button>
        )}

        <Button
          size="xs"
          leftSection={<Plus size={15} />}
          onClick={onAddAccount}
          disabled={isBusy}
        >
          Додати сторінку
        </Button>

        <Tooltip
          label={
            computedColorScheme === 'dark'
              ? 'Увімкнути світлу тему'
              : 'Увімкнути темну тему'
          }
        >
          <ActionIcon
            variant="default"
            size="lg"
            onClick={handleToggleTheme}
            aria-label="Перемкнути тему оформлення"
          >
            {computedColorScheme === 'dark' ? (
              <Sun size={16} />
            ) : (
              <Moon size={16} />
            )}
          </ActionIcon>
        </Tooltip>
      </Group>
    </Group>
  );
}
