import {
  Alert,
  Badge,
  Button,
  Drawer,
  Group,
  Loader,
  Paper,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
} from '@mantine/core';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ExternalLink,
  History,
  Info,
  ListVideo,
  Pin,
  Search,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { fetchAccountSnapshots, fetchSnapshotVideos } from '../api';
import type { Account, SnapshotRecord, StoredVideoRecord } from '../types';
import {
  formatDateTime,
  formatNumber,
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  SOURCE_LABELS,
} from '../utils/format';

export interface HistoryDialogProps {
  isOpen: boolean;
  account: Account | null;
  onClose: () => void;
}

type VideoSortColumn = 'position' | 'title' | 'views';
type SortDirection = 'ascending' | 'descending';

const ukCollator = new Intl.Collator('uk-UA', {
  numeric: true,
  sensitivity: 'base',
});

export function HistoryDialog({ isOpen, account, onClose }: HistoryDialogProps) {
  const [activeTab, setActiveTab] = useState<string | null>('videos');
  const [snapshots, setSnapshots] = useState<SnapshotRecord[]>([]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(null);
  const [videos, setVideos] = useState<StoredVideoRecord[]>([]);
  const [isLoadingSnapshots, setIsLoadingSnapshots] = useState(false);
  const [isLoadingVideos, setIsLoadingVideos] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [sortColumn, setSortColumn] = useState<VideoSortColumn>('views');
  const [sortDirection, setSortDirection] = useState<SortDirection>('descending');
  const [sortStatusAnnouncement, setSortStatusAnnouncement] = useState('');

  useEffect(() => {
    if (!isOpen || !account) {
      return;
    }

    let cancelled = false;
    setActiveTab('videos');
    setSearchQuery('');
    setSortColumn('views');
    setSortDirection('descending');
    setIsLoadingSnapshots(true);
    setErrorMessage(null);
    setSnapshots([]);
    setVideos([]);
    setSelectedSnapshotId(null);

    fetchAccountSnapshots(account.id)
      .then((items) => {
        if (cancelled) {
          return;
        }
        setSnapshots(items);
        const first = items[0];
        if (first) {
          setSelectedSnapshotId(first.id);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'Не вдалося відкрити історію підрахунків.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingSnapshots(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, account]);

  useEffect(() => {
    if (!isOpen || selectedSnapshotId === null) {
      setVideos([]);
      return;
    }

    let cancelled = false;
    setIsLoadingVideos(true);

    fetchSnapshotVideos(selectedSnapshotId)
      .then((items) => {
        if (!cancelled) {
          setVideos(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVideos([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingVideos(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedSnapshotId]);

  const activeSnapshot = useMemo(
    () => snapshots.find((s) => s.id === selectedSnapshotId) ?? snapshots[0] ?? null,
    [snapshots, selectedSnapshotId],
  );

  const snapshotSelectOptions = useMemo(
    () =>
      snapshots.map((snap, index) => ({
        value: String(snap.id),
        label: `${index === 0 ? 'Останній: ' : ''}${formatDateTime(snap.scannedAt)} — ${formatNumber(snap.totalViews)} переглядів (${String(snap.videoCount)} відео)`,
      })),
    [snapshots],
  );

  const handleSort = (column: VideoSortColumn, columnLabel: string): void => {
    let nextDirection: SortDirection = 'ascending';
    if (sortColumn === column) {
      nextDirection = sortDirection === 'ascending' ? 'descending' : 'ascending';
    } else {
      nextDirection = column === 'views' ? 'descending' : 'ascending';
    }
    setSortColumn(column);
    setSortDirection(nextDirection);
    setSortStatusAnnouncement(
      `Відсортовано за стовпцем ${columnLabel}, ${nextDirection === 'ascending' ? 'за зростанням' : 'за спаданням'}`,
    );
  };

  const filteredAndSortedVideos = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const base = query
      ? videos.filter((v) =>
          (v.title ?? `Відео №${String(v.position + 1)}`).toLowerCase().includes(query),
        )
      : [...videos];

    const factor = sortDirection === 'ascending' ? 1 : -1;
    return base.sort((a, b) => {
      if (sortColumn === 'views') {
        return factor * (a.views - b.views);
      }
      if (sortColumn === 'position') {
        return factor * (a.position - b.position);
      }
      const titleA = a.title ?? `Відео №${String(a.position + 1)}`;
      const titleB = b.title ?? `Відео №${String(b.position + 1)}`;
      return factor * ukCollator.compare(titleA, titleB);
    });
  }, [videos, searchQuery, sortColumn, sortDirection]);

  const renderSortIcon = (column: VideoSortColumn) => {
    if (sortColumn !== column) {
      return <ArrowUpDown size={13} aria-hidden="true" opacity={0.45} />;
    }
    return sortDirection === 'ascending' ? (
      <ArrowUp size={13} aria-hidden="true" />
    ) : (
      <ArrowDown size={13} aria-hidden="true" />
    );
  };

  return (
    <Drawer
      opened={isOpen}
      onClose={onClose}
      position="right"
      size="xl"
      padding="lg"
      styles={{
        body: {
          height: 'calc(100dvh - 76px)',
          display: 'flex',
          flexDirection: 'column',
        },
      }}
      title={
        account ? (
          <Group gap="xs">
            <Badge
              size="sm"
              variant="light"
              color={PLATFORM_COLORS[account.platform]}
            >
              {PLATFORM_LABELS[account.platform]}
            </Badge>
            <Text fw={700} size="lg">
              {account.name}
            </Text>
          </Group>
        ) : (
          <Text fw={700}>Деталі сторінки</Text>
        )
      }
    >
      {errorMessage && (
        <Text c="red" size="sm" mb="sm" role="alert">
          {errorMessage}
        </Text>
      )}

      {isLoadingSnapshots ? (
        <Group justify="center" py="xl">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            Завантажуємо дані...
          </Text>
        </Group>
      ) : snapshots.length === 0 ? (
        <Paper withBorder p="xl" radius="md" ta="center">
          <Text size="sm" c="dimmed">
            Для цієї сторінки ще немає жодного підрахунку переглядів.
          </Text>
        </Paper>
      ) : (
        <Stack gap="md" flex={1} style={{ minHeight: 0 }}>
          {activeSnapshot && (
            <Paper withBorder p="sm" radius="md">
              <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
                <div>
                  <Text size="xs" c="dimmed">
                    Усього переглядів
                  </Text>
                  <Text fw={700} size="lg" className="tabular-nums">
                    {formatNumber(activeSnapshot.totalViews)}
                  </Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">
                    Кількість відео
                  </Text>
                  <Text fw={700} size="lg" className="tabular-nums">
                    {formatNumber(activeSnapshot.videoCount)}
                  </Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">
                    У середньому
                  </Text>
                  <Text fw={700} size="lg" className="tabular-nums">
                    {formatNumber(activeSnapshot.averageViews)}
                  </Text>
                </div>
                <div>
                  <Text size="xs" c="dimmed">
                    Найпопулярніше
                  </Text>
                  <Text fw={700} size="lg" className="tabular-nums">
                    {activeSnapshot.topVideo
                      ? formatNumber(activeSnapshot.topVideo.views)
                      : '—'}
                  </Text>
                </div>
              </SimpleGrid>
            </Paper>
          )}

          <Tabs
            value={activeTab}
            onChange={setActiveTab}
            style={{
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
              minHeight: 0,
            }}
          >
            <Tabs.List>
              <Tabs.Tab value="videos" leftSection={<ListVideo size={15} />}>
                Усі відео ({videos.length})
              </Tabs.Tab>
              <Tabs.Tab value="history" leftSection={<History size={15} />}>
                Історія підрахунків ({snapshots.length})
              </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel
              value="videos"
              pt="sm"
              style={{
                flex: 1,
                minHeight: 0,
                display: activeTab === 'videos' ? 'flex' : 'none',
                flexDirection: 'column',
                gap: 'var(--mantine-spacing-sm)',
              }}
            >
              <Group gap="sm" wrap="wrap">
                <TextInput
                  flex={1}
                  miw={200}
                  size="xs"
                  name="videoSearch"
                  leftSection={<Search size={14} />}
                  placeholder="Пошук відео за назвою..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.currentTarget.value)}
                />
                {snapshots.length > 1 && (
                  <Select
                    size="xs"
                    w={290}
                    name="selectedSnapshot"
                    aria-label="Вибір дати підрахунку"
                    data={snapshotSelectOptions}
                    value={
                      selectedSnapshotId !== null ? String(selectedSnapshotId) : null
                    }
                    onChange={(val) => {
                      if (val) {
                        setSelectedSnapshotId(Number(val));
                      }
                    }}
                  />
                )}
              </Group>

              <div role="status" className="visually-hidden">
                {sortStatusAnnouncement}
              </div>

              {account?.platform === 'youtube' && activeSnapshot?.source === 'auto' && (
                <Alert
                  variant="light"
                  color="blue"
                  p="xs"
                  radius="md"
                  icon={<Info size={16} />}
                >
                  <Text size="xs">
                    <b>Точні зараховані перегляди з плеєра YouTube:</b> кожне число взято
                    напряму зі сторінки самого відео (клікніть на назву кліпу, щоб
                    перевірити його на YouTube). На загальній вітрині каналу під
                    обкладинками YouTube показує заокруглені запуски у стрічці Shorts
                    разом із швидкими прогортаннями (наприклад, «1,1 тис.» на вітрині
                    проти точних «946» усередині самого відео).
                  </Text>
                </Alert>
              )}

              {isLoadingVideos ? (
                <Group justify="center" py="xl">
                  <Loader size="xs" />
                  <Text size="sm" c="dimmed">
                    Завантажуємо список відео...
                  </Text>
                </Group>
              ) : (
                <Paper
                  withBorder
                  radius="md"
                  style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
                >
                  <ScrollArea flex={1} type="auto">
                    <Table
                      striped
                      highlightOnHover
                      stickyHeader
                      verticalSpacing="xs"
                      horizontalSpacing="md"
                    >
                      <caption className="visually-hidden">
                        Список відео та кількість їхніх переглядів
                      </caption>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th
                            w={68}
                            scope="col"
                            aria-sort={
                              sortColumn === 'position' ? sortDirection : undefined
                            }
                          >
                            <button
                              type="button"
                              className="sortable-th-btn align-start"
                              aria-description="Sortable"
                              onClick={() => handleSort('position', 'Номер на каналі')}
                            >
                              <span>№</span>
                              {renderSortIcon('position')}
                            </button>
                          </Table.Th>

                          <Table.Th
                            scope="col"
                            aria-sort={
                              sortColumn === 'title' ? sortDirection : undefined
                            }
                          >
                            <button
                              type="button"
                              className="sortable-th-btn align-start"
                              aria-description="Sortable"
                              onClick={() => handleSort('title', 'Назва відео')}
                            >
                              <span>Назва відео</span>
                              {renderSortIcon('title')}
                            </button>
                          </Table.Th>

                          <Table.Th
                            w={165}
                            ta="right"
                            scope="col"
                            aria-sort={
                              sortColumn === 'views' ? sortDirection : undefined
                            }
                          >
                            <button
                              type="button"
                              className="sortable-th-btn"
                              aria-description="Sortable"
                              onClick={() => handleSort('views', 'Перегляди')}
                            >
                              <span>Перегляди</span>
                              {renderSortIcon('views')}
                            </button>
                          </Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {filteredAndSortedVideos.map((vid) => {
                          const sharePercent =
                            activeSnapshot && activeSnapshot.totalViews > 0
                              ? ((vid.views / activeSnapshot.totalViews) * 100).toFixed(1)
                              : null;

                          return (
                            <Table.Tr key={vid.id}>
                              <Table.Td className="tabular-nums">
                                <Group gap={4} wrap="nowrap">
                                  <Text size="xs" c="dimmed">
                                    {vid.position + 1}
                                  </Text>
                                  {vid.isPinned && (
                                    <Pin
                                      size={12}
                                      color="var(--mantine-color-blue-5)"
                                      aria-label="Закріплене відео"
                                    />
                                  )}
                                </Group>
                              </Table.Td>

                              <Table.Td>
                                {vid.url ? (
                                  <a
                                    href={vid.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      color: 'inherit',
                                      textDecoration: 'none',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 6,
                                    }}
                                  >
                                    <Text size="sm" fw={500} span>
                                      {vid.title ?? `Відео №${String(vid.position + 1)}`}
                                    </Text>
                                    <ExternalLink
                                      size={12}
                                      opacity={0.55}
                                      style={{ flexShrink: 0 }}
                                    />
                                  </a>
                                ) : (
                                  <Text size="sm">
                                    {vid.title ?? `Відео №${String(vid.position + 1)}`}
                                  </Text>
                                )}
                              </Table.Td>

                              <Table.Td ta="right" className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                                <Text size="sm" fw={700} span>
                                  {formatNumber(vid.views)}
                                </Text>
                                {sharePercent && (
                                  <Text size="xs" c="dimmed" span ml={6}>
                                    ({sharePercent}%)
                                  </Text>
                                )}
                              </Table.Td>
                            </Table.Tr>
                          );
                        })}
                      </Table.Tbody>
                    </Table>
                  </ScrollArea>
                </Paper>
              )}
            </Tabs.Panel>

            <Tabs.Panel
              value="history"
              pt="sm"
              style={{
                flex: 1,
                minHeight: 0,
                display: activeTab === 'history' ? 'flex' : 'none',
                flexDirection: 'column',
              }}
            >
              <Paper
                withBorder
                radius="md"
                style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
              >
                <ScrollArea flex={1} type="auto">
                  <Table highlightOnHover stickyHeader verticalSpacing="sm" horizontalSpacing="md">
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>Коли пораховано</Table.Th>
                        <Table.Th>Спосіб</Table.Th>
                        <Table.Th ta="right">Усього переглядів</Table.Th>
                        <Table.Th ta="right">Відео</Table.Th>
                        <Table.Th ta="right">У середньому</Table.Th>
                        <Table.Th ta="right">Дія</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {snapshots.map((snap) => (
                        <Table.Tr
                          key={snap.id}
                          bg={
                            snap.id === selectedSnapshotId
                              ? 'var(--mantine-color-blue-light)'
                              : undefined
                          }
                        >
                          <Table.Td>
                            <Text size="sm" fw={500}>
                              {formatDateTime(snap.scannedAt)}
                            </Text>
                          </Table.Td>
                          <Table.Td>
                            <Badge size="xs" variant="default">
                              {SOURCE_LABELS[snap.source]}
                            </Badge>
                          </Table.Td>
                          <Table.Td ta="right" className="tabular-nums">
                            <Text size="sm" fw={700}>
                              {formatNumber(snap.totalViews)}
                            </Text>
                          </Table.Td>
                          <Table.Td ta="right" className="tabular-nums">
                            <Text size="sm">{formatNumber(snap.videoCount)}</Text>
                          </Table.Td>
                          <Table.Td ta="right" className="tabular-nums">
                            <Text size="sm">{formatNumber(snap.averageViews)}</Text>
                          </Table.Td>
                          <Table.Td ta="right">
                            <Button
                              size="compact-xs"
                              variant="subtle"
                              onClick={() => {
                                setSelectedSnapshotId(snap.id);
                                setActiveTab('videos');
                              }}
                            >
                              Показати відео
                            </Button>
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </ScrollArea>
              </Paper>
            </Tabs.Panel>
          </Tabs>
        </Stack>
      )}
    </Drawer>
  );
}
