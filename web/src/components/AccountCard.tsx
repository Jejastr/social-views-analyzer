import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  Group,
  Menu,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Download,
  ExternalLink,
  Flame,
  Folder as FolderIcon,
  FolderInput,
  Inbox,
  Info,
  ListVideo,
  MoreVertical,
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

export interface CardFallbackNotice {
  code: string;
  message: string;
  fallbackRecommended: boolean;
}

export interface AccountCardProps {
  overview: AccountOverview;
  folders: readonly Folder[];
  showFolderBadge: boolean;
  isScanning: boolean;
  isInstallingYtDlp: boolean;
  notice?: CardFallbackNotice;
  onAutoScan: (account: Account) => void;
  onInstallYtDlpAndScan: (account: Account) => void;
  onMoveToFolder: (account: Account, folderId: number | null) => void;
  onOpenFallback: (account: Account) => void;
  onOpenDetails: (account: Account) => void;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
}

export function AccountCard({
  overview,
  folders,
  showFolderBadge,
  isScanning,
  isInstallingYtDlp,
  notice,
  onAutoScan,
  onInstallYtDlpAndScan,
  onMoveToFolder,
  onOpenFallback,
  onOpenDetails,
  onEdit,
  onDelete,
}: AccountCardProps) {
  const { account, latestSnapshot, diff } = overview;
  const isToolMissing = notice?.code === 'TOOL_MISSING';
  const assignedFolder =
    account.folderId !== null
      ? folders.find((f) => f.id === account.folderId) ?? null
      : null;

  const fullUrl = /^https?:\/\//i.test(account.url)
    ? account.url
    : `https://${account.url}`;

  return (
    <Card withBorder radius="md" padding="lg" style={{ display: 'flex', flexDirection: 'column' }}>
      <Stack gap="sm" flex={1} justify="space-between">
        <div>
          <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
            <div style={{ minWidth: 0, flex: 1 }}>
              <Group gap={6} mb={6}>
                <Badge
                  size="sm"
                  variant="light"
                  color={PLATFORM_COLORS[account.platform]}
                >
                  {PLATFORM_LABELS[account.platform]}
                </Badge>
                {showFolderBadge && assignedFolder && (
                  <Badge
                    size="sm"
                    variant="dot"
                    color={assignedFolder.color}
                  >
                    {assignedFolder.name}
                  </Badge>
                )}
              </Group>

              <Text fw={700} size="md" truncate title={account.name}>
                {account.name}
              </Text>

              <a
                href={fullUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate-link"
                title={account.url}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {account.url}
                </span>
                <ExternalLink size={12} style={{ flexShrink: 0 }} />
              </a>
            </div>

            <Menu position="bottom-end" withinPortal shadow="md" width={230}>
              <Menu.Target>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={`Дії зі сторінкою ${account.name}`}
                >
                  <MoreVertical size={17} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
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
                    leftSection={<FolderIcon size={14} />}
                    rightSection={
                      account.folderId === folder.id ? <Check size={14} /> : null
                    }
                    onClick={() => onMoveToFolder(account, folder.id)}
                  >
                    {folder.name}
                  </Menu.Item>
                ))}

                <Menu.Divider />
                <Menu.Label>Керування</Menu.Label>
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

          {latestSnapshot ? (
            <Stack gap="xs" mt="md">
              <Paper withBorder p="sm" radius="md">
                <SimpleGrid cols={2} spacing="sm" verticalSpacing="xs">
                  <div>
                    <Group gap={4} align="center" wrap="nowrap">
                      <Text size="xs" c="dimmed">
                        Усього переглядів
                      </Text>
                      {account.platform === 'youtube' &&
                        latestSnapshot.source === 'auto' && (
                          <Tooltip
                            multiline
                            w={290}
                            label="Точна сума зарахованих переглядів із плеєра кожного відео YouTube (без заокруглень вітрини каналу та миттєвих прогортань у стрічці)."
                          >
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                cursor: 'help',
                                color: 'var(--mantine-color-dimmed)',
                              }}
                            >
                              <Info size={12} />
                            </span>
                          </Tooltip>
                        )}
                    </Group>
                    <Group gap={6} align="center" mt={2}>
                      <Text fw={700} size="lg" className="tabular-nums">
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
                  </div>

                  <div>
                    <Text size="xs" c="dimmed">
                      Кількість відео
                    </Text>
                    <Group gap={6} align="center" mt={2}>
                      <Text fw={700} size="lg" className="tabular-nums">
                        {formatNumber(latestSnapshot.videoCount)}
                      </Text>
                      {diff && diff.videoCountDelta !== 0 && (
                        <Badge
                          size="xs"
                          variant="light"
                          color={diff.videoCountDelta > 0 ? 'teal' : 'gray'}
                        >
                          {formatSignedDelta(diff.videoCountDelta)}
                        </Badge>
                      )}
                    </Group>
                  </div>

                  <div>
                    <Text size="xs" c="dimmed">
                      У середньому на відео
                    </Text>
                    <Text fw={600} size="md" mt={2} className="tabular-nums">
                      {formatNumber(latestSnapshot.averageViews)}
                    </Text>
                  </div>

                  <div>
                    <Text size="xs" c="dimmed">
                      Найпопулярніше
                    </Text>
                    <Text fw={600} size="md" mt={2} className="tabular-nums">
                      {latestSnapshot.topVideo
                        ? formatNumber(latestSnapshot.topVideo.views)
                        : '—'}
                    </Text>
                  </div>
                </SimpleGrid>
              </Paper>

              {latestSnapshot.topVideo?.title && (
                <Group gap={6} wrap="nowrap">
                  <Flame
                    size={14}
                    color="var(--mantine-color-orange-5)"
                    style={{ flexShrink: 0 }}
                  />
                  <Text size="xs" c="dimmed" truncate title={latestSnapshot.topVideo.title}>
                    Лідер: «{latestSnapshot.topVideo.title}»
                  </Text>
                </Group>
              )}

              <Text size="xs" c="dimmed">
                Пораховано: {formatDateTime(latestSnapshot.scannedAt)}
              </Text>
            </Stack>
          ) : (
            <Paper withBorder p="md" radius="md" mt="md">
              <Text size="xs" c="dimmed">
                {isScanning
                  ? 'Відкриваємо сторінку та рахуємо перегляди кожного відео...'
                  : 'Перегляди ще не рахували. Натисніть «Порахувати» нижче.'}
              </Text>
            </Paper>
          )}

          {notice && (
            <Alert
              mt="sm"
              color="orange"
              variant="light"
              icon={<AlertCircle size={16} />}
            >
              <Stack gap="xs">
                <Text size="xs">{notice.message}</Text>
                {isToolMissing ? (
                  <div>
                    <Button
                      size="xs"
                      leftSection={<Download size={14} />}
                      onClick={() => onInstallYtDlpAndScan(account)}
                      loading={isInstallingYtDlp}
                    >
                      Увімкнути автопідрахунок і порахувати
                    </Button>
                  </div>
                ) : (
                  notice.fallbackRecommended && (
                    <div>
                      <Button
                        size="xs"
                        variant="default"
                        leftSection={<ClipboardPaste size={14} />}
                        onClick={() => onOpenFallback(account)}
                      >
                        Порахувати зі скопійованої сторінки
                      </Button>
                    </div>
                  )
                )}
              </Stack>
            </Alert>
          )}
        </div>

        <div>
          <Divider mb="sm" />
          <Group gap="xs" justify="space-between">
            {latestSnapshot ? (
              <Button
                variant="light"
                size="xs"
                flex={1}
                leftSection={<ListVideo size={15} />}
                onClick={() => onOpenDetails(account)}
              >
                Відео ({latestSnapshot.videoCount}) та історія
              </Button>
            ) : (
              <Button
                variant="subtle"
                color="gray"
                size="xs"
                leftSection={<FolderInput size={14} />}
                onClick={() => onEdit(account)}
              >
                Налаштувати
              </Button>
            )}

            <Button
              variant={latestSnapshot ? 'default' : 'filled'}
              size="xs"
              leftSection={<RefreshCw size={14} />}
              loading={isScanning}
              disabled={isInstallingYtDlp}
              onClick={() => onAutoScan(account)}
            >
              {latestSnapshot ? 'Перерахувати' : 'Порахувати перегляди'}
            </Button>
          </Group>
        </div>
      </Stack>
    </Card>
  );
}
