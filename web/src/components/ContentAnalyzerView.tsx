import {
  ActionIcon,
  Alert,
  Badge,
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
  Tabs,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from '@mantine/core';
import {
  AlertCircle,
  ArrowUpDown,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  KeyRound,
  ListVideo,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Star,
  Tag,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  ApiRequestError,
  fetchContentAnalyzer,
  fetchScopeAiSummary,
  fetchVideoAiReview,
  generateScopeAiSummary,
  generateVideoAiReview,
  saveVideoAnnotation,
} from '../api';
import type {
  AccountOverview,
  AnalyzedVideoItem,
  ContentAnalyzerResponse,
  GeminiModelId,
  Platform,
  ScopeAiSummaryResult,
  StoredAiAnalysis,
  VideoAiReviewResult,
} from '../types';
import { selectVideosForScopeReview } from '../utils/analyzerSelection';
import { copyTextToClipboard } from '../utils/browserActions';
import {
  extractIsoCalendarDate,
  formatCalendarDateUk,
  resolveDateFilterRange,
  type VideoDateFilter,
  type VideoDatePreset,
} from '../utils/dateFilter';
import {
  formatCompactNumber,
  formatDateTime,
  formatNumber,
  PLATFORM_HEX,
  PLATFORM_LABELS,
} from '../utils/format';
import type { ActiveFolderFilter } from './FolderSidebar';
import { ViralPlaybookTab } from './ViralPlaybookTab';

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

interface ScopeAiProgressState {
  stage: 'watching' | 'synthesizing';
  current: number;
  total: number;
  currentLabel: string;
  skipped: number;
}

export interface ContentAnalyzerViewProps {
  activeFilter: ActiveFolderFilter;
  activeFolderColor?: string;
  hasFolders: boolean;
  onResetFolderFilter: () => void;
  sectionTitle: string;
  folderScopedAccounts: readonly AccountOverview[];
  datePreset: VideoDatePreset;
  fromDate: string;
  toDate: string;
  onChangeDatePreset: (preset: VideoDatePreset) => void;
  onChangeFromDate: (val: string) => void;
  onChangeToDate: (val: string) => void;
  onOpenSettings: () => void;
  refreshTrigger: number;
}

const MODEL_SHORT_LABELS: Readonly<Record<GeminiModelId, string>> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash-Lite',
  'gemini-4-neon': 'Gemini 4 Neon',
};

function formatModelLabel(modelId: string): string {
  return (MODEL_SHORT_LABELS as Record<string, string>)[modelId] ?? modelId;
}

function formatOutlierMultiplier(score: number): string {
  if (score <= 0) {
    return '0×';
  }
  return `${score >= 10 ? score.toFixed(0) : score.toFixed(1)}×`;
}

