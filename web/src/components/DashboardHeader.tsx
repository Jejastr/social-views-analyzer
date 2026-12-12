import {
  ActionIcon,
  Burger,
  Button,
  Group,
  SegmentedControl,
  Text,
  Tooltip,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import {
  BarChart3,
  LayoutGrid,
  List,
  Moon,
  RefreshCw,
  Sun,
} from 'lucide-react';

export type ViewMode = 'table' | 'cards';

export interface DashboardHeaderProps {
  navOpened: boolean;
  onToggleNav: () => void;
  sectionTitle: string;
  sectionColor?: string;
  sectionCount: number;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  onRefreshScope: () => void;
  isBusy: boolean;
  hasAccountsInScope: boolean;
}

export function DashboardHeader({
  navOpened,
  onToggleNav,
  sectionTitle,
  sectionColor,
  sectionCount,
  viewMode,
  onChangeViewMode,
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
      <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
        <Burger
          opened={navOpened}
          onClick={onToggleNav}
          hiddenFrom="sm"
          size="sm"
          aria-label="Відкрити панель папок"
        />
        <BarChart3
          size={18}
          strokeWidth={2.2}
          color="var(--mantine-color-blue-filled)"
          style={{ flexShrink: 0 }}
        />
        {sectionColor && (
          <span
            className="color-dot"
            style={{ backgroundColor: `var(--mantine-color-${sectionColor}-6)` }}
          />
        )}
        <Text fw={600} size="sm" truncate>
          {sectionTitle}
        </Text>
        <Text size="xs" c="dimmed" className="tabular-nums">
          ({sectionCount})
        </Text>
      </Group>

      <Group gap="xs" wrap="nowrap">
        <SegmentedControl
          size="xs"
          value={viewMode}
          onChange={(val) => onChangeViewMode(val as ViewMode)}
          visibleFrom="xs"
          data={[
            {
              value: 'table',
              label: (
                <Group gap={5} wrap="nowrap">
                  <List size={14} />
                  <span>Список</span>
                </Group>
              ),
            },
            {
              value: 'cards',
              label: (
                <Group gap={5} wrap="nowrap">
                  <LayoutGrid size={14} />
                  <span>Картки</span>
                </Group>
              ),
            },
          ]}
        />

        {hasAccountsInScope && (
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            leftSection={<RefreshCw size={14} />}
            onClick={onRefreshScope}
            loading={isBusy}
          >
            Оновити все
          </Button>
        )}

        <Tooltip
          label={
            computedColorScheme === 'dark' ? 'Світла тема' : 'Темна тема'
          }
        >
          <ActionIcon
            variant="subtle"
            color="gray"
            size="md"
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
