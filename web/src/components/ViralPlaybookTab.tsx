import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  Check,
  Copy,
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
  GeminiModelId,
  Platform,
  StoredAiAnalysis,
  ViralPlaybookResult,
} from '../types';
import { selectTopViralVideos } from '../utils/analyzerSelection';
import { copyTextToClipboard } from '../utils/browserActions';
import {
  formatDateTime,
  formatNumber,
  PLATFORM_HEX,
  PLATFORM_LABELS,
} from '../utils/format';
import type { ActiveFolderFilter } from './FolderSidebar';

export interface ViralPlaybookTabProps {
  items: readonly AnalyzedVideoItem[];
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
    'recipe' | 'hooks' | 'subtitles' | 'hits'
  >('recipe');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const topViral = useMemo(() => selectTopViralVideos(items, 5), [items]);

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

              <Group gap="xs" wrap="nowrap">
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

            <SegmentedControl
              size="xs"
              radius="md"
              value={activeSubTab}
              onChange={(val) => {
                if (
                  val === 'recipe' ||
                  val === 'hooks' ||
                  val === 'subtitles' ||
                  val === 'hits'
                ) {
                  setActiveSubTab(val);
                }
              }}
              data={[
                { value: 'recipe', label: 'Рецепт і чекліст' },
                { value: 'hooks', label: 'Питання і заголовки' },
                { value: 'subtitles', label: 'Субтитри і покращення' },
                { value: 'hits', label: `Топ хіти (${String(topViral.length)})` },
              ]}
            />

            {activeSubTab !== 'hits' && !playbook ? (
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
          </>
        )}
      </div>
    </Stack>
  );
}
