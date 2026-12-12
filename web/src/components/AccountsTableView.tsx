import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Menu,
  Stack,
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
import { useMemo } from 'react';

import type { Account, AccountOverview, Folder } from '../types';
import {
  formatDateTime,
  formatNumber,
  formatSignedDelta,
  PLATFORM_HEX,
  PLATFORM_LABELS,
  PLATFORM_SHORT_CODES,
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
  const { totalScopeViews, maxScopeViews } = useMemo(() => {
    let sum = 0;
    let max = 0;
    for (const item of accounts) {
      const views = item.latestSnapshot?.totalViews ?? 0;
      sum += views;
      if (views > max) {
        max = views;
      }
    }
    return { totalScopeViews: sum, maxScopeViews: max };
  }, [accounts]);

  const showShareBar = accounts.length >= 2 && maxScopeViews > 0;

  return (
    <Stack gap={10}>
      {accounts.map(({ account, latestSnapshot, diff }) => {
        const folder =
          account.folderId !== null
            ? folders.find((f) => f.id === account.folderId) ?? null
            : null;
        const isScanning = scanningIds.has(account.id);
        const notice = notices[account.id];
        const isToolMissing = notice?.code === 'TOOL_MISSING';
        const platformHex = PLATFORM_HEX[account.platform];

        const views = latestSnapshot?.totalViews ?? 0;
        const relativeBarWidth =
          maxScopeViews > 0 ? Math.max(Math.round((views / maxScopeViews) * 100), 4) : 0;
        const sharePercent =
          totalScopeViews > 0 ? Math.round((views / totalScopeViews) * 100) : 0;

        return (
          <article key={account.id} className="obsidian-account-row">
            <div className="obsidian-account-row-inner">
              {/* Left: Platform Badge + Account Title & Meta */}
              <Group gap={12} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                <span
                  className="obsidian-platform-badge"
                  aria-hidden="true"
                  style={{
                    backgroundColor: `${platformHex}1a`,
                    borderColor: `${platformHex}38`,
                    color: platformHex,
                  }}
                >
                  {PLATFORM_SHORT_CODES[account.platform]}
                </span>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <h3 style={{ margin: 0, fontSize: '0.95rem', lineHeight: 1.3 }}>
                    <button
                      type="button"
                      className="card-primary-trigger"
                      onClick={() => onOpenDetails(account)}
                    >
                      {account.name}
                    </button>
                  </h3>

                  <Group gap={6} mt={3} wrap="wrap">
                    <Text size="xs" c="dimmed">
                      {PLATFORM_LABELS[account.platform]}
                    </Text>

                    {showFolderColumn && folder && (
                      <>
                        <Text size="xs" c="dimmed" aria-hidden="true">
                          ·
                        </Text>
                        <Group gap={5} wrap="nowrap">
                          <span
                            className="color-dot"
                            style={{
                              width: 6,
                              height: 6,
                              backgroundColor: `var(--mantine-color-${folder.color}-6)`,
                            }}
                          />
                          <Text size="xs" c="dimmed" fw={500}>
                            {folder.name}
                          </Text>
                        </Group>
                      </>
                    )}

                    {latestSnapshot && (
                      <>
                        <Text size="xs" c="dimmed" aria-hidden="true">
                          ·
                        </Text>
                        <Text size="xs" c="dimmed" className="tabular-nums">
                          {formatNumber(latestSnapshot.videoCount)} відео
                        </Text>
                      </>
                    )}

                    <Text size="xs" c="dimmed" visibleFrom="sm" aria-hidden="true">
                      ·
                    </Text>
                    <Text size="xs" c="dimmed" visibleFrom="sm">
                      {latestSnapshot
                        ? formatDateTime(latestSnapshot.scannedAt)
                        : 'Ще не рахували'}
                    </Text>
                  </Group>
                </div>
              </Group>

              {/* Center (Container-responsive): Real Average & Real Share Bar */}
              {latestSnapshot && (
                <div className="obsidian-row-share">
                  <Text size="xs" c="dimmed" className="tabular-nums">
                    ~{formatNumber(latestSnapshot.averageViews)} / відео
                    {showShareBar ? ` · ${String(sharePercent)}%` : ''}
                  </Text>
                  {showShareBar && (
                    <div className="obsidian-share-track" aria-hidden="true">
                      <div
                        className="obsidian-share-fill"
                        style={{
                          width: `${String(relativeBarWidth)}%`,
                          backgroundColor: platformHex,
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Right: Hero Views + Real Delta + Independent Controls */}
              <Group gap={10} wrap="nowrap" style={{ flexShrink: 0 }}>
                <div style={{ textAlign: 'right', minWidth: 88 }} className="tabular-nums">
                  {latestSnapshot ? (
                    <>
                      <Text fw={700} fz={17} lh={1.2}>
                        {formatNumber(latestSnapshot.totalViews)}
                      </Text>
                      {diff && diff.totalViewsDelta !== 0 ? (
                        <Text
                          size="xs"
                          fw={600}
                          style={{
                            color:
                              diff.totalViewsDelta > 0
                                ? 'var(--obsidian-positive)'
                                : '#f87171',
                          }}
                        >
                          {formatSignedDelta(diff.totalViewsDelta)}
                        </Text>
                      ) : (
                        <Text size="xs" c="dimmed">
                          переглядів
                        </Text>
                      )}
                    </>
                  ) : (
                    <Text size="xs" c="dimmed">
                      {isScanning ? 'Рахуємо...' : '—'}
                    </Text>
                  )}
                </div>

                <Group gap={4} wrap="nowrap">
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
              </Group>
            </div>

            {notice && (
              <Alert
                mt="sm"
                color="orange"
                variant="light"
                p="xs"
                radius="md"
                icon={<AlertCircle size={15} />}
              >
                <Group justify="space-between" align="center" gap="sm" wrap="wrap">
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
            )}
          </article>
        );
      })}
    </Stack>
  );
}
