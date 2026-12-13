import {
  ActionIcon,
  Button,
  Group,
  Menu,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  Bookmark,
  FolderPlus,
  GripVertical,
  Inbox,
  Layers,
  MoreHorizontal,
  Pencil,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import type { Folder, FolderSummary } from '../types';
import { formatCompactNumber } from '../utils/format';
import type { AppRoute } from './DashboardHeader';

export type ActiveFolderFilter =
  | { kind: 'all' }
  | { kind: 'unassigned' }
  | { kind: 'folder'; folderId: number };

export interface FolderSidebarProps {
  activeRoute: AppRoute;
  activeFilter: ActiveFolderFilter;
  onSelectFilter: (filter: ActiveFolderFilter) => void;
  folders: readonly FolderSummary[];
  totalAccountsCount: number;
  globalTotalViews: number;
  unassignedAccountsCount: number;
  onCreateFolder: () => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (folder: Folder) => void;
  onOpenBookmarkletModal: () => void;
  onOpenMetaSettings: () => void;
  collapsed: boolean;
  width: number;
  isResizing: boolean;
  onStartResize: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onResetWidth: () => void;
  onStepResize: (delta: number) => void;
  onToggleCollapsed: () => void;
}

export function FolderSidebar({
  activeRoute,
  activeFilter,
  onSelectFilter,
  folders,
  totalAccountsCount,
  globalTotalViews,
  unassignedAccountsCount,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onOpenBookmarkletModal,
  onOpenMetaSettings,
  collapsed,
  width,
  isResizing,
  onStartResize,
  onResetWidth,
  onStepResize,
  onToggleCollapsed,
}: FolderSidebarProps) {
  const isAnalyzerMode = activeRoute === 'analyzer';
  const showUnassignedItem = folders.length > 0 && unassignedAccountsCount > 0;
  const handleResizerKeyDown = (
    event: ReactKeyboardEvent<HTMLDivElement>,
  ): void => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      onStepResize(16);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onStepResize(-16);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onToggleCollapsed();
    } else if (event.key === 'Home') {
      event.preventDefault();
      onStepResize(-999);
    } else if (event.key === 'End') {
      event.preventDefault();
      onResetWidth();
    }
  };

  return (
    <div className={`obsidian-rail-outer ${collapsed ? 'is-collapsed' : ''}`}>
      <Stack className="obsidian-rail" gap={0} justify="space-between">
        <ScrollArea flex={1} mih={0} p={collapsed ? 6 : 10}>
          <Stack gap={3}>
            {collapsed ? (
              <>
                <Tooltip
                  position="right"
                  withArrow
                  label={
                    isAnalyzerMode
                      ? `Усі сторінки · ${String(totalAccountsCount)} стор.`
                      : `Усі сторінки · ${
                          globalTotalViews > 0
                            ? formatCompactNumber(globalTotalViews)
                            : String(totalAccountsCount)
                        }`
                  }
                >
                  <button
                    type="button"
                    className={`sidebar-item is-collapsed ${activeFilter.kind === 'all' ? 'is-active' : ''}`}
                    aria-label="Усі сторінки"
                    onClick={() => onSelectFilter({ kind: 'all' })}
                  >
                    <Layers size={16} style={{ flexShrink: 0 }} />
                  </button>
                </Tooltip>

                {showUnassignedItem && (
                  <Tooltip
                    position="right"
                    withArrow
                    label={`Без папки · ${String(unassignedAccountsCount)}`}
                  >
                    <button
                      type="button"
                      className={`sidebar-item is-collapsed ${activeFilter.kind === 'unassigned' ? 'is-active' : ''}`}
                      aria-label="Без папки"
                      onClick={() => onSelectFilter({ kind: 'unassigned' })}
                    >
                      <Inbox size={16} style={{ flexShrink: 0 }} />
                    </button>
                  </Tooltip>
                )}

                {folders.length > 0 && <div className="sidebar-collapsed-divider" />}

                {folders.map(({ folder, accountCount, totalViews }) => {
                  const isSelected =
                    activeFilter.kind === 'folder' &&
                    activeFilter.folderId === folder.id;
                  const monogram = folder.name.trim().slice(0, 2) || '•';
                  const countLabel = isAnalyzerMode
                    ? `${String(accountCount)} стор.`
                    : totalViews > 0
                      ? formatCompactNumber(totalViews)
                      : `${String(accountCount)} стор.`;

                  return (
                    <Tooltip
                      key={folder.id}
                      position="right"
                      withArrow
                      label={
                        isAnalyzerMode
                          ? `Аналізувати «${folder.name}» · ${countLabel}`
                          : `${folder.name} · ${countLabel}`
                      }
                    >
                      <button
                        type="button"
                        className={`sidebar-item is-collapsed ${isSelected ? 'is-active' : ''}`}
                        aria-label={folder.name}
                        onClick={() =>
                          onSelectFilter({ kind: 'folder', folderId: folder.id })
                        }
                      >
                        <span
                          className="color-dot"
                          style={{
                            backgroundColor: `var(--mantine-color-${folder.color}-6)`,
                          }}
                        />
                        <span className="sidebar-folder-monogram">{monogram}</span>
                      </button>
                    </Tooltip>
                  );
                })}
              </>
            ) : (
              <>
                {isAnalyzerMode && (
                  <div className="sidebar-analyzer-hint">
                    <Group gap={6} wrap="nowrap">
                      <Sparkles size={13} color="#fbbf24" aria-hidden="true" />
                      <Text size="xs" fw={600}>
                        Зріз аналізу
                      </Text>
                    </Group>
                    <Text size="xs" c="dimmed" lh={1.4} mt={3}>
                      Натисніть на папку — аналізатор і AI-висновки перерахуються лише по ній.
                    </Text>
                  </div>
                )}

                <button
                  type="button"
                  className={`sidebar-item ${activeFilter.kind === 'all' ? 'is-active' : ''}`}
                  onClick={() => onSelectFilter({ kind: 'all' })}
                >
                  <Layers size={15} style={{ flexShrink: 0, opacity: 0.8 }} />
                  <span
                    style={{
                      flex: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Усі сторінки
                  </span>
                  <span className="sidebar-count tabular-nums">
                    {isAnalyzerMode
                      ? `${String(totalAccountsCount)} стор.`
                      : globalTotalViews > 0
                        ? formatCompactNumber(globalTotalViews)
                        : totalAccountsCount}
                  </span>
                </button>

                {showUnassignedItem && (
                  <button
                    type="button"
                    className={`sidebar-item ${activeFilter.kind === 'unassigned' ? 'is-active' : ''}`}
                    onClick={() => onSelectFilter({ kind: 'unassigned' })}
                  >
                    <Inbox size={15} style={{ flexShrink: 0, opacity: 0.8 }} />
                    <span
                      style={{
                        flex: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Без папки
                    </span>
                    <span className="sidebar-count tabular-nums">
                      {unassignedAccountsCount}
                    </span>
                  </button>
                )}

                <Group justify="space-between" px={10} mt="md" mb={4}>
                  <Text size="xs" fw={600} c="dimmed">
                    Папки / ГЕО
                  </Text>
                  {!isAnalyzerMode && (
                    <Tooltip label="Нова папка або ГЕО">
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        size="xs"
                        onClick={onCreateFolder}
                        aria-label="Створити нову папку"
                      >
                        <FolderPlus size={14} />
                      </ActionIcon>
                    </Tooltip>
                  )}
                </Group>

                {folders.length === 0 ? (
                  <Text size="xs" c="dimmed" px={10} py={6} lh={1.45}>
                    Групуйте сторінки за країнами чи проєктами (наприклад: Україна,
                    Польща, США).
                  </Text>
                ) : (
                  folders.map(({ folder, accountCount, totalViews }) => {
                    const isSelected =
                      activeFilter.kind === 'folder' &&
                      activeFilter.folderId === folder.id;

                    return (
                      <div key={folder.id} className="sidebar-folder-wrap">
                        <button
                          type="button"
                          className={`sidebar-item ${isSelected ? 'is-active' : ''}`}
                          style={isAnalyzerMode ? undefined : { paddingInlineEnd: 30 }}
                          onClick={() =>
                            onSelectFilter({ kind: 'folder', folderId: folder.id })
                          }
                        >
                          <span
                            className="color-dot"
                            style={{
                              backgroundColor: `var(--mantine-color-${folder.color}-6)`,
                            }}
                          />
                          <span
                            style={{
                              flex: 1,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {folder.name}
                          </span>
                          <span
                            className="sidebar-count tabular-nums"
                            title={`${String(accountCount)} стор.`}
                          >
                            {isAnalyzerMode
                              ? `${String(accountCount)} стор.`
                              : totalViews > 0
                                ? formatCompactNumber(totalViews)
                                : accountCount}
                          </span>
                        </button>

                        {!isAnalyzerMode && (
                          <Menu
                            position="bottom-end"
                            withinPortal
                            shadow="md"
                            width={180}
                          >
                            <Menu.Target>
                              <ActionIcon
                                className="folder-more-btn"
                                variant="subtle"
                                color="gray"
                                size="xs"
                                style={{ position: 'absolute', insetInlineEnd: 6 }}
                                aria-label={`Меню папки ${folder.name}`}
                              >
                                <MoreHorizontal size={14} />
                              </ActionIcon>
                            </Menu.Target>
                            <Menu.Dropdown>
                              <Menu.Item
                                leftSection={<Pencil size={13} />}
                                onClick={() => onEditFolder(folder)}
                              >
                                Перейменувати
                              </Menu.Item>
                              <Menu.Item
                                color="red"
                                leftSection={<Trash2 size={13} />}
                                onClick={() => onDeleteFolder(folder)}
                              >
                                Видалити папку
                              </Menu.Item>
                            </Menu.Dropdown>
                          </Menu>
                        )}
                      </div>
                    );
                  })
                )}
              </>
            )}
          </Stack>
        </ScrollArea>

        {collapsed ? (
          <Stack gap={4} align="center" pb={10} px={4} style={{ flexShrink: 0 }}>
            {!isAnalyzerMode && (
              <>
                <Tooltip position="right" withArrow label="Нова папка / ГЕО">
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="md"
                    radius="md"
                    onClick={onCreateFolder}
                    aria-label="Нова папка або ГЕО"
                  >
                    <FolderPlus size={16} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip position="right" withArrow label="Закладка Reels (IG/FB)">
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="md"
                    radius="md"
                    onClick={onOpenBookmarkletModal}
                    aria-label="Закладка Reels (IG/FB)"
                  >
                    <Bookmark size={16} />
                  </ActionIcon>
                </Tooltip>
              </>
            )}
            <Tooltip
              position="right"
              withArrow
              label={isAnalyzerMode ? 'Налаштування AI' : 'Налаштування'}
            >
              <ActionIcon
                variant="subtle"
                color="gray"
                size="md"
                radius="md"
                onClick={onOpenMetaSettings}
                aria-label={isAnalyzerMode ? 'Налаштування AI' : 'Налаштування'}
              >
                <Settings size={16} />
              </ActionIcon>
            </Tooltip>
          </Stack>
        ) : isAnalyzerMode ? (
          <Stack gap={2} px={10} pb={10} style={{ flexShrink: 0 }}>
            <Button
              variant="subtle"
              color="gray"
              justify="flex-start"
              fullWidth
              size="xs"
              className="sidebar-footer-btn"
              title="Налаштування AI"
              leftSection={<Settings size={14} />}
              onClick={onOpenMetaSettings}
            >
              Налаштування AI
            </Button>
          </Stack>
        ) : (
          <div style={{ flexShrink: 0 }}>
            <div className="sidebar-status-pill">
              <Group gap={6} wrap="nowrap">
                <span
                  className="color-dot"
                  style={{ backgroundColor: 'var(--obsidian-positive)' }}
                  aria-hidden="true"
                />
                <Text size="xs" fw={600} truncate>
                  Дані збережено локально
                </Text>
              </Group>
              <Text size="xs" c="dimmed" mt={2} className="tabular-nums">
                {totalAccountsCount} стор. • {folders.length} пап.
              </Text>
            </div>

            <Stack gap={2} px={10} pb={10}>
              <Button
                variant="subtle"
                color="gray"
                justify="flex-start"
                fullWidth
                size="xs"
                className="sidebar-footer-btn"
                title="Нова папка / ГЕО"
                leftSection={<FolderPlus size={14} />}
                onClick={onCreateFolder}
              >
                Нова папка / ГЕО
              </Button>
              <Button
                variant="subtle"
                color="gray"
                justify="flex-start"
                fullWidth
                size="xs"
                className="sidebar-footer-btn"
                title="Закладка Reels (IG/FB)"
                leftSection={<Bookmark size={14} />}
                onClick={onOpenBookmarkletModal}
              >
                Закладка Reels (IG/FB)
              </Button>
              <Button
                variant="subtle"
                color="gray"
                justify="flex-start"
                fullWidth
                size="xs"
                className="sidebar-footer-btn"
                title="Налаштування"
                leftSection={<Settings size={14} />}
                onClick={onOpenMetaSettings}
              >
                Налаштування
              </Button>
            </Stack>
          </div>
        )}
      </Stack>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Змінити ширину бічної панелі"
        aria-valuenow={width}
        aria-valuemin={76}
        aria-valuemax={380}
        tabIndex={0}
        title={
          collapsed
            ? 'Натисніть або потягніть вправо, щоб розгорнути'
            : 'Натисніть, щоб згорнути · Потягніть, щоб змінити ширину'
        }
        className={`obsidian-rail-resizer ${isResizing ? 'is-resizing' : ''}`}
        onPointerDown={onStartResize}
        onKeyDown={handleResizerKeyDown}
      >
        <span className="obsidian-rail-handle" aria-hidden="true">
          <GripVertical size={12} strokeWidth={2.2} />
        </span>
      </div>
    </div>
  );
}
