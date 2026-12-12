import {
  ActionIcon,
  Alert,
  Button,
  Collapse,
  Group,
  Menu,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  AlertCircle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Download,
  FolderKanban,
  Inbox,
  Layers,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useId, useState } from 'react';

import type { Account, Folder } from '../types';
import {
  formatCompactNumber,
  formatDateTime,
  formatNumber,
  formatSignedDelta,
  PLATFORM_HEX,
  PLATFORM_LABELS,
  PLATFORM_SHORT_CODES,
} from '../utils/format';
import type { ProjectGroupItem } from '../utils/projects';
import type { CardFallbackNotice } from './AccountCard';

export interface ProjectGroupCardProps {
  group: ProjectGroupItem;
  folders: readonly Folder[];
  existingProjects: readonly string[];
  showFolderBadge: boolean;
  scanningIds: ReadonlySet<number>;
  isInstallingYtDlp: boolean;
  notices: Readonly<Record<number, CardFallbackNotice>>;
  onScanProject: (accounts: readonly Account[]) => void;
  onAutoScan: (account: Account) => void;
  onInstallYtDlpAndScan: (account: Account) => void;
  onOpenDetails: (account: Account) => void;
  onMoveToFolder: (account: Account, folderId: number | null) => void;
  onAssignProject: (account: Account, projectName: string | null) => void;
  onOpenFallback: (account: Account) => void;
  onOpenBookmarkletModal: () => void;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
}

