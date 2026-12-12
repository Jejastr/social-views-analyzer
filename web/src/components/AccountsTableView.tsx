import {
  ActionIcon,
  Alert,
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
  AlertCircle,
  Check,
  ChevronRight,
  ClipboardPaste,
  Download,
  Inbox,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Fragment } from 'react';

import type { Account, AccountOverview, Folder } from '../types';
import {
  formatDateTime,
  formatNumber,
  formatSignedDelta,
  PLATFORM_COLORS,
  PLATFORM_LABELS,
} from '../utils/format';
import type { CardFallbackNotice } from './AccountCard';

export interface AccountsTableViewProps {
  accounts: readonly AccountOverview[];
  folders: readonly Folder[];
  showFolderColumn: boolean;
  scanningIds: ReadonlySet<number>;
  isInstallingYtDlp: boolean;
  notices: Readonly<Record<number, CardFallbackNotice>>;
  onAutoScan: (account: Account) => void;
  onInstallYtDlpAndScan: (account: Account) => void;
  onOpenDetails: (account: Account) => void;
  onMoveToFolder: (account: Account, folderId: number | null) => void;
  onOpenFallback: (account: Account) => void;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
}

export function AccountsTableView({
  accounts,
  folders,
  showFolderColumn,
  scanningIds,
  isInstallingYtDlp,
  notices,
  onAutoScan,
  onInstallYtDlpAndScan,
  onOpenDetails,
  onMoveToFolder,
  onOpenFallback,
  onEdit,
  onDelete,
}: AccountsTableViewProps) {
  return (
    <Paper withBorder radius="md" style={{ overflow: 'hidden' }}>
      <Table.ScrollContainer minWidth={680}>
        <Table verticalSpacing="sm" horizontalSpacing="md">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Сторінка</Table.Th>
              {showFolderColumn && <Table.Th>Папка / ГЕО</Table.Th>}
              <Table.Th ta="right">Перегляди</Table.Th>
              <Table.Th ta="right">Відео</Table.Th>
              <Table.Th ta="right">У середньому</Table.Th>
              <Table.Th>Оновлено</Table.Th>
              <Table.Th w={96} />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {accounts.map(({ account, latestSnapshot, diff }) => {
              const folder =
                account.folderId !== null
                  ? folders.find((f) => f.id === account.folderId) ?? null
                  : null;
              const isScanning = scanningIds.has(account.id);
              const notice = notices[account.id];
              const isToolMissing = notice?.code === 'TOOL_MISSING';

              return (
                <Fragment key={account.id}>
                  <Table.Tr className="native-list-row">
                    <Table.Td style={{ maxWidth: 300 }}>
                      <Group gap={8} wrap="nowrap">
                        <span
                          className="color-dot"
                          title={PLATFORM_LABELS[account.platform]}
                          style={{
                            backgroundColor: `var(--mantine-color-${PLATFORM_COLORS[account.platform]}-6)`,
                          }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <Text size="sm" truncate>
                            <button
                              type="button"
                              className="card-primary-trigger"
                              onClick={() => onOpenDetails(account)}
                            >
                              {account.name}
                            </button>
                          </Text>
                          <Text size="xs" c="dimmed" truncate>
                            {PLATFORM_LABELS[account.platform]}
                          </Text>
                        </div>
                      </Group>
                    </Table.Td>

                    {showFolderColumn && (
                      <Table.Td>
                        {folder ? (
                          <Group gap={6} wrap="nowrap">
                            <span
                              className="color-dot"
                              style={{
                                backgroundColor: `var(--mantine-color-${folder.color}-6)`,
                              }}
                            />
                            <Text size="xs" fw={500}>
                              {folder.name}
                            </Text>
                          </Group>
                        ) : (
                          <Text size="xs" c="dimmed">
                            —
                          </Text>
                        )}
                      </Table.Td>
                    )}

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
                          {isScanning ? 'Рахуємо...' : '—'}
                        </Text>
                      )}
                    </Table.Td>

                    <Table.Td ta="right" className="tabular-nums">
                      <Text size="sm">
                        {latestSnapshot ? formatNumber(latestSnapshot.videoCount) : '—'}
                      </Text>
                    </Table.Td>

                    <Table.Td ta="right" className="tabular-nums">
                      <Text size="sm" c="dimmed">
                        {latestSnapshot
                          ? formatNumber(latestSnapshot.averageViews)
                          : '—'}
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
                      <Group gap={4} justify="flex-end" wrap="nowrap">
                        <Tooltip label="Перерахувати перегляди">
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="sm"
                            loading={isScanning}
                            disabled={isInstallingYtDlp}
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
                              size="sm"
                              aria-label={`Дії для ${account.name}`}
                            >
                              <MoreHorizontal size={15} />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            <Menu.Label>Папка / ГЕО</Menu.Label>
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
                                leftSection={
                                  <span
                                    className="color-dot"
                                    style={{
                                      backgroundColor: `var(--mantine-color-${f.color}-6)`,
                                    }}
                                  />
                                }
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

                        <ChevronRight
                          size={15}
                          opacity={0.35}
                          aria-hidden="true"
                          style={{ marginInlineStart: 2 }}
                        />
                      </Group>
                    </Table.Td>
                  </Table.Tr>

                  {notice && (
                    <Table.Tr>
                      <Table.Td colSpan={showFolderColumn ? 7 : 6} pt={0}>
                        <Alert
                          color="orange"
                          variant="light"
                          p="xs"
                          icon={<AlertCircle size={15} />}
                        >
                          <Group justify="space-between" align="center" gap="sm">
                            <Text size="xs">{notice.message}</Text>
                            {isToolMissing ? (
                              <Button
                                size="compact-xs"
                                leftSection={<Download size={13} />}
                                loading={isInstallingYtDlp}
                                onClick={() => onInstallYtDlpAndScan(account)}
                              >
                                Увімкнути автопідрахунок
                              </Button>
                            ) : (
                              notice.fallbackRecommended && (
                                <Button
                                  size="compact-xs"
                                  variant="default"
                                  leftSection={<ClipboardPaste size={13} />}
                                  onClick={() => onOpenFallback(account)}
                                >
                                  Порахувати зі скопійованої сторінки
                                </Button>
                              )
                            )}
                          </Group>
                        </Alert>
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Fragment>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Paper>
  );
}
