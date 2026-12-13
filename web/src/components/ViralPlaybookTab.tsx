import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  ArrowUpDown,
  Check,
  Copy,
  Download,
  ExternalLink,
  Flame,
  KeyRound,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  ApiRequestError,
  fetchViralPlaybook,
  generateVideoAiReview,
  generateViralPlaybook,
} from '../api';
import type {
  AnalyzedVideoItem,
  CrossPostComparisonItem,
  GeminiModelId,
  Platform,
  StoredAiAnalysis,
  ViralPlaybookResult,
} from '../types';
import { selectTopViralVideos } from '../utils/analyzerSelection';
import { copyTextToClipboard, triggerCsvDownload } from '../utils/browserActions';
import {
  buildCrossPostsCsv,
  buildViralBriefClipboardText,
  sanitizeExportFilename,
} from '../utils/export';
import {
  formatDateTime,
  formatNumber,
  PLATFORM_HEX,
  PLATFORM_LABELS,
} from '../utils/format';
import type { ActiveFolderFilter } from './FolderSidebar';

export interface ViralPlaybookTabProps {
  items: readonly AnalyzedVideoItem[];
  crossPosts: readonly CrossPostComparisonItem[];
  scopeCacheKey: string;
  scopeTitle: string;
  activeFilter: ActiveFolderFilter;
  selectedAccountId: string;
  selectedPlatform: string;
  resolvedPeriod: {
    from: string | null;
    to: string | null;
    periodLabelUk: string | null;
  };
  hasGeminiApiKey: boolean | null;
  configuredModel: GeminiModelId;
  onOpenSettings: () => void;
  onOpenVideoReview: (item: AnalyzedVideoItem) => void;
  onReviewsUpdated: () => Promise<void>;
  refreshTrigger: number;
}

interface PlaybookProgressState {
  current: number;
  total: number;
  label: string;
  skipped: number;
}

function formatModelLabel(modelId: string): string {
  if (modelId === 'gemini-4-hydrogen') {
    return 'Gemini 4 Hydrogen';
  }
  if (modelId === 'gemini-3.5-flash-lite') {
    return 'Gemini 3.5 Flash-Lite';
  }
  if (modelId === 'gemini-3.1-flash-lite') {
    return 'Gemini 3.1 Flash-Lite';
  }
  return modelId;
}

function formatMultiplier(score: number): string {
  if (score <= 0) {
    return '0×';
  }
  return `${score >= 10 ? score.toFixed(0) : score.toFixed(1)}×`;
}