export function ContentAnalyzerView({
  activeFilter,
  activeFolderColor,
  hasFolders,
  onResetFolderFilter,
  sectionTitle,
  folderScopedAccounts,
  datePreset,
  fromDate,
  toDate,
  onChangeDatePreset,
  onChangeFromDate,
  onChangeToDate,
  onOpenSettings,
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

  const [hasGeminiApiKey, setHasGeminiApiKey] = useState<boolean | null>(null);
  const [configuredModel, setConfiguredModel] =
    useState<GeminiModelId>('gemini-4-hydrogen');
  const [scopeAiAnalysis, setScopeAiAnalysis] =
    useState<StoredAiAnalysis<ScopeAiSummaryResult> | null>(null);
  const [isLoadingScopeAi, setIsLoadingScopeAi] = useState(false);
  const [scopeProgress, setScopeProgress] = useState<ScopeAiProgressState | null>(
    null,
  );
  const [scopeAiError, setScopeAiError] = useState<string | null>(null);
  const [scopeStopNotice, setScopeStopNotice] = useState<string | null>(null);
  const scopeCancelRef = useRef(false);

  const [aiVideoItem, setAiVideoItem] = useState<AnalyzedVideoItem | null>(null);
  const [videoAiAnalysis, setVideoAiAnalysis] =
    useState<StoredAiAnalysis<VideoAiReviewResult> | null>(null);
  const [isLoadingVideoAi, setIsLoadingVideoAi] = useState(false);
  const [videoAiError, setVideoAiError] = useState<string | null>(null);
  const [isApplyingAiTags, setIsApplyingAiTags] = useState(false);

  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<'ai' | 'videos' | 'viral'>(
    'ai',
  );
  const [visibleRowsCount, setVisibleRowsCount] = useState(60);
  const [activeAiSection, setActiveAiSection] = useState<
    'verdict' | 'works' | 'fails' | 'ideas'
  >('verdict');
  const [copiedIdeaIdx, setCopiedIdeaIdx] = useState<number | null>(null);

  const requestSeqRef = useRef(0);

  const handleCopyIdea = async (idx: number, text: string): Promise<void> => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedIdeaIdx(idx);
      setTimeout(() => {
        setCopiedIdeaIdx((prev) => (prev === idx ? null : prev));
      }, 1800);
    }
  };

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

  const scopeCacheKey = useMemo(() => {
    const folderPart =
      activeFilter.kind === 'folder'
        ? `f:${String(activeFilter.folderId)}`
        : activeFilter.kind === 'unassigned'
          ? 'f:unassigned'
          : 'f:all';
    const fromPart = resolvedPeriod.from ?? '*';
    const toPart = resolvedPeriod.to ?? '*';
    return `scope:${folderPart}:a:${selectedAccountId}:p:${selectedPlatform}:${fromPart}:${toPart}`;
  }, [
    activeFilter,
    selectedAccountId,
    selectedPlatform,
    resolvedPeriod.from,
    resolvedPeriod.to,
  ]);

  useEffect(() => {
    let cancelled = false;
    setScopeAiError(null);
    setScopeStopNotice(null);
    fetchScopeAiSummary(scopeCacheKey)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setHasGeminiApiKey(res.hasGeminiApiKey);
        setConfiguredModel(res.configuredModel);
        setScopeAiAnalysis(res.analysis);
      })
      .catch(() => {
        // Keep current status on silent check error
      });
    return () => {
      cancelled = true;
    };
  }, [scopeCacheKey, refreshTrigger]);

  const handleGenerateScopeAi = async (_forceRefresh = false): Promise<void> => {
    scopeCancelRef.current = false;
    setScopeAiError(null);
    setScopeStopNotice(null);
    setIsLoadingScopeAi(true);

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
      const selection = selectVideosForScopeReview(report?.items ?? [], 3, 2);
      const toWatch = selection.ordered.filter(({ item }) => !item.hasAiReview);
      const totalSteps = toWatch.length + 1;
      let watchedIdx = 0;
      let skippedCount = 0;

      if (selection.ordered.length > 0) {
        for (const { item, role } of selection.ordered) {
          if (scopeCancelRef.current) {
            break;
          }
          if (item.hasAiReview) {
            continue;
          }
          watchedIdx += 1;
          const rolePrefix = role === 'hit' ? 'сильне відео' : 'слабше відео';
          setScopeProgress({
            stage: 'watching',
            current: watchedIdx,
            total: totalSteps,
            currentLabel: `Дивимось ${rolePrefix}: ${item.title ?? item.accountName}`,
            skipped: skippedCount,
          });
          try {
            await generateVideoAiReview({
              accountId: item.accountId,
              videoKey: item.videoKey,
              forceRefresh: false,
            });
          } catch (videoError) {
            if (
              videoError instanceof ApiRequestError &&
              (videoError.code === 'GEMINI_AUTH_ERROR' ||
                videoError.code === 'GEMINI_KEY_MISSING' ||
                videoError.status === 401)
            ) {
              throw videoError;
            }
            skippedCount += 1;
          }
        }
      }

      if (scopeCancelRef.current) {
        setScopeStopNotice(
          'Аналіз зупинено. Уже переглянуті відео збережено й не завантажуватимуться повторно.',
        );
        await loadReport();
        return;
      }

      setScopeProgress({
        stage: 'synthesizing',
        current: totalSteps,
        total: totalSteps,
        currentLabel: 'Формуємо головний висновок по змісту відео…',
        skipped: skippedCount,
      });

      const res = await generateScopeAiSummary({
        cacheKey: scopeCacheKey,
        scopeTitle: resolvedPeriod.periodLabelUk
          ? `${sectionTitle} (${resolvedPeriod.periodLabelUk})`
          : sectionTitle,
        ...(resolvedPeriod.from ? { from: resolvedPeriod.from } : {}),
        ...(resolvedPeriod.to ? { to: resolvedPeriod.to } : {}),
        ...(folderParam !== undefined ? { folderId: folderParam } : {}),
        ...(accountIdParam !== undefined ? { accountId: accountIdParam } : {}),
        ...(platformParam !== undefined ? { platform: platformParam } : {}),
        forceRefresh: true,
      });
      setScopeAiAnalysis(res.analysis);
      await loadReport();
    } catch (error) {
      setScopeAiError(
        error instanceof Error
          ? error.message
          : 'Не вдалося виконати AI-підсумок через Gemini.',
      );
    } finally {
      setScopeProgress(null);
      setIsLoadingScopeAi(false);
    }
  };

  const openVideoAiModal = async (item: AnalyzedVideoItem): Promise<void> => {
    setAiVideoItem(item);
    setVideoAiAnalysis(null);
    setVideoAiError(null);
    setIsLoadingVideoAi(true);
    try {
      const res = await fetchVideoAiReview(item.accountId, item.videoKey);
      setHasGeminiApiKey(res.hasGeminiApiKey);
      setConfiguredModel(res.configuredModel);
      setVideoAiAnalysis(res.analysis);
    } catch (error) {
      setVideoAiError(
        error instanceof Error
          ? error.message
          : 'Не вдалося перевірити AI-розбір для цього відео.',
      );
    } finally {
      setIsLoadingVideoAi(false);
    }
  };

  const handleGenerateVideoAi = async (forceRefresh = false): Promise<void> => {
    if (!aiVideoItem) {
      return;
    }
    setVideoAiError(null);
    setIsLoadingVideoAi(true);
    try {
      const res = await generateVideoAiReview({
        accountId: aiVideoItem.accountId,
        videoKey: aiVideoItem.videoKey,
        forceRefresh,
      });
      setVideoAiAnalysis(res.analysis);
    } catch (error) {
      setVideoAiError(
        error instanceof Error
          ? error.message
          : 'Не вдалося розібрати це відео через Gemini.',
      );
    } finally {
      setIsLoadingVideoAi(false);
    }
  };

  const handleApplySuggestedTags = async (): Promise<void> => {
    if (!aiVideoItem || !videoAiAnalysis) {
      return;
    }
    const mergedTags = [...aiVideoItem.tags];
    for (const suggested of videoAiAnalysis.result.suggestedTags) {
      const exists = mergedTags.some(
        (t) => t.toLocaleLowerCase('uk-UA') === suggested.toLocaleLowerCase('uk-UA'),
      );
      if (!exists) {
        mergedTags.push(suggested);
      }
    }
    setIsApplyingAiTags(true);
    try {
      await saveVideoAnnotation({
        accountId: aiVideoItem.accountId,
        videoKey: aiVideoItem.videoKey,
        tags: mergedTags,
        note: aiVideoItem.note || videoAiAnalysis.result.baitTrigger.slice(0, 220),
        isFavorite: aiVideoItem.isFavorite,
      });
      await loadReport();
    } finally {
      setIsApplyingAiTags(false);
    }
  };

  const loadReport = useCallback(
    async (signal?: AbortSignal) => {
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
        const data = await fetchContentAnalyzer(
          {
            ...(resolvedPeriod.from ? { from: resolvedPeriod.from } : {}),
            ...(resolvedPeriod.to ? { to: resolvedPeriod.to } : {}),
            ...(folderParam !== undefined ? { folderId: folderParam } : {}),
            ...(accountIdParam !== undefined ? { accountId: accountIdParam } : {}),
            ...(platformParam !== undefined ? { platform: platformParam } : {}),
          },
          signal,
        );
        if (seq === requestSeqRef.current) {
          setReport(data);
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          return;
        }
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
    },
    [
      activeFilter,
      selectedAccountId,
      selectedPlatform,
      resolvedPeriod.from,
      resolvedPeriod.to,
    ],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadReport(controller.signal);
    return () => controller.abort();
  }, [loadReport, refreshTrigger]);

  const accountSelectData = useMemo(
    () => [
      {
        value: 'all',
        label:
          activeFilter.kind === 'folder'
            ? `Усі в «${sectionTitle}» (${String(folderScopedAccounts.length)})`
            : `Усі сторінки (${String(folderScopedAccounts.length)})`,
      },
      ...folderScopedAccounts.map(({ account }) => ({
        value: String(account.id),
        label: `${account.name} (${PLATFORM_LABELS[account.platform]})`,
      })),
    ],
    [activeFilter.kind, sectionTitle, folderScopedAccounts],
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

  useEffect(() => {
    setVisibleRowsCount(60);
  }, [
    tierFilter,
    selectedTagFilter,
    searchQuery,
    sortBy,
    activeFilter,
    selectedAccountId,
    selectedPlatform,
    datePreset,
    fromDate,
    toDate,
  ]);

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
            <Group gap={8} align="center" wrap="wrap">
              <Sparkles size={16} color="#fbbf24" aria-hidden="true" />
              <Text fw={700} size="md">
                Розбір відео
              </Text>
              {(activeFilter.kind === 'folder' || activeFilter.kind === 'unassigned') && (
                <span className="obsidian-scope-pill">
                  {activeFilter.kind === 'folder' && activeFolderColor && (
                    <span
                      className="color-dot"
                      style={{
                        backgroundColor: `var(--mantine-color-${activeFolderColor}-6)`,
                      }}
                      aria-hidden="true"
                    />
                  )}
                  <span>{sectionTitle}</span>
                  {activeFilter.kind === 'folder' && (
                    <button
                      type="button"
                      className="obsidian-scope-pill-clear"
                      aria-label="Показати всі сторінки"
                      title="Показати всі сторінки"
                      onClick={onResetFolderFilter}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  )}
                </span>
              )}
              {isLoading && report !== null && (
                <Group gap={6} wrap="nowrap">
                  <Loader size={12} />
                  <Text size="xs" c="dimmed">
                    Оновлюємо…
                  </Text>
                </Group>
              )}
            </Group>
            <Text size="xs" c="dimmed" mt={4}>
              {activeFilter.kind === 'folder'
                ? `Аналізуємо тільки папку «${sectionTitle}».`
                : 'Що саме працює у ваших відео, а що просідає.'}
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
              У цьому виборі ще немає відео
            </Text>
            <Text size="sm" c="dimmed">
              Оберіть інший період, папку або порахуйте сторінки на вкладці «Перегляди».
            </Text>
          </Stack>
        </div>
      ) : (
        <Stack
          gap={14}
          style={{
            opacity: isLoading && report ? 0.62 : 1,
            transition: 'opacity 150ms ease',
          }}
        >
          {/* Calm 3-Metric Strip */}
          <div className="obsidian-analyzer-strip" aria-label="Ключові цифри">
            <Tooltip label="Набрали у 2.5+ раза більше, ніж зазвичай на каналі">
              <div className="obsidian-analyzer-strip-item">
                <Text size="xs" c="dimmed">
                  Успішні відео:
                </Text>
                <Text
                  size="sm"
                  fw={700}
                  className="tabular-nums"
                  style={{ color: 'var(--obsidian-positive)' }}
                >
                  {formatNumber(summary.hitCount)} із {formatNumber(summary.totalVideos)} (
                  {Math.round((summary.hitCount / summary.totalVideos) * 100)}%)
                </Text>
              </div>
            </Tooltip>

            <Tooltip label="Типова кількість переглядів одного відео">
              <div className="obsidian-analyzer-strip-item">
                <Text size="xs" c="dimmed">
                  Зазвичай набирає:
                </Text>
                <Text size="sm" fw={700} className="tabular-nums">
                  {formatNumber(summary.medianViews)}
                </Text>
              </div>
            </Tooltip>

            {summary.topOutlier && (
              <Tooltip label="Найсильніший результат відносно норми каналу">
                <div className="obsidian-analyzer-strip-item">
                  <Text size="xs" c="dimmed">
                    Рекордне відео:
                  </Text>
                  <Text
                    size="sm"
                    fw={700}
                    className="tabular-nums"
                    style={{ color: '#fbbf24' }}
                  >
                    {formatOutlierMultiplier(summary.topOutlier.outlierScore)} (
                    {formatCompactNumber(summary.topOutlier.views)})
                  </Text>
                </div>
              </Tooltip>
            )}
          </div>

          {/* Monotask Main Switch: AI Summary vs Video List */}
          <Tabs
            value={activeWorkspaceTab}
            onChange={(val) => {
              if (val === 'ai' || val === 'videos' || val === 'viral') {
                setActiveWorkspaceTab(val);
              }
            }}
          >
            <Tabs.List mb="md">
              <Tabs.Tab value="ai" leftSection={<Sparkles size={14} />}>
                Головне від AI
              </Tabs.Tab>
              <Tabs.Tab value="videos" leftSection={<ListVideo size={14} />}>
                Усі відео ({formatNumber(summary.totalVideos)})
              </Tabs.Tab>
              <Tabs.Tab value="viral" leftSection={<Flame size={14} />}>
                Формула хітів
              </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="ai">
              <Stack gap="md">
                {/* 1-Click Gemini AI Summary Card */}
                <div className="obsidian-ai-card">
                  {hasGeminiApiKey === false ? (
                    <Group justify="space-between" align="center" gap="md" wrap="wrap">
                      <Stack gap={4} style={{ flex: 1, minWidth: 260 }}>
                        <Group gap={6}>
                          <Sparkles size={16} color="#fbbf24" aria-hidden="true" />
                          <Text size="sm" fw={700}>
                            Підключіть Gemini API для аналізу відео
                          </Text>
                        </Group>
                        <Text size="xs" c="dimmed" lh={1.5}>
                          Вставте безкоштовний ключ із{' '}
                          <a
                            href="https://aistudio.google.com/apikey"
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: '#fbbf24' }}
                          >
                            Google AI Studio
                          </a>{' '}
                          — і AI подивиться ваші ролики, пояснить що працює та дасть 5 ідей.
                        </Text>
                      </Stack>

                      <Button
                        type="button"
                        size="xs"
                        leftSection={<KeyRound size={14} />}
                        onClick={onOpenSettings}
                      >
                        Підключити Gemini API
                      </Button>
                    </Group>
                  ) : (
                    <>
                      <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                        <div>
                          <Group gap={8} wrap="wrap" align="center">
                            <Sparkles size={16} color="#fbbf24" aria-hidden="true" />
                            <Text size="sm" fw={700}>
                              Головне від AI
                            </Text>
                            <Badge size="xs" variant="light" color="gray">
                              {formatModelLabel(
                                scopeAiAnalysis?.modelUsed ?? configuredModel,
                              )}
                            </Badge>
                            {scopeAiAnalysis?.fallbackUsed && (
                              <span className="obsidian-ai-fallback-pill">
                                Інша модель
                              </span>
                            )}
                          </Group>
                          <Text size="xs" c="dimmed" mt={2}>
                            {scopeAiAnalysis
                              ? (scopeAiAnalysis.result.reviewedVideosCount ?? 0) > 0
                                ? `Оновлено ${formatDateTime(scopeAiAnalysis.createdAt)} · AI переглянув ${String(scopeAiAnalysis.result.reviewedVideosCount)} відео (${String(scopeAiAnalysis.result.reviewedHitsCount ?? 0)} сильних + ${String(scopeAiAnalysis.result.reviewedUnderperformCount ?? 0)} слабших)`
                                : `Оновлено ${formatDateTime(scopeAiAnalysis.createdAt)} · з ${formatNumber(scopeAiAnalysis.videoCount)} відео`
                              : 'AI подивиться 3 найсильніших і 2 слабших відео, порівняє їхній зміст і підкаже, що знімати далі.'}
                          </Text>
                        </div>

                        <Group gap="xs" wrap="nowrap">
                          <Button
                            type="button"
                            size="xs"
                            variant={scopeAiAnalysis ? 'default' : 'filled'}
                            leftSection={
                              scopeAiAnalysis ? (
                                <RefreshCw size={13} />
                              ) : (
                                <Sparkles size={13} />
                              )
                            }
                            loading={isLoadingScopeAi}
                            onClick={() =>
                              void handleGenerateScopeAi(Boolean(scopeAiAnalysis))
                            }
                          >
                            {scopeAiAnalysis ? 'Оновити' : 'Проаналізувати відео'}
                          </Button>
                          <Tooltip label="Налаштування Gemini API">
                            <ActionIcon
                              type="button"
                              variant="subtle"
                              color="gray"
                              size="md"
                              aria-label="Налаштування Gemini API"
                              onClick={onOpenSettings}
                            >
                              <Settings size={15} />
                            </ActionIcon>
                          </Tooltip>
                        </Group>
                      </Group>

                      {scopeProgress && (
                        <div className="obsidian-progress-bar-card" role="status" aria-live="polite">
                          <Group justify="space-between" align="center" gap="xs" wrap="wrap">
                            <Group gap={8} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                              <Loader size={13} color="yellow" style={{ flexShrink: 0 }} />
                              <Text size="xs" fw={500} truncate>
                                {scopeProgress.currentLabel}
                              </Text>
                            </Group>
                            <Group gap={8} wrap="nowrap">
                              {scopeProgress.skipped > 0 && (
                                <Text size="xs" c="dimmed">
                                  пропущено {scopeProgress.skipped}
                                </Text>
                              )}
                              <Text size="xs" c="dimmed" className="tabular-nums">
                                {scopeProgress.current} / {scopeProgress.total}
                              </Text>
                              <Button
                                type="button"
                                size="compact-xs"
                                variant="subtle"
                                color="gray"
                                onClick={() => {
                                  scopeCancelRef.current = true;
                                }}
                              >
                                Зупинити
                              </Button>
                            </Group>
                          </Group>
                          <div className="obsidian-progress-track" aria-hidden="true">
                            <div
                              className="obsidian-progress-fill"
                              style={{
                                width: `${String(
                                  Math.max(
                                    8,
                                    Math.round(
                                      (scopeProgress.current /
                                        Math.max(1, scopeProgress.total)) *
                                        100,
                                    ),
                                  ),
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      )}

                      {scopeStopNotice && (
                        <Alert
                          color="gray"
                          variant="light"
                          radius="md"
                          p="xs"
                          withCloseButton
                          closeButtonLabel="Закрити повідомлення"
                          onClose={() => setScopeStopNotice(null)}
                        >
                          <Text size="xs">{scopeStopNotice}</Text>
                        </Alert>
                      )}

                      {scopeAiError && (
                        <Alert color="orange" variant="light" radius="md" p="xs">
                          <Text size="xs">{scopeAiError}</Text>
                        </Alert>
                      )}

                      {scopeAiAnalysis && (
                        <Stack gap="sm">
                          <SegmentedControl
                            size="xs"
                            radius="md"
                            value={activeAiSection}
                            onChange={(val) => {
                              if (
                                val === 'verdict' ||
                                val === 'works' ||
                                val === 'fails' ||
                                val === 'ideas'
                              ) {
                                setActiveAiSection(val);
                              }
                            }}
                            data={[
                              { value: 'verdict', label: 'Головне' },
                              { value: 'works', label: 'Що працює' },
                              { value: 'fails', label: 'Що не заходить' },
                              {
                                value: 'ideas',
                                label: `Ідеї (${String(scopeAiAnalysis.result.nextIdeas.length)})`,
                              },
                            ]}
                          />

                          {activeAiSection === 'verdict' && (
                            <Stack gap="sm">
                              <div className="obsidian-ai-subbox">
                                <Text size="xs" fw={700} c="dimmed">
                                  Короткий висновок
                                </Text>
                                <Text size="sm" lh={1.6}>
                                  {scopeAiAnalysis.result.verdict}
                                </Text>
                              </div>

                              <div className="obsidian-ai-subbox">
                                <Text size="xs" fw={700} style={{ color: '#fbbf24' }}>
                                  Що зробити цього тижня
                                </Text>
                                <Stack gap={8}>
                                  {scopeAiAnalysis.result.actionPlan.map((step, idx) => (
                                    <Text key={idx} size="sm" lh={1.5}>
                                      <b>{idx + 1}.</b> {step}
                                    </Text>
                                  ))}
                                </Stack>
                              </div>
                            </Stack>
                          )}

                          {activeAiSection === 'works' && (
                            <Stack gap={8}>
                              {scopeAiAnalysis.result.whatWorks.map((item, idx) => (
                                <div key={idx} className="obsidian-ai-subbox">
                                  <Text
                                    size="sm"
                                    fw={600}
                                    style={{ color: 'var(--obsidian-positive)' }}
                                  >
                                    {item.pattern}
                                  </Text>
                                  <Text size="xs" c="dimmed" lh={1.55}>
                                    {item.evidence}
                                  </Text>
                                </div>
                              ))}
                            </Stack>
                          )}

                          {activeAiSection === 'fails' && (
                            <Stack gap={8}>
                              {scopeAiAnalysis.result.whatFails.map((item, idx) => (
                                <div key={idx} className="obsidian-ai-subbox">
                                  <Text size="sm" fw={600} style={{ color: '#f87171' }}>
                                    {item.issue}
                                  </Text>
                                  <Text size="xs" c="dimmed" lh={1.55}>
                                    {item.evidence}
                                  </Text>
                                </div>
                              ))}
                            </Stack>
                          )}

                          {activeAiSection === 'ideas' && (
                            <Stack gap={8}>
                              {scopeAiAnalysis.result.nextIdeas.map((idea, idx) => {
                                const isCopied = copiedIdeaIdx === idx;
                                return (
                                  <div key={idx} className="obsidian-ai-idea-row">
                                    <div style={{ minWidth: 0 }}>
                                      <Text size="sm" fw={600}>
                                        {idx + 1}. {idea.title}
                                      </Text>
                                      <Text size="xs" c="dimmed" mt={2} lh={1.5}>
                                        {idea.why}
                                      </Text>
                                    </div>

                                    <Tooltip label="Скопіювати ідею">
                                      <ActionIcon
                                        type="button"
                                        size="sm"
                                        variant="subtle"
                                        color={isCopied ? 'teal' : 'gray'}
                                        aria-label={`Скопіювати ідею ${String(idx + 1)}`}
                                        onClick={() => void handleCopyIdea(idx, idea.title)}
                                      >
                                        {isCopied ? <Check size={14} /> : <Copy size={14} />}
                                      </ActionIcon>
                                    </Tooltip>
                                  </div>
                                );
                              })}
                            </Stack>
                          )}
                        </Stack>
                      )}
                    </>
                  )}
                </div>

                {/* Math Auto-Insights: visible right away before first AI summary, collapsed cleanly after */}
                {report.autoInsights.length > 0 &&
                  (scopeAiAnalysis ? (
                    <details className="yt-info-details">
                      <summary>
                        Факти по цифрах ({report.autoInsights.length})
                      </summary>
                      <div className="obsidian-auto-insights-grid" style={{ marginTop: 8 }}>
                        {report.autoInsights.map((insight) => (
                          <div
                            key={insight.id}
                            className={`obsidian-auto-insight ${
                              insight.kind === 'positive' ? 'is-positive' : ''
                            }`}
                          >
                            <Text size="xs" fw={700}>
                              {insight.title}
                            </Text>
                            <Text size="xs" c="dimmed" lh={1.45}>
                              {insight.detail}
                            </Text>
                          </div>
                        ))}
                      </div>
                    </details>
                  ) : (
                    <div
                      className="obsidian-bento-card"
                      style={{ gap: 10, padding: '16px 18px' }}
                    >
                      <Group gap={6}>
                        <CheckCircle2 size={15} color="#34d399" aria-hidden="true" />
                        <Text size="sm" fw={600}>
                          Факти по цифрах
                        </Text>
                      </Group>

                      <div className="obsidian-auto-insights-grid">
                        {report.autoInsights.map((insight) => (
                          <div
                            key={insight.id}
                            className={`obsidian-auto-insight ${
                              insight.kind === 'positive' ? 'is-positive' : ''
                            }`}
                          >
                            <Text size="xs" fw={700}>
                              {insight.title}
                            </Text>
                            <Text size="xs" c="dimmed" lh={1.45}>
                              {insight.detail}
                            </Text>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="videos">
              <Stack gap="md">
                {report.tagStats.length > 0 && (
                  <div
                    className="obsidian-bento-card"
                    style={{ gap: 10, padding: '14px 16px' }}
                  >
                    <Group justify="space-between" align="center">
                      <Group gap={6}>
                        <Tag size={14} color="#fbbf24" aria-hidden="true" />
                        <Text size="sm" fw={600}>
                          Як працюють ваші теги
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
                                зазвичай {formatCompactNumber(stat.medianViews)}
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
                                {stat.hitRatePercent}% хітів
                              </Text>
                            </Group>
                          </button>
                        );
                      })}
                    </Stack>
                  </div>
                )}

                {/* Videos Table Controls */}
          <Group justify="space-between" align="center" gap="xs" wrap="wrap">
            <Group gap={6} wrap="wrap">
              {(
                [
                  ['all', `Усі (${String(summary.totalVideos)})`],
                  ['hit', `Хіти (${String(summary.hitCount)})`],
                  ['underperform', `Слабкі (${String(summary.underperformCount)})`],
                  ['favorite', `Обрані ★ (${String(summary.favoriteCount)})`],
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
                  { value: 'outlier', label: 'Спочатку найкращі' },
                  { value: 'views', label: 'Найбільше переглядів' },
                  { value: 'date', label: 'Найновіші' },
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
            <ScrollArea mah={620}>
              <Table
                highlightOnHover
                stickyHeader
                verticalSpacing="sm"
                horizontalSpacing="md"
                miw={640}
              >
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th style={{ width: 72 }}>Сила</Table.Th>
                    <Table.Th>Відео</Table.Th>
                    <Table.Th ta="right" style={{ width: 112 }}>
                      Перегляди
                    </Table.Th>
                    <Table.Th ta="right" style={{ width: 165 }}>
                      Дії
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
                    filteredItems.slice(0, visibleRowsCount).map((item, idx) => (
                      <Table.Tr
                        key={`${String(item.accountId)}-${item.videoKey}`}
                        className={idx >= 15 ? 'obsidian-deferred-row' : undefined}
                      >
                        <Table.Td className="tabular-nums">
                          <Tooltip
                            label={`Зазвичай на цьому каналі — ${formatNumber(item.channelMedianViews)} перегл.`}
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
                            норма {formatCompactNumber(item.channelMedianViews)}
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
                              variant={item.hasAiReview ? 'light' : 'subtle'}
                              color={item.hasAiReview ? 'yellow' : 'gray'}
                              leftSection={<Sparkles size={12} />}
                              onClick={() => void openVideoAiModal(item)}
                            >
                              {item.hasAiReview ? 'Розбір ✓' : 'AI-розбір'}
                            </Button>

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

          {filteredItems.length > visibleRowsCount && (
            <Group justify="center" gap="xs">
              <Button
                type="button"
                size="xs"
                variant="default"
                onClick={() => setVisibleRowsCount((n) => n + 60)}
              >
                Показати ще {Math.min(60, filteredItems.length - visibleRowsCount)}{' '}
                (залишилось {filteredItems.length - visibleRowsCount})
              </Button>
              <Button
                type="button"
                size="xs"
                variant="subtle"
                color="gray"
                onClick={() => setVisibleRowsCount(filteredItems.length)}
              >
                Показати всі ({filteredItems.length})
              </Button>
            </Group>
          )}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="viral">
              <ViralPlaybookTab
                items={report.items}
                scopeCacheKey={scopeCacheKey}
                scopeTitle={sectionTitle}
                activeFilter={activeFilter}
                selectedAccountId={selectedAccountId}
                selectedPlatform={selectedPlatform}
                resolvedPeriod={resolvedPeriod}
                hasGeminiApiKey={hasGeminiApiKey}
                configuredModel={configuredModel}
                onOpenSettings={onOpenSettings}
                onOpenVideoReview={(item) => void openVideoAiModal(item)}
                onReviewsUpdated={() => loadReport()}
                refreshTrigger={refreshTrigger}
              />
            </Tabs.Panel>
          </Tabs>
        </Stack>
      )}

      {/* Video AI Multimodal Review Modal */}
      <Modal
        opened={aiVideoItem !== null}
        onClose={() => setAiVideoItem(null)}
        centered
        size="lg"
        title={
          <Group gap={8}>
            <Sparkles size={16} color="#fbbf24" />
            <Text fw={700} size="sm" lineClamp={1}>
              AI-розбір ролика: {aiVideoItem?.title ?? 'Без назви'}
            </Text>
          </Group>
        }
      >
        {aiVideoItem && (
          <Stack gap="md">
            <Group justify="space-between" align="center" wrap="wrap" gap="xs">
              <Text size="xs" c="dimmed" className="tabular-nums">
                {aiVideoItem.accountName} · {PLATFORM_LABELS[aiVideoItem.platform]} ·{' '}
                {formatNumber(aiVideoItem.views)} перегл. (
                {formatOutlierMultiplier(aiVideoItem.outlierScore)})
              </Text>
              {videoAiAnalysis && (
                <Group gap={6}>
                  <Badge size="xs" variant="light" color="gray">
                    {formatModelLabel(videoAiAnalysis.modelUsed)}
                  </Badge>
                  {videoAiAnalysis.fallbackUsed && (
                    <span className="obsidian-ai-fallback-pill">Резервна модель</span>
                  )}
                </Group>
              )}
            </Group>

            {isLoadingVideoAi ? (
              <Stack align="center" py="lg" gap="xs">
                <Loader size="sm" color="yellow" />
                <Text size="xs" c="dimmed" ta="center">
                  Gemini дивиться й слухає відео (це може зайняти 10–25 секунд)...
                </Text>
              </Stack>
            ) : hasGeminiApiKey === false ? (
              <Alert color="orange" variant="light" radius="md">
                <Stack gap="xs">
                  <Text size="xs">
                    Для відеорозбору спершу вставте безкоштовний ключ Gemini API у
                    Налаштуваннях.
                  </Text>
                  <Button
                    type="button"
                    size="xs"
                    w="fit-content"
                    leftSection={<KeyRound size={14} />}
                    onClick={() => {
                      setAiVideoItem(null);
                      onOpenSettings();
                    }}
                  >
                    Відкрити Налаштування
                  </Button>
                </Stack>
              </Alert>
            ) : (
              <>
                {videoAiError && (
                  <Alert color="orange" variant="light" radius="md" p="xs">
                    <Text size="xs">{videoAiError}</Text>
                  </Alert>
                )}

                {videoAiAnalysis ? (
                  <Stack gap="sm">
                    {videoAiAnalysis.result.coreTopic && (
                      <div className="obsidian-ai-subbox">
                        <Text size="xs" fw={700} style={{ color: '#fbbf24' }}>
                          Про що це відео
                        </Text>
                        <Text size="xs" lh={1.5}>
                          {videoAiAnalysis.result.coreTopic}
                        </Text>
                      </div>
                    )}

                    <div className="obsidian-ai-subbox">
                      <Text size="xs" fw={700} style={{ color: '#fbbf24' }}>
                        Перші 3 секунди
                      </Text>
                      <Text size="xs" lh={1.5}>
                        {videoAiAnalysis.result.hookFirst3Sec}
                      </Text>
                    </div>

                    <div className="obsidian-ai-two-col">
                      <div className="obsidian-ai-subbox">
                        <Text size="xs" fw={700}>
                          Що чіпляє глядача
                        </Text>
                        <Text size="xs" lh={1.5}>
                          {videoAiAnalysis.result.baitTrigger}
                        </Text>
                      </div>
                      <div className="obsidian-ai-subbox">
                        <Text size="xs" fw={700}>
                          Чому додивляються
                        </Text>
                        <Text size="xs" lh={1.5}>
                          {videoAiAnalysis.result.retentionNotes}
                        </Text>
                      </div>
                    </div>

                    <div className="obsidian-ai-two-col">
                      <div className="obsidian-ai-subbox">
                        <Text size="xs" fw={700} style={{ color: '#f87171' }}>
                          Що заважає росту
                        </Text>
                        <Text size="xs" lh={1.5}>
                          {videoAiAnalysis.result.weakSpot}
                        </Text>
                      </div>
                      <div className="obsidian-ai-subbox">
                        <Text size="xs" fw={700} style={{ color: 'var(--obsidian-positive)' }}>
                          Як повторити успіх
                        </Text>
                        <Text size="xs" lh={1.5}>
                          {videoAiAnalysis.result.howToRepeat}
                        </Text>
                      </div>
                    </div>

                    {videoAiAnalysis.result.suggestedTags.length > 0 && (
                      <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                        <Group gap={6} wrap="wrap">
                          <Text size="xs" c="dimmed">
                            Рекомендовані теги:
                          </Text>
                          {videoAiAnalysis.result.suggestedTags.map((tag) => (
                            <span key={tag} className="obsidian-tag-pill">
                              #{tag}
                            </span>
                          ))}
                        </Group>
                        <Button
                          type="button"
                          size="compact-xs"
                          variant="light"
                          loading={isApplyingAiTags}
                          onClick={() => void handleApplySuggestedTags()}
                        >
                          Зберегти теги до ролика
                        </Button>
                      </Group>
                    )}

                    <Group justify="space-between" align="center">
                      <Text size="xs" c="dimmed">
                        Згенеровано {formatDateTime(videoAiAnalysis.createdAt)}
                      </Text>
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        leftSection={<RefreshCw size={13} />}
                        onClick={() => void handleGenerateVideoAi(true)}
                      >
                        Переробити розбір
                      </Button>
                    </Group>
                  </Stack>
                ) : (
                  <Stack gap="sm" align="flex-start">
                    <Text size="xs" c="dimmed" lh={1.5}>
                      {aiVideoItem.platform === 'youtube'
                        ? 'Gemini перегляне цей YouTube Short безпосередньо за посиланням (картинка + мова/звук) і розкладе, чому ролик зайшов чи просів.'
                        : 'Програма тимчасово завантажить цей ролик у низькій вазі, передасть у Gemini для аналізу картинки й звуку та одразу видалить тимчасовий файл.'}
                    </Text>
                    <Button
                      type="button"
                      size="xs"
                      leftSection={<Sparkles size={14} />}
                      onClick={() => void handleGenerateVideoAi(false)}
                    >
                      Розібрати відео (картинка + звук)
                    </Button>
                  </Stack>
                )}
              </>
            )}
          </Stack>
        )}
      </Modal>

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
