import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Menu,
  Paper,
  Table,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  Check,
  ClipboardPaste,
  ExternalLink,
  Folder as FolderIcon,
  Inbox,
  ListVideo,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';

import type { Account, AccountOverview, Folder } from '../types';
import {
  formatDateTime,
  formatNumber,
  formatSignedDelta,
  PLATFORM_COLORS,
  PLATFORM_LABELS,
} from '../utils/format';

export interface AccountsTableViewProps {
  accounts: readonly AccountOverview[];
  folders: readonly Folder[];
  scanningIds: ReadonlySet<number>;
  onAutoScan: (account: Account) => void;
  onOpenDetails: (account: Account) => void;
  onMoveToFolder: (account: Account, folderId: number | null) => void;
  onOpenFallback: (account: Account) => void;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
}

export function AccountsTableView({
  accounts,
  folders,
  scanningIds,
  onAutoScan,
  onOpenDetails,
  onMoveToFolder,
  onOpenFallback,
  onEdit,
  onDelete,
}: AccountsTableViewProps) {
  return (
    <Paper withBorder radius="md" style={{ overflow: 'hidden' }}>
      <Table.ScrollContainer minWidth={780}>
        <Table highlightOnHover verticalSpacing="sm" horizontalSpacing="md">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Сторінка</Table.Th>
              <Table.Th>Соцмережа</Table.Th>
              <Table.Th>Папка / ГЕО</Table.Th>
              <Table.Th ta="right">Усього переглядів</Table.Th>
              <Table.Th ta="right">Відео</Table.Th>
              <Table.Th ta="right">У середньому</Table.Th>
              <Table.Th>Оновлено</Table.Th>
              <Table.Th ta="right">Дії</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {accounts.map(({ account, latestSnapshot, diff }) => {
              const folder =
                account.folderId !== null
                  ? folders.find((f) => f.id === account.folderId) ?? null
                  : null;
              const isScanning = scanningIds.has(account.id);
              const fullUrl = /^https?:\/\//i.test(account.url)
                ? account.url
                : `https://${account.url}`;

              return (
                <Table.Tr key={account.id}>
                  <Table.Td style={{ maxWidth: 250 }}>
                    <Text fw={600} size="sm" truncate>
                      {account.name}
                    </Text>
                    <a
                      href={fullUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="truncate-link"
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {account.url}
                      </span>
                      <ExternalLink size={11} style={{ flexShrink: 0 }} />
                    </a>
                  </Table.Td>

                  <Table.Td>
                    <Badge
                      size="sm"
                      variant="light"
                      color={PLATFORM_COLORS[account.platform]}
                    >
                      {PLATFORM_LABELS[account.platform]}
                    </Badge>
                  </Table.Td>

                  <Table.Td>
                    {folder ? (
                      <Badge size="sm" variant="dot" color={folder.color}>
                        {folder.name}
                      </Badge>
                    ) : (
                      <Text size="xs" c="dimmed">
                        Без папки
                      </Text>
                    )}
                  </Table.Td>

                  <Table.Td ta="right" className="tabular-nums">
                    {latestSnapshot ? (
                      <Group gap={6} justify="flex-end" wrap="nowrap">
                        <Text fw={700} size="sm">
                          {formatNumber(latestSnapshot.totalViews)}
                        </Text>
                        {diff && diff.totalViewsDelta !== 0 && (
                          <Badge
                            size="xs"
                            variant="light"
                            color={diff.totalViewsDelta > 0 ? 'teal' : 'red'}
                          >
                            {formatSignedDelta(diff.totalViewsDelta)}
                          </Badge>
                        )}
                      </Group>
                    ) : (
                      <Text size="xs" c="dimmed">
                        —
                      </Text>
                    )}
                  </Table.Td>

                  <Table.Td ta="right" className="tabular-nums">
                    <Text size="sm">
                      {latestSnapshot ? formatNumber(latestSnapshot.videoCount) : '—'}
                    </Text>
                  </Table.Td>

                  <Table.Td ta="right" className="tabular-nums">
                    <Text size="sm">
                      {latestSnapshot ? formatNumber(latestSnapshot.averageViews) : '—'}
                    </Text>
                  </Table.Td>

                  <Table.Td>
                    <Text size="xs" c="dimmed">
                      {latestSnapshot
                        ? formatDateTime(latestSnapshot.scannedAt)
                        : 'Ще не рахували'}
                    </Text>
                  </Table.Td>

                  <Table.Td>
                    <Group gap={6} justify="flex-end" wrap="nowrap">
                      {latestSnapshot && (
                        <Button
                          variant="light"
                          size="compact-xs"
                          leftSection={<ListVideo size={13} />}
                          onClick={() => onOpenDetails(account)}
                        >
                          Відео ({latestSnapshot.videoCount})
                        </Button>
                      )}

                      <Tooltip label="Перерахувати перегляди">
                        <ActionIcon
                          variant="default"
                          size="md"
                          loading={isScanning}
                          onClick={() => onAutoScan(account)}
                          aria-label={`Перерахувати ${account.name}`}
                        >
                          <RefreshCw size={14} />
                        </ActionIcon>
                      </Tooltip>

                      <Menu position="bottom-end" withinPortal shadow="md" width={220}>
                        <Menu.Target>
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            aria-label={`Дії для ${account.name}`}
                          >
                            <MoreHorizontal size={16} />
                          </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Label>Перемістити в папку</Menu.Label>
                          <Menu.Item
                            leftSection={<Inbox size={14} />}
                            rightSection={
                              account.folderId === null ? <Check size={14} /> : null
                            }
                            onClick={() => onMoveToFolder(account, null)}
                          >
                            Без папки
                          </Menu.Item>
                          {folders.map((f) => (
                            <Menu.Item
                              key={f.id}
                              leftSection={<FolderIcon size={14} />}
                              rightSection={
                                account.folderId === f.id ? <Check size={14} /> : null
                              }
                              onClick={() => onMoveToFolder(account, f.id)}
                            >
                              {f.name}
                            </Menu.Item>
                          ))}
                          <Menu.Divider />
                          <Menu.Item
                            leftSection={<Pencil size={14} />}
                            onClick={() => onEdit(account)}
                          >
                            Змінити назву або посилання
                          </Menu.Item>
                          <Menu.Item
                            leftSection={<ClipboardPaste size={14} />}
                            onClick={() => onOpenFallback(account)}
                          >
                            Порахувати зі скопійованої сторінки
                          </Menu.Item>
                          <Menu.Item
                            color="red"
                            leftSection={<Trash2 size={14} />}
                            onClick={() => onDelete(account)}
                          >
                            Видалити зі списку
                          </Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Paper>
  );
}