export function ProjectGroupCard({
  group,
  folders,
  existingProjects,
  showFolderBadge,
  scanningIds,
  isInstallingYtDlp,
  notices,
  onScanProject,
  onAutoScan,
  onInstallYtDlpAndScan,
  onOpenDetails,
  onMoveToFolder,
  onAssignProject,
  onOpenFallback,
  onOpenBookmarkletModal,
  onEdit,
  onDelete,
}: ProjectGroupCardProps) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();

  const memberAccounts = group.members.map((m) => m.account);
  const isAnyMemberScanning = group.members.some((m) =>
    scanningIds.has(m.account.id),
  );

  return (
    <article className="obsidian-project-card">
      <div className="obsidian-project-header">
        <Group justify="space-between" align="center" wrap="nowrap" gap="sm">
          <Group gap={12} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
            <span
              className="obsidian-platform-badge"
              aria-hidden="true"
              style={{
                backgroundColor: 'rgba(245, 158, 11, 0.14)',
                borderColor: 'rgba(251, 191, 36, 0.28)',
                color: '#fbbf24',
              }}
            >
              <Layers size={18} />
            </span>

            <div style={{ minWidth: 0, flex: 1 }}>
              <Group gap={8} wrap="wrap" align="baseline">
                <h3 style={{ margin: 0, fontSize: '0.98rem', lineHeight: 1.3 }}>
                  <button
                    type="button"
                    className="project-header-trigger"
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    onClick={() => setExpanded((prev) => !prev)}
                  >
                    {group.projectName}
                  </button>
                </h3>
                {group.hasAnySnapshot && (
                  <Text size="xs" c="dimmed" className="tabular-nums">
                    {formatNumber(group.videoCount)} відео · ~
                    {formatNumber(group.averageViews)} / відео
                  </Text>
                )}
              </Group>

              <Group gap={6} mt={6} wrap="wrap">
                {group.members.map(({ account, latestSnapshot }) => {
                  const hex = PLATFORM_HEX[account.platform];
                  return (
                    <button
                      key={account.id}
                      type="button"
                      className="obsidian-platform-action-chip tabular-nums"
                      aria-label={`Відкрити відео ${PLATFORM_LABELS[account.platform]} (${account.name})`}
                      onClick={() => onOpenDetails(account)}
                    >
                      <span
                        className="color-dot"
                        style={{ backgroundColor: hex }}
                        aria-hidden="true"
                      />
                      <span>{PLATFORM_LABELS[account.platform]}</span>
                      {latestSnapshot && (
                        <span style={{ color: 'var(--obsidian-fg)', fontWeight: 600 }}>
                          {formatCompactNumber(latestSnapshot.totalViews)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </Group>
            </div>
          </Group>

          <Group gap={10} wrap="nowrap" style={{ flexShrink: 0 }}>
            <div
              style={{ textAlign: 'right', minWidth: 92 }}
              className="tabular-nums"
            >
              {group.hasAnySnapshot ? (
                <>
                  <Text fw={700} fz={19} lh={1.2}>
                    {formatNumber(group.totalViews)}
                  </Text>
                  {group.totalViewsDelta !== 0 ? (
                    <Text
                      size="xs"
                      fw={600}
                      style={{
                        color:
                          group.totalViewsDelta > 0
                            ? 'var(--obsidian-positive)'
                            : '#f87171',
                      }}
                    >
                      {formatSignedDelta(group.totalViewsDelta)}
                    </Text>
                  ) : (
                    <Text size="xs" c="dimmed">
                      сума платформ
                    </Text>
                  )}
                </>
              ) : (
                <Text size="xs" c="dimmed">
                  {isAnyMemberScanning ? 'Рахуємо...' : '—'}
                </Text>
              )}
            </div>

            <Group gap={4} wrap="nowrap">
              <Tooltip label="Оновити всі платформи проєкту">
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size="sm"
                  loading={isAnyMemberScanning}
                  disabled={isInstallingYtDlp}
                  onClick={() => onScanProject(memberAccounts)}
                  aria-label={`Оновити всі платформи проєкту ${group.projectName}`}
                >
                  <RefreshCw size={14} />
                </ActionIcon>
              </Tooltip>

              {expanded ? (
                <ChevronDown size={16} opacity={0.55} aria-hidden="true" />
              ) : (
                <ChevronRight size={16} opacity={0.45} aria-hidden="true" />
              )}
            </Group>
          </Group>
        </Group>
      </div>

      <Collapse expanded={expanded}>
        <div id={panelId} className="obsidian-project-members">
          <Stack gap={4}>
            {group.members.map(({ account, latestSnapshot, diff }) => {
              const hex = PLATFORM_HEX[account.platform];
              const isScanning = scanningIds.has(account.id);
              const notice = notices[account.id];
              const isToolMissing = notice?.code === 'TOOL_MISSING';
              const folder =
                account.folderId !== null
                  ? folders.find((f) => f.id === account.folderId) ?? null
                  : null;

              return (
                <div key={account.id} className="obsidian-project-member-row">
                  <Group justify="space-between" align="center" wrap="nowrap" gap="sm">
                    <Group gap={10} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                      <span
                        className="obsidian-mini-platform-pill"
                        aria-hidden="true"
                        style={{
                          backgroundColor: `${hex}1a`,
                          borderColor: `${hex}38`,
                          color: hex,
                        }}
                      >
                        {PLATFORM_SHORT_CODES[account.platform]}
                      </span>

                      <div style={{ minWidth: 0, flex: 1 }}>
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
                          {showFolderBadge && folder ? ` · ${folder.name}` : ''}
                          {latestSnapshot
                            ? ` · ${formatNumber(latestSnapshot.videoCount)} відео · ${formatDateTime(latestSnapshot.scannedAt)}`
                            : ' · Ще не рахували'}
                        </Text>
                      </div>
                    </Group>

                    <Group gap={8} wrap="nowrap">
                      <div
                        style={{ textAlign: 'right', minWidth: 78 }}
                        className="tabular-nums"
                      >
                        {latestSnapshot ? (
                          <>
                            <Text fw={700} size="sm">
                              {formatNumber(latestSnapshot.totalViews)}
                            </Text>
                            {diff && diff.totalViewsDelta !== 0 && (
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
                            )}
                          </>
                        ) : (
                          <Text size="xs" c="dimmed">
                            {isScanning ? 'Рахуємо...' : '—'}
                          </Text>
                        )}
                      </div>

                      <Tooltip label="Перерахувати цю платформу">
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          size="sm"
                          loading={isScanning}
                          disabled={isInstallingYtDlp}
                          onClick={() => onAutoScan(account)}
                          aria-label={`Перерахувати ${account.name}`}
                        >
                          <RefreshCw size={13} />
                        </ActionIcon>
                      </Tooltip>

                      <Menu position="bottom-end" withinPortal shadow="md" width={230}>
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
                          <Menu.Label>Спільний проєкт</Menu.Label>
                          <Menu.Item
                            leftSection={<Unlink size={14} />}
                            onClick={() => onAssignProject(account, null)}
                          >
                            Відокремити з проєкту
                          </Menu.Item>
                          {existingProjects
                            .filter(
                              (p) =>
                                p.toLocaleLowerCase('uk-UA') !== group.projectKey,
                            )
                            .map((proj) => (
                              <Menu.Item
                                key={proj}
                                leftSection={<FolderKanban size={14} />}
                                onClick={() => onAssignProject(account, proj)}
                              >
                                Перенести в «{proj}»
                              </Menu.Item>
                            ))}

                          <Menu.Divider />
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
                            Змінити назву або проєкт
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
                  </Group>

                  {notice && (
                    <Alert
                      mt="xs"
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
                            <Group gap={6} wrap="wrap">
                              {(account.platform === 'instagram' ||
                                account.platform === 'facebook') && (
                                <Button
                                  size="compact-xs"
                                  leftSection={<Bookmark size={13} />}
                                  onClick={onOpenBookmarkletModal}
                                >
                                  Порахувати Reels в 1 клік
                                </Button>
                              )}
                              <Button
                                size="compact-xs"
                                variant="default"
                                leftSection={<ClipboardPaste size={13} />}
                                onClick={() => onOpenFallback(account)}
                              >
                                Вставити текст
                              </Button>
                            </Group>
                          )
                        )}
                      </Group>
                    </Alert>
                  )}
                </div>
              );
            })}
          </Stack>
        </div>
      </Collapse>
    </article>
  );
}
