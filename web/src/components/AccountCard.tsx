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
  Bookmark,
  Check,
  ChevronRight,
  ClipboardPaste,
  Download,
  FolderKanban,
  Inbox,
  Info,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Trash2,
  Unlink,
} from 'lucide-react';

import type { Account, AccountOverview, Folder } from '../types';
import {
  formatDateTime,
  formatNumber,
  formatSignedDelta,
  PLATFORM_HEX,
  PLATFORM_LABELS,
  PLATFORM_SHORT_CODES,
} from '../utils/format';

export interface CardFallbackNotice {
  code: string;
  message: string;
  fallbackRecommended: boolean;
}

export interface AccountCardProps {
  overview: AccountOverview;
  folders: readonly Folder[];
  existingProjects: readonly string[];
  showFolderBadge: boolean;
  isScanning: boolean;
  isInstallingYtDlp: boolean;
  notice?: CardFallbackNotice;
  onAutoScan: (account: Account) => void;
  onInstallYtDlpAndScan: (account: Account) => void;
  onMoveToFolder: (account: Account, folderId: number | null) => void;
  onAssignProject: (account: Account, projectName: string | null) => void;
  onOpenFallback: (account: Account) => void;
  onOpenBookmarkletModal: () => void;
  onOpenDetails: (account: Account) => void;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
}

export function AccountCard({
  overview,
  folders,
  existingProjects,
  showFolderBadge,
  isScanning,
  isInstallingYtDlp,
  notice,
  onAutoScan,
  onInstallYtDlpAndScan,
  onMoveToFolder,
  onAssignProject,
  onOpenFallback,
  onOpenBookmarkletModal,
  onOpenDetails,
  onEdit,
  onDelete,
}: AccountCardProps) {
  const { account, latestSnapshot, diff } = overview;
  const isToolMissing = notice?.code === 'TOOL_MISSING';
  const platformHex = PLATFORM_HEX[account.platform];
  const assignedFolder =
    account.folderId !== null
      ? folders.find((f) => f.id === account.folderId) ?? null
      : null;

  return (
    <article className="obsidian-grid-card">
      <header>
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
          <Group gap={11} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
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
              <h3 style={{ margin: 0, fontSize: '1rem', lineHeight: 1.3 }}>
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
                {showFolderBadge && assignedFolder && (
                  <Text size="xs" c="dimmed">
                    · {assignedFolder.name}
                  </Text>
                )}
                {account.projectName && (
                  <span className="obsidian-project-tag">
                    {account.projectName}
                  </span>
                )}
              </Group>
            </div>
          </Group>

          <Menu position="bottom-end" withinPortal shadow="md" width={230}>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`Дії зі сторінкою ${account.name}`}
              >
                <MoreHorizontal size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>Спільний проєкт</Menu.Label>
              {account.projectName && (
                <Menu.Item
                  leftSection={<Unlink size={14} />}
                  onClick={() => onAssignProject(account, null)}
                >
                  Відокремити з проєкту
                </Menu.Item>
              )}
              {existingProjects.map((proj) => (
                <Menu.Item
                  key={proj}
                  leftSection={<FolderKanban size={14} />}
                  rightSection={
                    account.projectName?.toLocaleLowerCase('uk-UA') ===
                    proj.toLocaleLowerCase('uk-UA') ? (
                      <Check size={14} />
                    ) : null
                  }
                  onClick={() => onAssignProject(account, proj)}
                >
                  {proj}
                </Menu.Item>
              ))}
              <Menu.Item
                leftSection={<Pencil size={14} />}
                onClick={() => onEdit(account)}
              >
                Вказати назву проєкту...
              </Menu.Item>

              <Menu.Divider />
              <Menu.Label>Папка / ГЕО</Menu.Label>
              <Menu.Item
                leftSection={<Inbox size={14} />}
                rightSection={account.folderId === null ? <Check size={14} /> : null}
                onClick={() => onMoveToFolder(account, null)}
              >
                Без папки
              </Menu.Item>
              {folders.map((folder) => (
                <Menu.Item
                  key={folder.id}
                  leftSection={
                    <span
                      className="color-dot"
                      style={{
                        backgroundColor: `var(--mantine-color-${folder.color}-6)`,
                      }}
                    />
                  }
                  rightSection={
                    account.folderId === folder.id ? <Check size={14} /> : null
                  }
                  onClick={() => onMoveToFolder(account, folder.id)}
                >
                  {folder.name}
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
      </header>

      <div>
        {latestSnapshot ? (
          <Stack gap={4}>
            <Group gap={8} align="baseline">
              <Text fw={700} fz={28} lh={1.15} className="tabular-nums">
                {formatNumber(latestSnapshot.totalViews)}
              </Text>
              {account.platform === 'youtube' && latestSnapshot.source === 'auto' && (
                <Tooltip
                  multiline
                  w={280}
                  label="Точна сума зарахованих переглядів із плеєра кожного відео YouTube."
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      color: 'var(--obsidian-muted)',
                      position: 'relative',
                      zIndex: 1,
                    }}
                  >
                    <Info size={12} />
                  </span>
                </Tooltip>
              )}
              {diff && diff.totalViewsDelta !== 0 && (
                <span
                  className="obsidian-delta-pill tabular-nums"
                  style={
                    diff.totalViewsDelta < 0
                      ? {
                          backgroundColor: 'rgba(239, 68, 68, 0.14)',
                          color: '#f87171',
                        }
                      : undefined
                  }
                >
                  {formatSignedDelta(diff.totalViewsDelta)}
                </span>
              )}
            </Group>

            <Text size="xs" c="dimmed" className="tabular-nums">
              {formatNumber(latestSnapshot.videoCount)} відео · ~
              {formatNumber(latestSnapshot.averageViews)} / відео
              {latestSnapshot.topVideo
                ? ` · топ ${formatNumber(latestSnapshot.topVideo.views)}`
                : ''}
            </Text>
          </Stack>
        ) : (
          <Text size="xs" c="dimmed">
            {isScanning
              ? 'Відкриваємо сторінку та рахуємо перегляди...'
              : 'Перегляди ще не рахували.'}
          </Text>
        )}

        {notice && (
          <Alert
            mt="sm"
            color="orange"
            variant="light"
            p="xs"
            radius="md"
            icon={<AlertCircle size={15} />}
          >
            <Stack gap={6}>
              <Text size="xs">{notice.message}</Text>
              {isToolMissing ? (
                <div>
                  <Button
                    size="compact-xs"
                    leftSection={<Download size={13} />}
                    onClick={() => onInstallYtDlpAndScan(account)}
                    loading={isInstallingYtDlp}
                  >
                    Увімкнути автопідрахунок
                  </Button>
                </div>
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
            </Stack>
          </Alert>
        )}
      </div>

      <footer>
        <Group justify="space-between" align="center">
          <Text size="xs" c="dimmed">
            {latestSnapshot
              ? formatDateTime(latestSnapshot.scannedAt)
              : 'Натисніть, щоб порахувати'}
          </Text>

          <Group gap={6} wrap="nowrap">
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

            <Group gap={2} c="dimmed" wrap="nowrap" aria-hidden="true">
              <Text size="xs" fw={500}>
                Відео
              </Text>
              <ChevronRight size={14} />
            </Group>
          </Group>
        </Group>
      </footer>
    </article>
  );
}
