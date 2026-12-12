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
  Inbox,
  Layers,
  MoreHorizontal,
  Pencil,
  Settings,
  Trash2,
} from 'lucide-react';

import type { Folder, FolderSummary } from '../types';
import { formatCompactNumber } from '../utils/format';

export type ActiveFolderFilter =
  | { kind: 'all' }
  | { kind: 'unassigned' }
  | { kind: 'folder'; folderId: number };

export interface FolderSidebarProps {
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
}

export function FolderSidebar({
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
}: FolderSidebarProps) {
  return (
    <div className="obsidian-rail-outer">
      <Stack className="obsidian-rail" gap={0} justify="space-between">
        <ScrollArea flex={1} p={10}>
          <Stack gap={3}>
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
                {globalTotalViews > 0
                  ? formatCompactNumber(globalTotalViews)
                  : totalAccountsCount}
              </span>
            </button>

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

            <Group justify="space-between" px={10} mt="md" mb={4}>
              <Text size="xs" fw={600} c="dimmed">
                Папки / ГЕО
              </Text>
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
                      style={{ paddingInlineEnd: 30 }}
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
                        {totalViews > 0
                          ? formatCompactNumber(totalViews)
                          : accountCount}
                      </span>
                    </button>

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
                  </div>
                );
              })
            )}
          </Stack>
        </ScrollArea>

        <div>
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
              leftSection={<Settings size={14} />}
              onClick={onOpenMetaSettings}
            >
              Налаштування Meta API
            </Button>
          </Stack>
        </div>
      </Stack>
    </div>
  );
}
