import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Drawer,
  Group,
  Loader,
  Paper,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Download,
  ExternalLink,
  History,
  ListVideo,
  Pin,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';

import {
  deleteSnapshot,
  fetchAccountSnapshots,
  fetchSnapshotVideos,
} from '../api';
import type { Account, SnapshotRecord, StoredVideoRecord } from '../types';
import { triggerCsvDownload } from '../utils/browserActions';
import {
  computeFilteredVideoMetrics,
  extractIsoCalendarDate,
  filterVideosByDate,
  formatCalendarDateUk,
  type VideoDatePreset,
} from '../utils/dateFilter';
import { buildVideosCsv, sanitizeExportFilename } from '../utils/export';
import {
  formatDateTime,
  formatNumber,
  PLATFORM_HEX,
  SOURCE_LABELS,
} from '../utils/format';
import { ViewsGrowthChart } from './ViewsGrowthChart';

export interface HistoryDialogProps {
  isOpen: boolean;
  account: Account | null;
  isScanning: boolean;
  refreshTrigger: number;
  onAutoScan: (account: Account) => void;
  onSnapshotDeleted?: () => void;
  onClose: () => void;
}

type VideoSortColumn = 'position' | 'title' | 'publishedAt' | 'views';
type SortDirection = 'ascending' | 'descending';

const ukCollator = new Intl.Collator('uk-UA', {
  numeric: true,
  sensitivity: 'base',
});

const DATE_PRESETS: readonly { value: VideoDatePreset; label: string }[] = [
  { value: 'all', label: 'Усі відео' },
  { value: '7d', label: '7 днів' },
  { value: '30d', label: '30 днів' },
  { value: 'thisMonth', label: 'Цей місяць' },
  { value: 'custom', label: 'Період' },
];

