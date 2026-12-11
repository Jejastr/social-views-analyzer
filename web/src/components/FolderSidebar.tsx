import {
  ActionIcon,
  Badge,
  Button,
  Divider,
  Group,
  Menu,
  NavLink,
  ScrollArea,
  Stack,
  Text,
  ThemeIcon,
} from '@mantine/core';
import {
  Folder as FolderIcon,
  FolderPlus,
  Inbox,
  Layers,
  MoreHorizontal,
  Pencil,
  Trash2,
} from 'lucide-react';

import type { Folder, FolderSummary } from '../types';
import { formatNumber } from '../utils/format';

export type ActiveFolderFilter =
  | { kind: 'all' }
  | { kind: 'unassigned' }
  | { kind: 'folder'; folderId: number };

export interface FolderSidebarProps {
  activeFilter: ActiveFolderFilter;
  onSelectFilter: (filter: ActiveFolderFilter) => void;
  folders: readonly FolderSummary[];
  totalAccountsCount: number;
  unassignedAccountsCount: number;
  onCreateFolder: () => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (folder: Folder) => void;
}

export function FolderSidebar({
  activeFilter,
  onSelectFilter,
  folders,
  totalAccountsCount,
  unassignedAccountsCount,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
}: FolderSidebarProps) {
  return (
    <Stack h="100%" gap={0} justify="space-between">
      <ScrollArea flex={1} p="sm">
        <Stack gap={4}>
          <NavLink
            active={activeFilter.kind === 'all'}
            onClick={() => onSelectFilter({ kind: 'all' })}
            label="Усі сторінки"
            leftSection={<Layers size={17} />}
            rightSection={
              <Badge size="sm" variant="light" color="gray" circle={false}>
                {totalAccountsCount}
              </Badge>
            }
            styles={{ root: { borderRadius: 'var(--mantine-radius-md)' } }}
          />

          <NavLink
            active={activeFilter.kind === 'unassigned'}
            onClick={() => onSelectFilter({ kind: 'unassigned' })}
            label="Без папки"
            leftSection={<Inbox size={17} />}
            rightSection={
              <Badge size="sm" variant="light" color="gray">
                {unassignedAccountsCount}
              </Badge>
            }
            styles={{ root: { borderRadius: 'var(--mantine-radius-md)' } }}
          />

          <Divider my="sm" />

          <Group justify="space-between" px="xs" mb={4}>
            <Text size="xs" fw={700} tt="uppercase" c="dimmed">
              Папки та ГЕО
            </Text>
            <ActionIcon
              variant="subtle"
              size="sm"
              onClick={onCreateFolder}
              title="Створити нову папку або ГЕО"
              aria-label="Створити нову папку"
            >
              <FolderPlus size={15} />
            </ActionIcon>
          </Group>

          {folders.length === 0 ? (
            <Text size="xs" c="dimmed" px="xs" py="xs">
              Створіть папки (наприклад: Україна, США, Польща), щоб групувати сторінки та
              бачити окрему суму переглядів по кожному напрямку.
            </Text>
          ) : (
            folders.map(({ folder, accountCount, totalViews }) => {
              const isSelected =
                activeFilter.kind === 'folder' && activeFilter.folderId === folder.id;

              return (
                <Group
                  key={folder.id}
                  gap={4}
                  wrap="nowrap"
                  style={{ position: 'relative' }}
                >
                  <NavLink
                    active={isSelected}
                    onClick={() =>
                      onSelectFilter({ kind: 'folder', folderId: folder.id })
                    }
                    label={
                      <Text size="sm" fw={isSelected ? 600 : 500} truncate>
                        {folder.name}
                      </Text>
                    }
                    description={
                      totalViews > 0
                        ? `${formatNumber(totalViews)} переглядів`
                        : '0 переглядів'
                    }
                    leftSection={
                      <ThemeIcon
                        size={26}
                        radius="sm"
                        variant="light"
                        color={folder.color}
                      >
                        <FolderIcon size={15} />
                      </ThemeIcon>
                    }
                    rightSection={
                      <Badge size="xs" variant="light" color={folder.color}>
                        {accountCount}
                      </Badge>
                    }
                    styles={{
                      root: {
                        borderRadius: 'var(--mantine-radius-md)',
                        flex: 1,
                        minWidth: 0,
                      },
                    }}
                  />

                  <Menu position="bottom-end" withinPortal shadow="md" width={190}>
                    <Menu.Target>
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        size="sm"
                        aria-label={`Дії з папкою ${folder.name}`}
                      >
                        <MoreHorizontal size={15} />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item
                        leftSection={<Pencil size={14} />}
                        onClick={() => onEditFolder(folder)}
                      >
                        Перейменувати
                      </Menu.Item>
                      <Menu.Item
                        color="red"
                        leftSection={<Trash2 size={14} />}
                        onClick={() => onDeleteFolder(folder)}
                      >
                        Видалити папку
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </Group>
              );
            })
          )}
        </Stack>
      </ScrollArea>

      <div
        style={{
          padding: 'var(--mantine-spacing-sm)',
          borderTop: '1px solid var(--mantine-color-default-border)',
        }}
      >
        <Button
          variant="light"
          fullWidth
          size="xs"
          leftSection={<FolderPlus size={15} />}
          onClick={onCreateFolder}
        >
          Створити папку / ГЕО
        </Button>
      </div>
    </Stack>
  );
}
