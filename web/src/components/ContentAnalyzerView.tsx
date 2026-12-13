import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from '@mantine/core';
import {
  AlertCircle,
  ArrowUpDown,
  Calendar,
  ExternalLink,
  Flame,
  Plus,
  Search,
  Sparkles,
  Star,
  Tag,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { fetchContentAnalyzer, saveVideoAnnotation } from '../api';
import type {
  AccountOverview,
  AnalyzedVideoItem,
  ContentAnalyzerResponse,
  Platform,
} from '../types';
import {
  extractIsoCalendarDate,
  formatCalendarDateUk,
  resolveDateFilterRange,
  type VideoDateFilter,
  type VideoDatePreset,
} from '../utils/dateFilter';
import {
  formatCompactNumber,
  formatNumber,
  PLATFORM_HEX,
  PLATFORM_LABELS,
} from '../utils/format';
import type { ActiveFolderFilter } from './FolderSidebar';

const STARTER_TAGS: readonly string[] = [
  'байт',
  'нарізка',
  'конфлікт',
  'гумор',
  'історія',
  'інтрига',
];

const DATE_PRESETS: readonly { value: VideoDatePreset; label: string }[] = [
  { value: 'all', label: 'За весь час' },
  { value: '7d', label: '7 днів' },
  { value: '30d', label: '30 днів' },
  { value: 'thisMonth', label: 'Цей місяць' },
  { value: 'custom', label: 'Період' },
];

type TierFilter = 'all' | 'hit' | 'underperform' | 'favorite' | 'annotated';
type AnalyzerSortBy = 'outlier' | 'views' | 'date';

export interface ContentAnalyzerViewProps {
  activeFilter: ActiveFolderFilter;
  sectionTitle: string;
  folderScopedAccounts: readonly AccountOverview[];
  datePreset: VideoDatePreset;
  fromDate: string;
  toDate: string;
  onChangeDatePreset: (preset: VideoDatePreset) => void;
  onChangeFromDate: (val: string) => void;
  onChangeToDate: (val: string) => void;
  refreshTrigger: number;
}

function formatOutlierMultiplier(score: number): string {
  if (score <= 0) {
    return '0×';
  }
  return `${score >= 10 ? score.toFixed(0) : score.toFixed(1)}×`;
}

export function ContentAnalyzerView({
  activeFilter,
  sectionTitle,
  folderScopedAccounts,
  datePreset,
  fromDate,
  toDate,
  onChangeDatePreset,
  onChangeFromDate,
  onChangeToDate,
  refreshTrigger,
}: ContentAnalyzerViewProps) {
  const [selectedAccountId, setSelectedAccountId] = useState<string>('all');
  const [selectedPlatform, setSelectedPlatform] = useState<string>('all');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<AnalyzerSortBy>('outlier');

  const [report, setReport] = useState<ContentAnalyzerResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<AnalyzedVideoItem | null>(null);
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [draftCustomTag, setDraftCustomTag] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftFavorite, setDraftFavorite] = useState(false);
  const [isSavingAnnotation, setIsSavingAnnotation] = useState(false);
  const [annotationError, setAnnotationError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);

  // Reset account/platform selection if folder changes and account is no longer in scope
  useEffect(() => {
    if (selectedAccountId !== 'all') {
      const stillExists = folderScopedAccounts.some(
        (item) => String(item.account.id) === selectedAccountId,
      );
      if (!stillExists) {
        setSelectedAccountId('all');
      }
    }
  }, [folderScopedAccounts, selectedAccountId]);

  const dateFilter = useMemo<VideoDateFilter>(
    () => ({
      preset: datePreset,
      ...(fromDate ? { fromDate } : {}),
      ...(toDate ? { toDate } : {}),
    }),
    [datePreset, fromDate, toDate],
  );

  const resolvedPeriod = useMemo(
    () => resolveDateFilterRange(dateFilter),
    [dateFilter],
  );

  const loadReport = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setIsLoading(true);
    setErrorMessage(null);

    const folderParam: number | 'unassigned' | undefined =
      activeFilter.kind === 'folder'
        ? activeFilter.folderId
        : activeFilter.kind === 'unassigned'
          ? 'unassigned'
          : undefined;
    const accountIdParam =
      selectedAccountId !== 'all' ? Number(selectedAccountId) : undefined;
    const platformParam =
      selectedPlatform !== 'all' ? (selectedPlatform as Platform) : undefined;

    try {
      const data = await fetchContentAnalyzer({
        ...(resolvedPeriod.from ? { from: resolvedPeriod.from } : {}),
        ...(resolvedPeriod.to ? { to: resolvedPeriod.to } : {}),
        ...(folderParam !== undefined ? { folderId: folderParam } : {}),
        ...(accountIdParam !== undefined ? { accountId: accountIdParam } : {}),
        ...(platformParam !== undefined ? { platform: platformParam } : {}),
      });
      if (seq === requestSeqRef.current) {
        setReport(data);
      }
    } catch (error) {
      if (seq === requestSeqRef.current) {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Не вдалося завантажити аналітику контенту.',
        );
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [
    activeFilter,
    selectedAccountId,
    selectedPlatform,
    resolvedPeriod.from,
    resolvedPeriod.to,
  ]);

  useEffect(() => {
    void loadReport();
  }, [loadReport, refreshTrigger]);

  const accountSelectData = useMemo(
    () => [
      { value: 'all', label: `Усі сторінки (${String(folderScopedAccounts.length)})` },
      ...folderScopedAccounts.map(({ account }) => ({
        value: String(account.id),
        label: `${account.name} (${PLATFORM_LABELS[account.platform]})`,
      })),
    ],
    [folderScopedAccounts],
  );

  const allSelectableTags = useMemo(() => {
    const merged = new Map<string, string>();
    for (const tag of STARTER_TAGS) {
      merged.set(tag.toLocaleLowerCase('uk-UA'), tag);
    }
    for (const tag of report?.availableTags ?? []) {
      const key = tag.toLocaleLowerCase('uk-UA');
      if (!merged.has(key)) {
        merged.set(key, tag);
      }
    }
    for (const tag of draftTags) {
      const key = tag.toLocaleLowerCase('uk-UA');
      if (!merged.has(key)) {
        merged.set(key, tag);
      }
    }
    return Array.from(merged.values());
  }, [report?.availableTags, draftTags]);

  const filteredItems = useMemo(() => {
    if (!report) {
      return [];
    }
    const query = searchQuery.trim().toLocaleLowerCase('uk-UA');
    const selectedTagKey = selectedTagFilter?.toLocaleLowerCase('uk-UA') ?? null;

    const filtered = report.items.filter((item) => {
      if (tierFilter === 'hit' && item.tier !== 'hit') {
        return false;
      }
      if (tierFilter === 'underperform' && item.tier !== 'underperform') {
        return false;
      }
      if (tierFilter === 'favorite' && !item.isFavorite) {
        return false;
      }
      if (
        tierFilter === 'annotated' &&
        item.tags.length === 0 &&
        item.note.length === 0 &&
        !item.isFavorite
      ) {
        return false;
      }
      if (selectedTagKey) {
        const hasTag = item.tags.some(
          (t) => t.toLocaleLowerCase('uk-UA') === selectedTagKey,
        );
        if (!hasTag) {
          return false;
        }
      }
      if (query.length > 0) {
        const haystack = `${item.title ?? ''} ${item.note} ${item.accountName} ${item.tags.join(' ')}`.toLocaleLowerCase(
          'uk-UA',
        );
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'views') {
        return b.views - a.views || b.outlierScore - a.outlierScore;
      }
      if (sortBy === 'date') {
        const da = extractIsoCalendarDate(a.publishedAt) ?? '';
        const db = extractIsoCalendarDate(b.publishedAt) ?? '';
        if (da !== db) {
          return db.localeCompare(da);
        }
        return b.views - a.views;
      }
      return b.outlierScore - a.outlierScore || b.views - a.views;
    });
  }, [report, tierFilter, selectedTagFilter, searchQuery, sortBy]);

  const handleToggleFavorite = async (item: AnalyzedVideoItem): Promise<void> => {
    const nextFavorite = !item.isFavorite;
    try {
      await saveVideoAnnotation({
        accountId: item.accountId,
        videoKey: item.videoKey,
        tags: item.tags,
        note: item.note,
        isFavorite: nextFavorite,
      });
      await loadReport();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося оновити обране відео.',
      );
    }
  };

  const openTagEditor = (item: AnalyzedVideoItem): void => {
    setEditingItem(item);
    setDraftTags([...item.tags]);
    setDraftCustomTag('');
    setDraftNote(item.note);
    setDraftFavorite(item.isFavorite);
    setAnnotationError(null);
  };

  const toggleDraftTag = (tag: string): void => {
    const key = tag.toLocaleLowerCase('uk-UA');
    setDraftTags((prev) => {
      const exists = prev.some((t) => t.toLocaleLowerCase('uk-UA') === key);
      if (exists) {
        return prev.filter((t) => t.toLocaleLowerCase('uk-UA') !== key);
      }
      if (prev.length >= 12) {
        return prev;
      }
      return [...prev, tag];
    });
  };

  const addCustomDraftTag = (): void => {
    const trimmed = draftCustomTag.trim().slice(0, 32);
    if (!trimmed) {
      return;
    }
    const key = trimmed.toLocaleLowerCase('uk-UA');
    setDraftTags((prev) => {
      if (prev.some((t) => t.toLocaleLowerCase('uk-UA') === key) || prev.length >= 12) {
        return prev;
      }
      return [...prev, trimmed];
    });
    setDraftCustomTag('');
  };

  const handleSaveAnnotation = async (): Promise<void> => {
    if (!editingItem) {
      return;
    }
    setIsSavingAnnotation(true);
    setAnnotationError(null);
    try {
      await saveVideoAnnotation({
        accountId: editingItem.accountId,
        videoKey: editingItem.videoKey,
        tags: draftTags,
        note: draftNote,
        isFavorite: draftFavorite,
      });
      setEditingItem(null);
      await loadReport();
    } catch (error) {
      setAnnotationError(
        error instanceof Error
          ? error.message
          : 'Не вдалося зберегти теги та нотатку.',
      );
    } finally {
      setIsSavingAnnotation(false);
    }
  };

  const summary = report?.summary;

  return (
    <Stack gap={14} maw={1120} mx="auto">
      {/* Header strip + Period + Channel/Platform filters */}
      <div className="obsidian-bento-card" style={{ gap: 12 }}>
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
          <div>
            <Group gap={8} align="center">
              <Sparkles size={16} color="#fbbf24" aria-hidden="true" />
              <Text fw={700} size="md">
                Аналізатор контенту · {sectionTitle}
              </Text>
            </Group>
            <Text size="xs" c="dimmed" mt={2}>
              Порівняння кожного ролика з медіаною його каналу, теги форматів та власна база ідей
            </Text>
          </div>

          <Group gap="xs" wrap="wrap">
            <Select
              size="xs"
              w={230}
              radius="md"
              aria-label="Фільтр за сторінкою"
              data={accountSelectData}
              value={selectedAccountId}
              onChange={(val) => setSelectedAccountId(val ?? 'all')}
            />
            <Select
              size="xs"
              w={165}
              radius="md"
              aria-label="Фільтр за соцмережею"
              value={selectedPlatform}
              onChange={(val) => setSelectedPlatform(val ?? 'all')}
              data={[
                { value: 'all', label: 'Усі платформи' },
                { value: 'youtube', label: 'YouTube Shorts' },
                { value: 'tiktok', label: 'TikTok' },
                { value: 'instagram', label: 'Instagram Reels' },
                { value: 'facebook', label: 'Facebook Reels' },
              ]}
            />
          </Group>
        </Group>

        <div className="obsidian-period-bar" style={{ paddingTop: 4 }}>
          <Group gap="xs" wrap="wrap" align="center">
            <Calendar
              size={14}
              style={{ color: 'var(--obsidian-muted)', flexShrink: 0 }}
              aria-hidden="true"
            />
            <SegmentedControl
              size="xs"
              radius="md"
              value={datePreset}
              onChange={(val) => onChangeDatePreset(val as VideoDatePreset)}
              data={[...DATE_PRESETS]}
            />
            {datePreset === 'custom' && (
              <Group gap={8} wrap="wrap" align="center">
                <label className="obsidian-date-field">
                  <span>від</span>
                  <input
                    type="date"
                    className="obsidian-date-input"
                    value={fromDate}
                    onChange={(e) => onChangeFromDate(e.currentTarget.value)}
                  />
                </label>
                <label className="obsidian-date-field">
                  <span>до</span>
                  <input
                    type="date"
                    className="obsidian-date-input"
                    value={toDate}
                    onChange={(e) => onChangeToDate(e.currentTarget.value)}
                  />
                </label>
              </Group>
            )}
          </Group>

          {report && report.undatedVideoCount > 0 && resolvedPeriod.periodLabelUk && (
            <Text size="xs" c="dimmed">
              Без дати: {formatNumber(report.undatedVideoCount)} відео
            </Text>
          )}
        </div>
      </div>

      {errorMessage && (
        <Alert color="red" variant="light" radius="lg" icon={<AlertCircle size={16} />}>
          {errorMessage}
        </Alert>
      )}

      {isLoading && !report ? (
        <Group justify="center" py="xl" gap="xs">
          <Loader size="xs" />
          <Text size="sm" c="dimmed">
            Аналізуємо ролики...
          </Text>
        </Group>
      ) : !summary || summary.totalVideos === 0 ? (
        <div className="obsidian-bento-card" style={{ padding: '36px 24px', textAlign: 'center' }}>
          <Stack align="center" gap={6} maw={460} mx="auto">
            <Text fw={600} size="md">
              Немає відео для аналізу у цьому зрізі
            </Text>
            <Text size="sm" c="dimmed">
              Оберіть інший період, папку або додайте й порахуйте сторінки на вкладці «Перегляди».
            </Text>
          </Stack>
        </div>
      ) : (
        <>
          {/* 4 KPI cards */}
          <div className="obsidian-analyzer-kpi-grid">
            <div className="obsidian-bento-card" style={{ gap: 6, padding: '14px 16px' }}>
              <Text size="xs" c="dimmed" fw={500}>
                Зальоти (≥ 2.5× від медіани)
              </Text>
              <Group gap="xs" align="baseline">
                <Text fw={700} fz={24} className="tabular-nums" style={{ color: 'var(--obsidian-positive)' }}>
                  {formatNumber(summary.hitCount)}
                </Text>
                <Text size="xs" c="dimmed" className="tabular-nums">
                  із {formatNumber(summary.totalVideos)} ({Math.round((summary.hitCount / summary.totalVideos) * 100)}%)
                </Text>
              </Group>
            </div>

            <div className="obsidian-bento-card" style={{ gap: 6, padding: '14px 16px' }}>
              <Text size="xs" c="dimmed" fw={500}>
                Медіана переглядів зрізу
              </Text>
              <Group gap="xs" align="baseline">
                <Text fw={700} fz={24} className="tabular-nums">
                  {formatNumber(summary.medianViews)}
                </Text>
                <Text size="xs" c="dimmed">
                  типове відео
                </Text>
              </Group>
            </div>

            <div className="obsidian-bento-card" style={{ gap: 6, padding: '14px 16px' }}>
              <Text size="xs" c="dimmed" fw={500}>
                Найсильніший заліт
              </Text>
              {summary.topOutlier ? (
                <div>
                  <Group gap={6} align="baseline">
                    <Text fw={700} fz={22} className="tabular-nums" style={{ color: '#fbbf24' }}>
                      {formatOutlierMultiplier(summary.topOutlier.outlierScore)}
                    </Text>
                    <Text size="xs" c="dimmed" className="tabular-nums">
                      ({formatCompactNumber(summary.topOutlier.views)} перегл.)
                    </Text>
                  </Group>
                  <Text size="xs" c="dimmed" truncate mt={2}>
                    {summary.topOutlier.title ?? summary.topOutlier.accountName}
                  </Text>
                </div>
              ) : (
                <Text size="sm" c="dimmed">
                  —
                </Text>
              )}
            </div>

            <div className="obsidian-bento-card" style={{ gap: 6, padding: '14px 16px' }}>
              <Text size="xs" c="dimmed" fw={500}>
                У вашій базі знань
              </Text>
              <Group gap="xs" align="baseline">
                <Text fw={700} fz={24} className="tabular-nums">
                  {formatNumber(summary.annotatedCount)}
                </Text>
                <Text size="xs" c="dimmed" className="tabular-nums">
                  позначено · {formatNumber(summary.favoriteCount)} у ★
                </Text>
              </Group>
            </div>
          </div>

          {/* 2 Insight cards: Tag Stats + Title Length */}
          <div className="obsidian-analyzer-insights-grid">
            <div className="obsidian-bento-card" style={{ gap: 10, padding: '16px 18px' }}>
              <Group justify="space-between" align="center">
                <Group gap={6}>
                  <Tag size={14} color="#fbbf24" aria-hidden="true" />
                  <Text size="sm" fw={600}>
                    Ефективність ваших тегів
                  </Text>
                </Group>
                {selectedTagFilter && (
                  <Button
                    type="button"
                    size="compact-xs"
                    variant="subtle"
                    color="gray"
                    leftSection={<X size={12} />}
                    onClick={() => setSelectedTagFilter(null)}
                  >
                    Скинути тег
                  </Button>
                )}
              </Group>

              {report.tagStats.length === 0 ? (
                <Text size="xs" c="dimmed" lh={1.5}>
                  Натисніть <b>«Теги / Нотатка»</b> біля будь-яких відео нижче (наприклад:
                  байт, конфлікт, нарізка), щоб побачити, які формати реально залітають краще.
                </Text>
              ) : (
                <Stack gap={6}>
                  {report.tagStats.map((stat) => {
                    const isTagActive =
                      selectedTagFilter?.toLocaleLowerCase('uk-UA') ===
                      stat.tag.toLocaleLowerCase('uk-UA');
                    return (
                      <button
                        key={stat.tag}
                        type="button"
                        className={`obsidian-insight-row ${isTagActive ? 'is-active' : ''}`}
                        onClick={() =>
                          setSelectedTagFilter((prev) =>
                            prev?.toLocaleLowerCase('uk-UA') ===
                            stat.tag.toLocaleLowerCase('uk-UA')
                              ? null
                              : stat.tag,
                          )
                        }
                      >
                        <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                          <span className="obsidian-tag-pill">#{stat.tag}</span>
                          <Text size="xs" c="dimmed" className="tabular-nums">
                            {stat.videoCount} відео
                          </Text>
                        </Group>
                        <Group gap={12} wrap="nowrap" className="tabular-nums">
                          <Text size="xs" c="dimmed">
                            мед. {formatCompactNumber(stat.medianViews)}
                          </Text>
                          <Text
                            size="xs"
                            fw={700}
                            style={{
                              color:
                                stat.averageOutlierScore >= 2.0
                                  ? 'var(--obsidian-positive)'
                                  : 'var(--obsidian-fg)',
                            }}
                          >
                            {formatOutlierMultiplier(stat.averageOutlierScore)}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {stat.hitRatePercent}% зал.
                          </Text>
                        </Group>
                      </button>
                    );
                  })}
                </Stack>
              )}
            </div>

            <div className="obsidian-bento-card" style={{ gap: 10, padding: '16px 18px' }}>
              <Group gap={6}>
                <Flame size={14} color="#fbbf24" aria-hidden="true" />
                <Text size="sm" fw={600}>
                  Довжина підписів (авто-статистика)
                </Text>
              </Group>

              <Stack gap={6}>
                {report.titleLengthStats.map((row) => (
                  <div key={row.bucket} className="obsidian-insight-row is-static">
                    <Group gap={8} wrap="nowrap">
                      <Text size="xs" fw={500}>
                        {row.labelUk}
                      </Text>
                      <Text size="xs" c="dimmed" className="tabular-nums">
                        ({row.videoCount})
                      </Text>
                    </Group>
                    {row.videoCount > 0 ? (
                      <Group gap={12} wrap="nowrap" className="tabular-nums">
                        <Text size="xs" c="dimmed">
                          мед. {formatCompactNumber(row.medianViews)}
                        </Text>
                        <Text size="xs" fw={700}>
                          {formatOutlierMultiplier(row.averageOutlierScore)}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {row.hitRatePercent}% зал.
                        </Text>
                      </Group>
                    ) : (
                      <Text size="xs" c="dimmed">
                        —
                      </Text>
                    )}
                  </div>
                ))}
              </Stack>
            </div>
          </div>

          {/* Videos Table Controls */}
          <Group justify="space-between" align="center" gap="xs" wrap="wrap">
            <Group gap={6} wrap="wrap">
              {(
                [
                  ['all', `Усі (${String(summary.totalVideos)})`],
                  ['hit', `Зальоти (${String(summary.hitCount)})`],
                  ['underperform', `Просіли (${String(summary.underperformCount)})`],
                  ['favorite', `Колекція ★ (${String(summary.favoriteCount)})`],
                  ['annotated', `З нотатками (${String(summary.annotatedCount)})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`obsidian-filter-chip ${tierFilter === key ? 'is-active' : ''}`}
                  aria-pressed={tierFilter === key}
                  onClick={() => setTierFilter(key)}
                >
                  {label}
                </button>
              ))}

              {selectedTagFilter && (
                <button
                  type="button"
                  className="obsidian-filter-chip is-active"
                  onClick={() => setSelectedTagFilter(null)}
                >
                  <span>#{selectedTagFilter}</span>
                  <X size={12} />
                </button>
              )}
            </Group>

            <Group gap="xs" wrap="wrap">
              <TextInput
                size="xs"
                w={210}
                radius="md"
                placeholder="Пошук за назвою чи нотаткою..."
                aria-label="Пошук за назвою, тегом чи нотаткою"
                leftSection={<Search size={13} />}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.currentTarget.value)}
              />
              <Select
                size="xs"
                w={175}
                radius="md"
                aria-label="Сортування відео"
                leftSection={<ArrowUpDown size={13} />}
                value={sortBy}
                onChange={(val) => {
                  if (val === 'outlier' || val === 'views' || val === 'date') {
                    setSortBy(val);
                  }
                }}
                data={[
                  { value: 'outlier', label: 'За індексом зальоту' },
                  { value: 'views', label: 'За переглядами' },
                  { value: 'date', label: 'За датою публікації' },
                ]}
              />
            </Group>
          </Group>

          {/* Analyzed Videos Table */}
          <Paper
            radius="lg"
            style={{
              border: '1px solid var(--obsidian-border)',
              backgroundColor: 'var(--obsidian-card)',
              overflow: 'hidden',
            }}
          >
            <ScrollArea>
              <Table
                highlightOnHover
                verticalSpacing="sm"
                horizontalSpacing="md"
                miw={760}
              >
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th style={{ width: 88 }}>Індекс</Table.Th>
                    <Table.Th>Відео, канал і ваші теги</Table.Th>
                    <Table.Th ta="right" style={{ width: 130 }}>
                      Перегляди
                    </Table.Th>
                    <Table.Th ta="right" style={{ width: 155 }}>
                      База знань
                    </Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {filteredItems.length === 0 ? (
                    <Table.Tr>
                      <Table.Td colSpan={4}>
                        <Text ta="center" c="dimmed" py="lg" size="sm">
                          За обраними фільтрами відео не знайдено.
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  ) : (
                    filteredItems.map((item) => (
                      <Table.Tr key={`${String(item.accountId)}-${item.videoKey}`}>
                        <Table.Td className="tabular-nums">
                          <Tooltip
                            label={`У цьому каналі медіана — ${formatNumber(item.channelMedianViews)} перегл.`}
                          >
                            <span
                              className={`obsidian-outlier-badge ${
                                item.tier === 'hit'
                                  ? 'is-hit'
                                  : item.tier === 'underperform'
                                    ? 'is-underperform'
                                    : 'is-normal'
                              }`}
                            >
                              {formatOutlierMultiplier(item.outlierScore)}
                            </span>
                          </Tooltip>
                        </Table.Td>

                        <Table.Td>
                          <Stack gap={4}>
                            {item.url ? (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="obsidian-video-link"
                              >
                                <Text size="sm" fw={600} span>
                                  {item.title ?? 'Без назви'}
                                </Text>
                                <ExternalLink
                                  size={12}
                                  className="obsidian-video-link-icon"
                                  aria-hidden="true"
                                />
                              </a>
                            ) : (
                              <Text size="sm" fw={600}>
                                {item.title ?? 'Без назви'}
                              </Text>
                            )}

                            <Group gap={6} wrap="wrap" align="center">
                              <span
                                className="color-dot"
                                style={{ backgroundColor: PLATFORM_HEX[item.platform] }}
                                aria-hidden="true"
                              />
                              <Text size="xs" c="dimmed">
                                {item.accountName} · {PLATFORM_LABELS[item.platform]}
                                {item.publishedAt
                                  ? ` · ${formatCalendarDateUk(item.publishedAt)}`
                                  : ''}
                              </Text>
                              {item.tags.map((tag) => (
                                <button
                                  key={tag}
                                  type="button"
                                  className="obsidian-tag-pill"
                                  onClick={() => setSelectedTagFilter(tag)}
                                >
                                  #{tag}
                                </button>
                              ))}
                            </Group>

                            {item.note && (
                              <Text size="xs" c="dimmed" fs="italic">
                                {item.note}
                              </Text>
                            )}
                          </Stack>
                        </Table.Td>

                        <Table.Td ta="right" className="tabular-nums">
                          <Text size="sm" fw={700}>
                            {formatNumber(item.views)}
                          </Text>
                          <Text size="xs" c="dimmed">
                            мед. {formatCompactNumber(item.channelMedianViews)}
                          </Text>
                        </Table.Td>

                        <Table.Td ta="right">
                          <Group gap={6} justify="flex-end" wrap="nowrap">
                            <Tooltip
                              label={
                                item.isFavorite
                                  ? 'Прибрати з колекції зальотів'
                                  : 'Зберегти у колекцію зальотів'
                              }
                            >
                              <ActionIcon
                                type="button"
                                variant={item.isFavorite ? 'light' : 'subtle'}
                                color={item.isFavorite ? 'yellow' : 'gray'}
                                size="sm"
                                aria-label="Додати в колекцію зальотів"
                                aria-pressed={item.isFavorite}
                                onClick={() => void handleToggleFavorite(item)}
                              >
                                <Star
                                  size={14}
                                  fill={item.isFavorite ? '#fbbf24' : 'none'}
                                />
                              </ActionIcon>
                            </Tooltip>

                            <Button
                              type="button"
                              size="compact-xs"
                              variant="default"
                              leftSection={<Tag size={12} />}
                              onClick={() => openTagEditor(item)}
                            >
                              {item.tags.length > 0 || item.note ? 'Змінити' : 'Теги'}
                            </Button>
                          </Group>
                        </Table.Td>
                      </Table.Tr>
                    ))
                  )}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </Paper>
        </>
      )}

      {/* Quick Tag & Note Modal */}
      <Modal
        opened={editingItem !== null}
        onClose={() => setEditingItem(null)}
        centered
        size="md"
        title={
          <Group gap={8}>
            <Tag size={16} />
            <Text fw={700} size="sm" lineClamp={1}>
              {editingItem?.title ?? 'Теги та нотатка'}
            </Text>
          </Group>
        }
      >
        <Stack gap="md">
          <div>
            <Text size="xs" fw={600} mb={6}>
              Формати та тригери (натисніть, щоб обрати):
            </Text>
            <Group gap={6} wrap="wrap">
              {allSelectableTags.map((tag) => {
                const selected = draftTags.some(
                  (t) => t.toLocaleLowerCase('uk-UA') === tag.toLocaleLowerCase('uk-UA'),
                );
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`obsidian-filter-chip ${selected ? 'is-active' : ''}`}
                    aria-pressed={selected}
                    onClick={() => toggleDraftTag(tag)}
                  >
                    #{tag}
                  </button>
                );
              })}
            </Group>
          </div>

          <Group gap="xs" align="flex-end">
            <TextInput
              flex={1}
              size="xs"
              label="Додати свій тег"
              placeholder="Наприклад: провокація, реакція, дует..."
              value={draftCustomTag}
              onChange={(e) => setDraftCustomTag(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomDraftTag();
                }
              }}
            />
            <Button
              type="button"
              size="xs"
              variant="default"
              leftSection={<Plus size={13} />}
              onClick={addCustomDraftTag}
            >
              Додати
            </Button>
          </Group>

          <Textarea
            size="xs"
            minRows={3}
            maxRows={5}
            maxLength={500}
            label="Чому зайшло або що спрацювало (для себе)"
            placeholder="Наприклад: сильний хук у перші 2 сек, емоційна суперечка у заголовку..."
            value={draftNote}
            onChange={(e) => setDraftNote(e.currentTarget.value)}
          />

          <Group justify="space-between" align="center">
            <Button
              type="button"
              size="xs"
              variant={draftFavorite ? 'light' : 'subtle'}
              color={draftFavorite ? 'yellow' : 'gray'}
              leftSection={
                <Star size={14} fill={draftFavorite ? '#fbbf24' : 'none'} />
              }
              onClick={() => setDraftFavorite((prev) => !prev)}
            >
              {draftFavorite ? 'У колекції зальотів' : 'Додати в колекцію ★'}
            </Button>

            <Group gap="xs">
              <Button
                type="button"
                size="xs"
                variant="default"
                disabled={isSavingAnnotation}
                onClick={() => setEditingItem(null)}
              >
                Скасувати
              </Button>
              <Button
                type="button"
                size="xs"
                loading={isSavingAnnotation}
                onClick={() => void handleSaveAnnotation()}
              >
                Зберегти
              </Button>
            </Group>
          </Group>

          {annotationError && (
            <Text size="xs" c="red" role="alert">
              {annotationError}
            </Text>
          )}
        </Stack>
      </Modal>
    </Stack>
  );
}