export function HistoryDialog({
  isOpen,
  account,
  isScanning,
  refreshTrigger,
  onAutoScan,
  onSnapshotDeleted,
  onClose,
}: HistoryDialogProps) {
  const fromDateInputId = useId();
  const toDateInputId = useId();

  const [activeTab, setActiveTab] = useState<string | null>('videos');
  const [snapshots, setSnapshots] = useState<SnapshotRecord[]>([]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(null);
  const [videos, setVideos] = useState<StoredVideoRecord[]>([]);
  const [isLoadingSnapshots, setIsLoadingSnapshots] = useState(false);
  const [isLoadingVideos, setIsLoadingVideos] = useState(false);
  const [deletingSnapshotId, setDeletingSnapshotId] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [datePreset, setDatePreset] = useState<VideoDatePreset>('all');
  const [customFromDate, setCustomFromDate] = useState('');
  const [customToDate, setCustomToDate] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [sortColumn, setSortColumn] = useState<VideoSortColumn>('views');
  const [sortDirection, setSortDirection] = useState<SortDirection>('descending');
  const [sortStatusAnnouncement, setSortStatusAnnouncement] = useState('');

  useEffect(() => {
    if (!isOpen || !account) {
      return;
    }

    let cancelled = false;
    setIsLoadingSnapshots(true);
    setErrorMessage(null);

    fetchAccountSnapshots(account.id)
      .then((items) => {
        if (cancelled) {
          return;
        }
        setSnapshots(items);
        const first = items[0];
        if (first) {
          setSelectedSnapshotId(first.id);
        } else {
          setSelectedSnapshotId(null);
          setVideos([]);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'Не вдалося відкрити дані сторінки.',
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
  }, [isOpen, account, refreshTrigger]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab('videos');
      setSearchQuery('');
      setDatePreset('all');
      setCustomFromDate('');
      setCustomToDate('');
      setSortColumn('views');
      setSortDirection('descending');
    }
  }, [isOpen, account?.id]);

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
  }, [isOpen, selectedSnapshotId, refreshTrigger]);

  const activeSnapshot = useMemo(
    () => snapshots.find((s) => s.id === selectedSnapshotId) ?? snapshots[0] ?? null,
    [snapshots, selectedSnapshotId],
  );

  const snapshotSelectOptions = useMemo(
    () =>
      snapshots.map((snap, index) => ({
        value: String(snap.id),
        label: `${index === 0 ? 'Останній: ' : ''}${formatDateTime(snap.scannedAt)} (${formatNumber(snap.totalViews)})`,
      })),
    [snapshots],
  );

  const dateFilterResult = useMemo(
    () =>
      filterVideosByDate(videos, {
        preset: datePreset,
        fromDate: customFromDate,
        toDate: customToDate,
      }),
    [videos, datePreset, customFromDate, customToDate],
  );

  const displayedSummaryMetrics = useMemo(() => {
    if (dateFilterResult.isFiltered) {
      return computeFilteredVideoMetrics(dateFilterResult.videos);
    }
    if (!activeSnapshot) {
      return null;
    }
    return {
      totalViews: activeSnapshot.totalViews,
      videoCount: activeSnapshot.videoCount,
      averageViews: activeSnapshot.averageViews,
      topVideo: activeSnapshot.topVideo,
    };
  }, [dateFilterResult, activeSnapshot]);

  const handleSort = (column: VideoSortColumn, columnLabel: string): void => {
    let nextDirection: SortDirection = 'ascending';
    if (sortColumn === column) {
      nextDirection = sortDirection === 'ascending' ? 'descending' : 'ascending';
    } else {
      nextDirection =
        column === 'views' || column === 'publishedAt' ? 'descending' : 'ascending';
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
      ? dateFilterResult.videos.filter((v) =>
          (v.title ?? `Відео №${String(v.position + 1)}`)
            .toLowerCase()
            .includes(query),
        )
      : [...dateFilterResult.videos];

    const factor = sortDirection === 'ascending' ? 1 : -1;
    return base.sort((a, b) => {
      if (sortColumn === 'views') {
        return factor * (a.views - b.views);
      }
      if (sortColumn === 'position') {
        return factor * (a.position - b.position);
      }
      if (sortColumn === 'publishedAt') {
        const da = extractIsoCalendarDate(a.publishedAt) ?? '';
        const db = extractIsoCalendarDate(b.publishedAt) ?? '';
        return factor * da.localeCompare(db);
      }
      const titleA = a.title ?? `Відео №${String(a.position + 1)}`;
      const titleB = b.title ?? `Відео №${String(b.position + 1)}`;
      return factor * ukCollator.compare(titleA, titleB);
    });
  }, [dateFilterResult.videos, searchQuery, sortColumn, sortDirection]);

  const handleDeleteSnapshot = async (snapshotId: number): Promise<void> => {
    setDeletingSnapshotId(snapshotId);
    setErrorMessage(null);
    try {
      await deleteSnapshot(snapshotId);
      setSnapshots((prev) => {
        const remaining = prev.filter((s) => s.id !== snapshotId);
        if (selectedSnapshotId === snapshotId) {
          setSelectedSnapshotId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      onSnapshotDeleted?.();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося видалити підрахунок.',
      );
    } finally {
      setDeletingSnapshotId(null);
    }
  };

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

  const fullProfileUrl = account
    ? /^https?:\/\//i.test(account.url)
      ? account.url
      : `https://${account.url}`
    : '#';

  const quickSortValue =
    sortColumn === 'views' && sortDirection === 'descending' ? 'top' : 'order';

  const handleExportVideosCsv = (): void => {
    if (!account || filteredAndSortedVideos.length === 0) {
      return;
    }
    const csv = buildVideosCsv(account.name, filteredAndSortedVideos);
    const suffix = dateFilterResult.periodLabelUk
      ? `-${sanitizeExportFilename(dateFilterResult.periodLabelUk)}`
      : '';
    const filename = `${sanitizeExportFilename(account.name)}-відео${suffix}.csv`;
    triggerCsvDownload(filename, csv);
  };

  const hasAnyDatedVideo = useMemo(
    () => videos.some((v) => v.publishedAt !== null),
    [videos],
  );

  return (
    <Drawer
      opened={isOpen}
      onClose={onClose}
      position="right"
      size="xl"
      padding="lg"
      styles={{
        content: {
          backgroundColor: 'var(--obsidian-canvas)',
        },
        header: {
          backgroundColor: 'var(--obsidian-canvas)',
          borderBottom: '1px solid var(--obsidian-border)',
        },
        body: {
          height: 'calc(100dvh - 76px)',
          display: 'flex',
          flexDirection: 'column',
          paddingTop: 14,
        },
      }}
      title={
        account ? (
          <Group gap="xs" wrap="wrap">
            <span
              className="color-dot"
              style={{
                backgroundColor: PLATFORM_HEX[account.platform],
              }}
            />
            <Text fw={700} size="md">
              {account.name}
            </Text>
            <Button
              variant="subtle"
              color="gray"
              size="compact-xs"
              leftSection={<RefreshCw size={12} />}
              loading={isScanning}
              onClick={() => onAutoScan(account)}
            >
              Перерахувати
            </Button>
            <Button
              component="a"
              href={fullProfileUrl}
              target="_blank"
              rel="noopener noreferrer"
              variant="subtle"
              color="gray"
              size="compact-xs"
              rightSection={<ExternalLink size={12} />}
            >
              Відкрити профіль
            </Button>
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
        <Paper
          p="xl"
          radius="lg"
          ta="center"
          style={{
            border: '1px solid var(--obsidian-border)',
            backgroundColor: 'var(--obsidian-card)',
          }}
        >
          <Stack align="center" gap="sm">
            <Text size="sm" c="dimmed">
              Для цієї сторінки ще немає збережених підрахунків.
            </Text>
            {account && (
              <Button
                size="xs"
                leftSection={<RefreshCw size={14} />}
                loading={isScanning}
                onClick={() => onAutoScan(account)}
              >
                Порахувати перегляди зараз
              </Button>
            )}
          </Stack>
        </Paper>
      ) : (
        <Stack gap="sm" flex={1} style={{ minHeight: 0 }}>
          {displayedSummaryMetrics && (
            <Paper
              radius="lg"
              style={{
                overflow: 'hidden',
                border: '1px solid var(--obsidian-border)',
                backgroundColor: 'var(--obsidian-card)',
              }}
            >
              {dateFilterResult.periodLabelUk && (
                <Group
                  justify="space-between"
                  px={16}
                  py={6}
                  style={{
                    borderBottom: '1px solid var(--obsidian-border)',
                    backgroundColor: 'var(--obsidian-subtle)',
                  }}
                >
                  <Group gap={6}>
                    <Calendar size={13} aria-hidden="true" />
                    <Text size="xs" fw={600}>
                      Підрахунок за період: {dateFilterResult.periodLabelUk}
                    </Text>
                  </Group>
                  <Button
                    type="button"
                    variant="subtle"
                    color="gray"
                    size="compact-xs"
                    onClick={() => setDatePreset('all')}
                  >
                    Скинути (усі відео)
                  </Button>
                </Group>
              )}

              <div className="summary-strip">
                <div className="summary-cell">
                  <Text size="xs" c="dimmed">
                    Усього переглядів
                  </Text>
                  <Text fw={700} size="lg" className="tabular-nums">
                    {formatNumber(displayedSummaryMetrics.totalViews)}
                  </Text>
                </div>
                <div className="summary-cell">
                  <Text size="xs" c="dimmed">
                    Відео
                  </Text>
                  <Text fw={600} size="lg" className="tabular-nums">
                    {formatNumber(displayedSummaryMetrics.videoCount)}
                  </Text>
                </div>
                <div className="summary-cell">
                  <Text size="xs" c="dimmed">
                    У середньому
                  </Text>
                  <Text fw={600} size="lg" className="tabular-nums">
                    {formatNumber(displayedSummaryMetrics.averageViews)}
                  </Text>
                </div>
                <div className="summary-cell">
                  <Text size="xs" c="dimmed">
                    Найпопулярніше
                  </Text>
                  <Text fw={600} size="lg" className="tabular-nums">
                    {displayedSummaryMetrics.topVideo
                      ? formatNumber(displayedSummaryMetrics.topVideo.views)
                      : '—'}
                  </Text>
                </div>
              </div>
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
                Усі відео ({dateFilterResult.videos.length}
                {dateFilterResult.isFiltered ? ` із ${String(videos.length)}` : ''})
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
                gap: '10px',
              }}
            >
              <search aria-label="Фільтр за датою, пошук та сортування відео">
                <Stack gap={8}>
                  {/* Date Period Filter Row */}
                  <Group gap={6} wrap="wrap" align="center">
                    {DATE_PRESETS.map((p) => {
                      const active = datePreset === p.value;
                      return (
                        <button
                          key={p.value}
                          type="button"
                          className={`obsidian-filter-chip ${active ? 'is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => setDatePreset(p.value)}
                        >
                          {p.label}
                        </button>
                      );
                    })}

                    {datePreset === 'custom' && (
                      <Group gap={8} ml={4} wrap="wrap">
                        <span className="obsidian-date-field">
                          <label htmlFor={fromDateInputId}>Від</label>
                          <input
                            id={fromDateInputId}
                            name="fromDate"
                            type="date"
                            className="obsidian-date-input"
                            value={customFromDate}
                            onChange={(e) => setCustomFromDate(e.currentTarget.value)}
                          />
                        </span>
                        <span className="obsidian-date-field">
                          <label htmlFor={toDateInputId}>До</label>
                          <input
                            id={toDateInputId}
                            name="toDate"
                            type="date"
                            className="obsidian-date-input"
                            value={customToDate}
                            onChange={(e) => setCustomToDate(e.currentTarget.value)}
                          />
                        </span>
                      </Group>
                    )}
                  </Group>

                  <Group gap="xs" wrap="wrap">
                    <TextInput
                      flex={1}
                      miw={170}
                      size="xs"
                      name="videoSearch"
                      leftSection={<Search size={14} />}
                      placeholder="Пошук відео за назвою..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.currentTarget.value)}
                    />

                    <SegmentedControl
                      size="xs"
                      value={quickSortValue}
                      onChange={(val) => {
                        if (val === 'top') {
                          setSortColumn('views');
                          setSortDirection('descending');
                        } else {
                          setSortColumn('position');
                          setSortDirection('ascending');
                        }
                      }}
                      data={[
                        { value: 'top', label: 'Найпопулярніші' },
                        { value: 'order', label: 'За порядком' },
                      ]}
                    />

                    {snapshots.length > 1 && (
                      <Select
                        size="xs"
                        w={220}
                        name="selectedSnapshot"
                        aria-label="Вибір дати підрахунку"
                        data={snapshotSelectOptions}
                        value={
                          selectedSnapshotId !== null
                            ? String(selectedSnapshotId)
                            : null
                        }
                        onChange={(val) => {
                          if (val) {
                            setSelectedSnapshotId(Number(val));
                          }
                        }}
                      />
                    )}

                    {filteredAndSortedVideos.length > 0 && (
                      <Button
                        type="button"
                        size="xs"
                        variant="subtle"
                        color="gray"
                        leftSection={<Download size={13} aria-hidden="true" />}
                        onClick={handleExportVideosCsv}
                      >
                        CSV
                      </Button>
                    )}
                  </Group>
                </Stack>
              </search>

              {dateFilterResult.isFiltered && dateFilterResult.undatedCount > 0 && (
                <Alert
                  color="yellow"
                  variant="light"
                  p="xs"
                  radius="md"
                  icon={<AlertCircle size={15} />}
                >
                  <Group justify="space-between" align="center" gap="xs" wrap="wrap">
                    <Text size="xs">
                      {hasAnyDatedVideo
                        ? `Для ${String(dateFilterResult.undatedCount)} відео дата публікації відсутня, тому їх не включено у вибірку за датою.`
                        : 'Цей підрахунок було збережено до додавання дат публікації. Натисніть «Перерахувати», щоб завантажити реальні дати всіх відео.'}
                    </Text>
                    {!hasAnyDatedVideo && account && (
                      <Button
                        type="button"
                        size="compact-xs"
                        leftSection={<RefreshCw size={12} />}
                        loading={isScanning}
                        onClick={() => onAutoScan(account)}
                      >
                        Перерахувати з датами
                      </Button>
                    )}
                  </Group>
                </Alert>
              )}

              {account?.platform === 'youtube' && activeSnapshot?.source === 'auto' && (
                <details className="yt-info-details">
                  <summary>
                    Чому точні цифри тут можуть відрізнятися від підписів на вітрині
                    каналу?
                  </summary>
                  <div>
                    Програма бере точний перевірений лічильник із самої сторінки кожного
                    відео (клікніть на назву кліпу, щоб побачити цю саму цифру в плеєрі
                    YouTube). На загальній вітрині каналу під обкладинками YouTube показує
                    заокруглені запуски у стрічці Shorts разом із швидкими прогортаннями
                    (наприклад, «1,1 тис.» на вітрині проти точних «946» усередині відео).
                  </div>
                </details>
              )}

              <div role="status" className="visually-hidden">
                {sortStatusAnnouncement}
              </div>

              {isLoadingVideos ? (
                <Group justify="center" py="xl">
                  <Loader size="xs" />
                  <Text size="sm" c="dimmed">
                    Завантажуємо список відео...
                  </Text>
                </Group>
              ) : (
                <Paper
                  radius="lg"
                  style={{
                    flex: 1,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    border: '1px solid var(--obsidian-border)',
                    backgroundColor: 'var(--obsidian-card)',
                    overflow: 'hidden',
                  }}
                >
                  <ScrollArea flex={1} type="auto">
                    <Table
                      highlightOnHover
                      stickyHeader
                      verticalSpacing="xs"
                      horizontalSpacing="md"
                    >
                      <caption className="visually-hidden">
                        Список відео, дата публікації та кількість переглядів
                      </caption>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th
                            w={60}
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
                            w={115}
                            scope="col"
                            aria-sort={
                              sortColumn === 'publishedAt' ? sortDirection : undefined
                            }
                          >
                            <button
                              type="button"
                              className="sortable-th-btn align-start"
                              aria-description="Sortable"
                              onClick={() =>
                                handleSort('publishedAt', 'Дата публікації')
                              }
                            >
                              <span>Дата</span>
                              {renderSortIcon('publishedAt')}
                            </button>
                          </Table.Th>

                          <Table.Th
                            w={155}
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
                        {filteredAndSortedVideos.length === 0 ? (
                          <Table.Tr>
                            <Table.Td colSpan={4} ta="center" py="lg">
                              <Text size="xs" c="dimmed">
                                За обраними умовами відео не знайдено.
                              </Text>
                            </Table.Td>
                          </Table.Tr>
                        ) : (
                          filteredAndSortedVideos.map((vid) => {
                            const denom =
                              displayedSummaryMetrics?.totalViews ?? 0;
                            const sharePercent =
                              denom > 0
                                ? ((vid.views / denom) * 100).toFixed(1)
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
                                        {vid.title ??
                                          `Відео №${String(vid.position + 1)}`}
                                      </Text>
                                      <ExternalLink
                                        size={12}
                                        opacity={0.45}
                                        style={{ flexShrink: 0 }}
                                      />
                                    </a>
                                  ) : (
                                    <Text size="sm">
                                      {vid.title ??
                                        `Відео №${String(vid.position + 1)}`}
                                    </Text>
                                  )}
                                </Table.Td>

                                <Table.Td className="tabular-nums">
                                  <Text size="xs" c="dimmed">
                                    {formatCalendarDateUk(vid.publishedAt)}
                                  </Text>
                                </Table.Td>

                                <Table.Td
                                  ta="right"
                                  className="tabular-nums"
                                  style={{ whiteSpace: 'nowrap' }}
                                >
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
                          })
                        )}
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
                gap: '10px',
              }}
            >
              <ViewsGrowthChart snapshots={snapshots} />

              <Paper
                radius="lg"
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  border: '1px solid var(--obsidian-border)',
                  backgroundColor: 'var(--obsidian-card)',
                  overflow: 'hidden',
                }}
              >
                <ScrollArea flex={1} type="auto">
                  <Table
                    highlightOnHover
                    stickyHeader
                    verticalSpacing="sm"
                    horizontalSpacing="md"
                  >
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>Коли пораховано</Table.Th>
                        <Table.Th>Спосіб</Table.Th>
                        <Table.Th ta="right">Перегляди</Table.Th>
                        <Table.Th ta="right">Відео</Table.Th>
                        <Table.Th ta="right">У середньому</Table.Th>
                        <Table.Th ta="right" />
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {snapshots.map((snap) => (
                        <Table.Tr
                          key={snap.id}
                          bg={
                            snap.id === selectedSnapshotId
                              ? 'var(--obsidian-subtle)'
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
                            <Group gap={4} justify="flex-end" wrap="nowrap">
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

                              <Tooltip label="Видалити цей підрахунок з історії">
                                <ActionIcon
                                  type="button"
                                  variant="subtle"
                                  color="red"
                                  size="sm"
                                  loading={deletingSnapshotId === snap.id}
                                  onClick={() => void handleDeleteSnapshot(snap.id)}
                                  aria-label={`Видалити підрахунок від ${formatDateTime(snap.scannedAt)}`}
                                >
                                  <Trash2 size={14} />
                                </ActionIcon>
                              </Tooltip>
                            </Group>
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