export function ViralPlaybookTab({
  items,
  crossPosts,
  scopeCacheKey,
  scopeTitle,
  activeFilter,
  selectedAccountId,
  selectedPlatform,
  resolvedPeriod,
  hasGeminiApiKey,
  configuredModel,
  onOpenSettings,
  onOpenVideoReview,
  onReviewsUpdated,
  refreshTrigger,
}: ViralPlaybookTabProps) {
  const [playbook, setPlaybook] =
    useState<StoredAiAnalysis<ViralPlaybookResult> | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [progress, setProgress] = useState<PlaybookProgressState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [stopNotice, setStopNotice] = useState<string | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<
    'recipe' | 'hooks' | 'subtitles' | 'hits' | 'crosspost'
  >('recipe');
  const [visibleCrossPostCount, setVisibleCrossPostCount] = useState(25);
  const [crossPostLeaderFilter, setCrossPostLeaderFilter] = useState<'all' | Platform>('all');
  const [crossPostSort, setCrossPostSort] = useState<'views' | 'gap'>('views');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const topViral = useMemo(() => selectTopViralVideos(items, 5), [items]);

  const itemByKey = useMemo(() => {
    const map = new Map<string, AnalyzedVideoItem>();
    for (const item of items) {
      map.set(`${String(item.accountId)}:${item.videoKey}`, item);
    }
    return map;
  }, [items]);

  const crossPostWinBreakdown = useMemo(() => {
    const wins = new Map<Platform, number>();
    for (const group of crossPosts) {
      wins.set(group.bestPlatform, (wins.get(group.bestPlatform) ?? 0) + 1);
    }
    return Array.from(wins.entries())
      .map(([platform, count]) => ({
        platform,
        label: PLATFORM_LABELS[platform],
        count,
      }))
      .sort((a, b) => b.count - a.count);
  }, [crossPosts]);

  const crossPostLeader = useMemo(() => {
    const top = crossPostWinBreakdown[0];
    if (!top || crossPosts.length === 0) {
      return null;
    }
    return {
      platform: top.platform,
      label: top.label,
      percent: Math.round((top.count / crossPosts.length) * 100),
    };
  }, [crossPostWinBreakdown, crossPosts.length]);

  const filteredCrossPosts = useMemo(() => {
    const filtered =
      crossPostLeaderFilter === 'all'
        ? crossPosts
        : crossPosts.filter((group) => group.bestPlatform === crossPostLeaderFilter);

    return [...filtered].sort((a, b) => {
      if (crossPostSort === 'gap') {
        return (
          (b.gapMultiplier ?? -1) - (a.gapMultiplier ?? -1) ||
          b.bestViews - a.bestViews
        );
      }
      return (
        b.bestViews - a.bestViews ||
        (b.gapMultiplier ?? -1) - (a.gapMultiplier ?? -1)
      );
    });
  }, [crossPosts, crossPostLeaderFilter, crossPostSort]);

  useEffect(() => {
    setCrossPostLeaderFilter('all');
  }, [scopeCacheKey]);

  useEffect(() => {
    setVisibleCrossPostCount(25);
  }, [scopeCacheKey, crossPosts.length, crossPostLeaderFilter, crossPostSort]);

  useEffect(() => {
    if (activeSubTab === 'crosspost' && crossPosts.length === 0) {
      setActiveSubTab('recipe');
    }
  }, [activeSubTab, crossPosts.length]);

  useEffect(() => {
    let cancelled = false;
    setErrorMessage(null);
    setStopNotice(null);

    fetchViralPlaybook(scopeCacheKey)
      .then((res) => {
        if (!cancelled) {
          setPlaybook(res.analysis);
        }
      })
      .catch(() => {
        // Silent fallback on initial cache lookup
      });

    return () => {
      cancelled = true;
    };
  }, [scopeCacheKey, refreshTrigger]);

  const handleCopy = async (key: string, value: string): Promise<void> => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    }
  };

  const handleGeneratePlaybook = async (): Promise<void> => {
    cancelRef.current = false;
    setErrorMessage(null);
    setStopNotice(null);
    setIsLoading(true);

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
      const toWatch = topViral.filter((item) => !item.hasAiReview);
      const totalSteps = toWatch.length + 1;
      let watchedIdx = 0;
      let skippedCount = 0;

      for (const item of topViral) {
        if (cancelRef.current) {
          break;
        }
        if (item.hasAiReview) {
          continue;
        }
        watchedIdx += 1;
        setProgress({
          current: watchedIdx,
          total: totalSteps,
          label: `Дивимось хіт: ${item.title ?? item.accountName}`,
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

      if (cancelRef.current) {
        setStopNotice(
          'Збір зупинено. Переглянуті хіти вже збережено в кеші й не завантажуватимуться повторно.',
        );
        await onReviewsUpdated();
        return;
      }

      setProgress({
        current: totalSteps,
        total: totalSteps,
        label: 'Складаємо формулу ваших хітів, питання, заголовки та субтитри…',
        skipped: skippedCount,
      });

      const res = await generateViralPlaybook({
        cacheKey: scopeCacheKey,
        scopeTitle: resolvedPeriod.periodLabelUk
          ? `${scopeTitle} (${resolvedPeriod.periodLabelUk})`
          : scopeTitle,
        ...(resolvedPeriod.from ? { from: resolvedPeriod.from } : {}),
        ...(resolvedPeriod.to ? { to: resolvedPeriod.to } : {}),
        ...(folderParam !== undefined ? { folderId: folderParam } : {}),
        ...(accountIdParam !== undefined ? { accountId: accountIdParam } : {}),
        ...(platformParam !== undefined ? { platform: platformParam } : {}),
        forceRefresh: true,
      });

      setPlaybook(res.analysis);
      await onReviewsUpdated();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося сформувати формулу хітів через Gemini.',
      );
    } finally {
      setProgress(null);
      setIsLoading(false);
    }
  };

  const reviewedHitsInTop = topViral.filter((item) => item.hasAiReview).length;

  return (
    <Stack gap="md">
      <div className="obsidian-ai-card">
        {hasGeminiApiKey === false ? (
          <Group justify="space-between" align="center" gap="md" wrap="wrap">
            <Stack gap={4} style={{ flex: 1, minWidth: 260 }}>
              <Group gap={6}>
                <Flame size={16} color="#fbbf24" aria-hidden="true" />
                <Text size="sm" fw={700}>
                  Підключіть Gemini API для формули вірусних відео
                </Text>
              </Group>
              <Text size="xs" c="dimmed" lh={1.5}>
                Додайте безкоштовний ключ Gemini у Налаштуваннях, і програма розкладе ваші
                найсильніші ролики на готові питання, шаблони заголовків, субтитри та чекліст.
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
                  <Flame size={16} color="#fbbf24" aria-hidden="true" />
                  <Text size="sm" fw={700}>
                    Формула ваших хітів
                  </Text>
                  <Badge size="xs" variant="light" color="gray">
                    {formatModelLabel(playbook?.modelUsed ?? configuredModel)}
                  </Badge>
                  {playbook?.fallbackUsed && (
                    <span className="obsidian-ai-fallback-pill">Інша модель</span>
                  )}
                </Group>
                <Text size="xs" c="dimmed" mt={2}>
                  {playbook
                    ? `Оновлено ${formatDateTime(playbook.createdAt)} · на основі Топ-${String(playbook.result.analyzedHitsCount ?? playbook.videoCount)} відео`
                    : `AI подивиться Топ-${String(Math.max(topViral.length, 1))} вірусних відео (переглянуто ${String(reviewedHitsInTop)} з ${String(topViral.length)}) і збере готовий рецепт.`}
                </Text>
              </div>

              <Group gap="xs" wrap="wrap">
                {playbook && (
                  <Button
                    type="button"
                    size="xs"
                    variant="light"
                    color={copiedKey === 'brief' ? 'teal' : 'yellow'}
                    leftSection={
                      copiedKey === 'brief' ? <Check size={13} /> : <Copy size={13} />
                    }
                    onClick={() =>
                      void handleCopy(
                        'brief',
                        buildViralBriefClipboardText({
                          scopeTitle,
                          playbook: playbook.result,
                          nowIso: playbook.createdAt,
                        }),
                      )
                    }
                  >
                    {copiedKey === 'brief' ? 'Скопійовано!' : 'Скопіювати бриф'}
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant={playbook ? 'default' : 'filled'}
                  leftSection={
                    playbook ? <RefreshCw size={13} /> : <Flame size={13} />
                  }
                  loading={isLoading}
                  disabled={topViral.length === 0}
                  onClick={() => void handleGeneratePlaybook()}
                >
                  {playbook ? 'Оновити формулу' : 'Розібрати хіти'}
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

            {progress && (
              <div className="obsidian-progress-bar-card" role="status" aria-live="polite">
                <Group justify="space-between" align="center" gap="xs" wrap="wrap">
                  <Group gap={8} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                    <Loader size={13} color="yellow" style={{ flexShrink: 0 }} />
                    <Text size="xs" fw={500} truncate>
                      {progress.label}
                    </Text>
                  </Group>
                  <Group gap={8} wrap="nowrap">
                    {progress.skipped > 0 && (
                      <Text size="xs" c="dimmed">
                        пропущено {progress.skipped}
                      </Text>
                    )}
                    <Text size="xs" c="dimmed" className="tabular-nums">
                      {progress.current} / {progress.total}
                    </Text>
                    <Button
                      type="button"
                      size="compact-xs"
                      variant="subtle"
                      color="gray"
                      onClick={() => {
                        cancelRef.current = true;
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
                            (progress.current / Math.max(1, progress.total)) * 100,
                          ),
                        ),
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {stopNotice && (
              <Alert
                color="gray"
                variant="light"
                radius="md"
                p="xs"
                withCloseButton
                closeButtonLabel="Закрити повідомлення"
                onClose={() => setStopNotice(null)}
              >
                <Text size="xs">{stopNotice}</Text>
              </Alert>
            )}

            {errorMessage && (
              <Alert color="orange" variant="light" radius="md" p="xs">
                <Text size="xs">{errorMessage}</Text>
              </Alert>
            )}

            <div className="obsidian-subtabs-scroll">
              <SegmentedControl
                size="xs"
                radius="md"
                value={activeSubTab}
                onChange={(val) => {
                  if (
                    val === 'recipe' ||
                    val === 'hooks' ||
                    val === 'subtitles' ||
                    val === 'hits' ||
                    val === 'crosspost'
                  ) {
                    setActiveSubTab(val);
                  }
                }}
                data={[
                  { value: 'recipe', label: 'Рецепт і чекліст' },
                  { value: 'hooks', label: 'Питання і заголовки' },
                  { value: 'subtitles', label: 'Субтитри і покращення' },
                  { value: 'hits', label: `Топ хіти (${String(topViral.length)})` },
                  ...(crossPosts.length > 0
                    ? [
                        {
                          value: 'crosspost',
                          label: `Порівняння соцмереж (${String(crossPosts.length)})`,
                        },
                      ]
                    : []),
                ]}
              />
            </div>

            {activeSubTab !== 'hits' && activeSubTab !== 'crosspost' && !playbook ? (
              <div className="obsidian-ai-subbox">
                <Text size="sm" fw={600}>
                  Готові вивести формулу ваших хітів?
                </Text>
                <Text size="xs" c="dimmed" lh={1.55}>
                  Натисніть «Розібрати хіти» — Gemini проаналізує Топ-{topViral.length}{' '}
                  найсильніших роликів і дасть чекліст перед монтажем, 5 вдалих питань на старт,
                  шаблони заголовків, поради щодо субтитрів і конкретні покращення.
                </Text>
              </div>
            ) : null}

            {activeSubTab === 'recipe' && playbook && (
              <Stack gap="sm">
                <div className="obsidian-ai-subbox">
                  <Text size="xs" fw={700} c="dimmed">
                    Спільна формула ваших хітів
                  </Text>
                  <Text size="sm" lh={1.6}>
                    {playbook.result.formulaSummary}
                  </Text>
                </div>

                <div className="obsidian-ai-subbox">
                  <Text size="xs" fw={700} style={{ color: '#fbbf24' }}>
                    Чекліст перед публікацією
                  </Text>
                  <Stack gap={8}>
                    {playbook.result.editingChecklist.map((step, idx) => (
                      <Text key={idx} size="sm" lh={1.5}>
                        <b>{idx + 1}.</b> {step}
                      </Text>
                    ))}
                  </Stack>
                </div>
              </Stack>
            )}

            {activeSubTab === 'hooks' && playbook && (
              <Stack gap="sm">
                <div className="obsidian-ai-subbox">
                  <Text size="xs" fw={700} style={{ color: '#fbbf24' }}>
                    Питання та перші фрази на старт
                  </Text>
                  <Stack gap={8}>
                    {playbook.result.viralQuestions.map((item, idx) => {
                      const copyId = `q:${String(idx)}`;
                      const isCopied = copiedKey === copyId;
                      return (
                        <div key={idx} className="obsidian-ai-idea-row">
                          <div style={{ minWidth: 0 }}>
                            <Text size="sm" fw={600}>
                              {idx + 1}. {item.question}
                            </Text>
                            <Text size="xs" c="dimmed" mt={2} lh={1.5}>
                              {item.why}
                            </Text>
                          </div>
                          <Tooltip label="Скопіювати питання">
                            <ActionIcon
                              type="button"
                              size="sm"
                              variant="subtle"
                              color={isCopied ? 'teal' : 'gray'}
                              aria-label={`Скопіювати питання ${String(idx + 1)}`}
                              onClick={() => void handleCopy(copyId, item.question)}
                            >
                              {isCopied ? <Check size={14} /> : <Copy size={14} />}
                            </ActionIcon>
                          </Tooltip>
                        </div>
                      );
                    })}
                  </Stack>
                </div>

                <div className="obsidian-ai-subbox">
                  <Text size="xs" fw={700} style={{ color: 'var(--obsidian-positive)' }}>
                    Шаблони заголовків і плашок
                  </Text>
                  <Stack gap={8}>
                    {playbook.result.titleTemplates.map((item, idx) => {
                      const copyId = `t:${String(idx)}`;
                      const isCopied = copiedKey === copyId;
                      return (
                        <div key={idx} className="obsidian-ai-idea-row">
                          <div style={{ minWidth: 0 }}>
                            <Text size="sm" fw={600}>
                              {item.template}
                            </Text>
                            <Text size="xs" c="dimmed" mt={2} lh={1.5}>
                              Наприклад: «{item.example}»
                            </Text>
                          </div>
                          <Tooltip label="Скопіювати приклад">
                            <ActionIcon
                              type="button"
                              size="sm"
                              variant="subtle"
                              color={isCopied ? 'teal' : 'gray'}
                              aria-label={`Скопіювати шаблон ${String(idx + 1)}`}
                              onClick={() => void handleCopy(copyId, item.example)}
                            >
                              {isCopied ? <Check size={14} /> : <Copy size={14} />}
                            </ActionIcon>
                          </Tooltip>
                        </div>
                      );
                    })}
                  </Stack>
                </div>
              </Stack>
            )}

            {activeSubTab === 'subtitles' && playbook && (
              <Stack gap="sm">
                <div className="obsidian-ai-subbox">
                  <Text size="xs" fw={700} style={{ color: '#fbbf24' }}>
                    Субтитри та написи в кадрі
                  </Text>
                  <Stack gap={8}>
                    {playbook.result.subtitleTips.map((tip, idx) => (
                      <Text key={idx} size="sm" lh={1.55}>
                        • {tip}
                      </Text>
                    ))}
                  </Stack>
                </div>

                <div className="obsidian-ai-subbox">
                  <Text size="xs" fw={700} style={{ color: 'var(--obsidian-positive)' }}>
                    Що покращити прямо зараз
                  </Text>
                  <Stack gap={8}>
                    {playbook.result.improvements.map((item, idx) => (
                      <div key={idx}>
                        <Text size="xs" fw={700}>
                          {item.area}
                        </Text>
                        <Text size="xs" c="dimmed" lh={1.5}>
                          {item.action}
                        </Text>
                      </div>
                    ))}
                  </Stack>
                </div>
              </Stack>
            )}

            {activeSubTab === 'hits' && (
              <Stack gap={8}>
                {topViral.length === 0 ? (
                  <Text size="xs" c="dimmed">
                    У цій вибірці ще немає роликів із посиланнями для перегляду.
                  </Text>
                ) : (
                  topViral.map((item, idx) => (
                    <div key={`${String(item.accountId)}-${item.videoKey}`} className="obsidian-ai-idea-row">
                      <Stack gap={3} style={{ minWidth: 0, flex: 1 }}>
                        <Group gap={8} wrap="wrap" align="center">
                          <span className="obsidian-outlier-badge is-hit tabular-nums">
                            {formatMultiplier(item.outlierScore)}
                          </span>
                          {item.url ? (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="obsidian-video-link"
                            >
                              <Text size="sm" fw={600} truncate>
                                {idx + 1}. {item.title ?? 'Без назви'}
                              </Text>
                              <ExternalLink
                                size={12}
                                className="obsidian-video-link-icon"
                                aria-hidden="true"
                              />
                            </a>
                          ) : (
                            <Text size="sm" fw={600} truncate>
                              {idx + 1}. {item.title ?? 'Без назви'}
                            </Text>
                          )}
                        </Group>
                        <Group gap={6} wrap="wrap" align="center">
                          <span
                            className="color-dot"
                            style={{ backgroundColor: PLATFORM_HEX[item.platform] }}
                            aria-hidden="true"
                          />
                          <Text size="xs" c="dimmed" className="tabular-nums">
                            {item.accountName} · {PLATFORM_LABELS[item.platform]} ·{' '}
                            {formatNumber(item.views)} перегл.
                          </Text>
                        </Group>
                      </Stack>

                      <Button
                        type="button"
                        size="compact-xs"
                        variant={item.hasAiReview ? 'light' : 'subtle'}
                        color={item.hasAiReview ? 'yellow' : 'gray'}
                        leftSection={<Sparkles size={12} />}
                        onClick={() => onOpenVideoReview(item)}
                      >
                        {item.hasAiReview ? 'Розбір ✓' : 'AI-розбір'}
                      </Button>
                    </div>
                  ))
                )}
              </Stack>
            )}
            {activeSubTab === 'crosspost' && (
              <Stack gap="sm">
                {crossPostLeader && (
                  <div className="obsidian-ai-subbox">
                    <Text size="xs" c="dimmed">
                      <b>{crossPosts.length}</b> однакових відео знайдено на різних
                      платформах ·{' '}
                      <b style={{ color: 'var(--obsidian-positive)' }}>
                        {crossPostLeader.label}
                      </b>{' '}
                      лідирує у <b>{crossPostLeader.percent}%</b> випадків.
                    </Text>
                  </div>
                )}

                <Group justify="space-between" align="center" gap="xs" wrap="wrap">
                  <Group gap={6} wrap="wrap">
                    {crossPostWinBreakdown.length > 1 && (
                      <>
                        <button
                          type="button"
                          className={`obsidian-filter-chip ${
                            crossPostLeaderFilter === 'all' ? 'is-active' : ''
                          }`}
                          aria-pressed={crossPostLeaderFilter === 'all'}
                          onClick={() => setCrossPostLeaderFilter('all')}
                        >
                          Усі ({crossPosts.length})
                        </button>
                        {crossPostWinBreakdown.map((entry) => (
                          <button
                            key={entry.platform}
                            type="button"
                            className={`obsidian-filter-chip ${
                              crossPostLeaderFilter === entry.platform ? 'is-active' : ''
                            }`}
                            aria-pressed={crossPostLeaderFilter === entry.platform}
                            onClick={() => setCrossPostLeaderFilter(entry.platform)}
                          >
                            {entry.label} ({entry.count})
                          </button>
                        ))}
                      </>
                    )}
                  </Group>

                  <Group gap="xs" wrap="wrap">
                    <Select
                      size="xs"
                      w={185}
                      radius="md"
                      aria-label="Сортування порівнянь"
                      leftSection={<ArrowUpDown size={13} />}
                      value={crossPostSort}
                      onChange={(val) => {
                        if (val === 'views' || val === 'gap') {
                          setCrossPostSort(val);
                        }
                      }}
                      data={[
                        { value: 'views', label: 'Найбільше переглядів' },
                        { value: 'gap', label: 'Найбільший розрив (×)' },
                      ]}
                    />
                    <Tooltip label="Завантажити порівняння соцмереж у CSV для Excel">
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        leftSection={<Download size={13} />}
                        disabled={filteredCrossPosts.length === 0}
                        onClick={() =>
                          triggerCsvDownload(
                            `${sanitizeExportFilename(scopeTitle)}-porivnyannya-sotsmerezh.csv`,
                            buildCrossPostsCsv(filteredCrossPosts),
                          )
                        }
                      >
                        CSV
                      </Button>
                    </Tooltip>
                  </Group>
                </Group>

                {filteredCrossPosts.slice(0, visibleCrossPostCount).map((group, idx) => {
                  const bestEntry = group.entries[0];
                  const bestItem = bestEntry
                    ? itemByKey.get(`${String(bestEntry.accountId)}:${bestEntry.videoKey}`)
                    : undefined;
                  const gapBadgeLabel =
                    group.gapMultiplier !== null
                      ? `${PLATFORM_LABELS[group.bestPlatform]} ×${
                          group.gapMultiplier >= 10
                            ? group.gapMultiplier.toFixed(0)
                            : group.gapMultiplier.toFixed(1)
                        }`
                      : `${PLATFORM_LABELS[group.bestPlatform]} лідирує`;

                  return (
                    <div
                      key={`${group.title}-${String(idx)}`}
                      className="obsidian-ai-subbox"
                    >
                      <Group justify="space-between" align="flex-start" gap="xs" wrap="wrap">
                        <Group gap={8} wrap="wrap" style={{ flex: 1, minWidth: 220 }}>
                          <span className="obsidian-outlier-badge is-hit tabular-nums">
                            {gapBadgeLabel}
                          </span>
                          <Text size="sm" fw={600}>
                            {group.title}
                          </Text>
                        </Group>

                        {bestItem && (
                          <Button
                            type="button"
                            size="compact-xs"
                            variant={bestItem.hasAiReview ? 'light' : 'subtle'}
                            color={bestItem.hasAiReview ? 'yellow' : 'gray'}
                            leftSection={<Sparkles size={12} />}
                            onClick={() => onOpenVideoReview(bestItem)}
                          >
                            {bestItem.hasAiReview ? 'Розбір ✓' : 'AI-розбір'}
                          </Button>
                        )}
                      </Group>

                      <Group gap="xs" wrap="wrap" mt={4}>
                        {group.entries.map((entry, entryIdx) => {
                          const isWinner = entryIdx === 0;
                          const label = (
                            <Group gap={6} wrap="nowrap">
                              <span
                                className="color-dot"
                                style={{ backgroundColor: PLATFORM_HEX[entry.platform] }}
                                aria-hidden="true"
                              />
                              <Text size="xs" fw={isWinner ? 600 : 500}>
                                {PLATFORM_LABELS[entry.platform]}:
                              </Text>
                              <Text
                                size="xs"
                                fw={700}
                                className="tabular-nums"
                                style={{
                                  color: isWinner
                                    ? 'var(--obsidian-positive)'
                                    : 'var(--obsidian-muted)',
                                }}
                              >
                                {formatNumber(entry.views)}
                              </Text>
                            </Group>
                          );

                          return entry.url ? (
                            <a
                              key={`${String(entry.accountId)}-${entry.videoKey}`}
                              href={entry.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="obsidian-filter-chip"
                              style={{ textDecoration: 'none' }}
                            >
                              {label}
                            </a>
                          ) : (
                            <span
                              key={`${String(entry.accountId)}-${entry.videoKey}`}
                              className="obsidian-filter-chip"
                            >
                              {label}
                            </span>
                          );
                        })}
                      </Group>
                    </div>
                  );
                })}

                {filteredCrossPosts.length > visibleCrossPostCount && (
                  <Group justify="center" gap="xs">
                    <Button
                      type="button"
                      size="xs"
                      variant="default"
                      onClick={() => setVisibleCrossPostCount((n) => n + 25)}
                    >
                      Показати ще{' '}
                      {Math.min(25, filteredCrossPosts.length - visibleCrossPostCount)}{' '}
                      (залишилось {filteredCrossPosts.length - visibleCrossPostCount})
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="subtle"
                      color="gray"
                      onClick={() => setVisibleCrossPostCount(filteredCrossPosts.length)}
                    >
                      Показати всі ({filteredCrossPosts.length})
                    </Button>
                  </Group>
                )}
              </Stack>
            )}
          </>
        )}
      </div>
    </Stack>
  );
}
