import {
  ActionIcon,
  Burger,
  Button,
  Group,
  Text,
  Tooltip,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import {
  BarChart3,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type { MouseEvent } from 'react';

export type ViewMode = 'table' | 'cards';
export type AppRoute = 'dashboard' | 'analyzer';

export interface DashboardHeaderProps {
  activeRoute: AppRoute;
  onNavigateRoute: (route: AppRoute) => void;
  navOpened: boolean;
  onToggleNav: () => void;
  sidebarCollapsed: boolean;
  onToggleSidebarCollapsed: () => void;
  sectionTitle: string;
  sectionColor?: string;
  sectionCount: number;
  isAddBarOpen: boolean;
  onToggleAddBar: () => void;
  onRefreshScope: () => void;
  isBusy: boolean;
  hasAccountsInScope: boolean;
}

export function DashboardHeader({
  activeRoute,
  onNavigateRoute,
  navOpened,
  onToggleNav,
  sidebarCollapsed,
  onToggleSidebarCollapsed,
  sectionTitle,
  sectionColor,
  sectionCount,
  isAddBarOpen,
  onToggleAddBar,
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

  const handleRouteLinkClick = (
    event: MouseEvent<HTMLAnchorElement>,
    route: AppRoute,
  ): void => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    onNavigateRoute(route);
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
        <Tooltip
          label={
            sidebarCollapsed
              ? 'Розгорнути панель (Ctrl+B)'
              : 'Згорнути панель (Ctrl+B)'
          }
        >
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            visibleFrom="sm"
            onClick={onToggleSidebarCollapsed}
            aria-label={
              sidebarCollapsed ? 'Розгорнути бічну панель' : 'Згорнути бічну панель'
            }
            aria-expanded={!sidebarCollapsed}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </ActionIcon>
        </Tooltip>
        <span className="obsidian-logo-badge" aria-hidden="true">
          <BarChart3 size={16} strokeWidth={2.2} />
        </span>
        <Text fw={600} size="sm" visibleFrom="xs">
          Аналіз переглядів
        </Text>
        <Text size="xs" c="dimmed" visibleFrom="xs" aria-hidden="true">
          /
        </Text>
        {sectionColor && (
          <span
            className="color-dot"
            style={{ backgroundColor: `var(--mantine-color-${sectionColor}-6)` }}
          />
        )}
        <Text fw={500} size="sm" truncate>
          {sectionTitle}
        </Text>
        <Text size="xs" c="dimmed" className="tabular-nums">
          ({sectionCount})
        </Text>
      </Group>

      <Group gap="xs" wrap="nowrap">
        <nav className="obsidian-route-tabs" aria-label="Розділи програми">
          <a
            href="/"
            className={`obsidian-route-tab ${activeRoute === 'dashboard' ? 'is-active' : ''}`}
            aria-current={activeRoute === 'dashboard' ? 'page' : undefined}
            onClick={(e) => handleRouteLinkClick(e, 'dashboard')}
          >
            <BarChart3 size={13} aria-hidden="true" />
            <span>Перегляди</span>
          </a>
          <a
            href="/analyzer"
            title="Аналізатор зальотів та база тегів (Ctrl+клік — у новій вкладці)"
            className={`obsidian-route-tab ${activeRoute === 'analyzer' ? 'is-active' : ''}`}
            aria-current={activeRoute === 'analyzer' ? 'page' : undefined}
            onClick={(e) => handleRouteLinkClick(e, 'analyzer')}
          >
            <Sparkles size={13} aria-hidden="true" />
            <span>Аналізатор</span>
          </a>
        </nav>

        {activeRoute === 'dashboard' && (
          <>
            <button
              type="button"
              className="obsidian-header-add-btn"
              aria-expanded={isAddBarOpen}
              onClick={onToggleAddBar}
            >
              {isAddBarOpen ? (
                <X size={13} aria-hidden="true" />
              ) : (
                <Plus size={13} aria-hidden="true" />
              )}
              <span>{isAddBarOpen ? 'Сховати' : 'Додати сторінку'}</span>
            </button>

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
          </>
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
