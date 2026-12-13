import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { KeyRound, Plus, RefreshCw, Sparkles, Star, Tag } from 'lucide-react';

import type {
  AnalyzedVideoItem,
  StoredAiAnalysis,
  VideoAiReviewResult,
} from '../types';
import {
  formatDateTime,
  formatNumber,
  PLATFORM_LABELS,
} from '../utils/format';

function formatOutlierMultiplier(score: number): string {
  if (score <= 0) {
    return '0×';
  }
  return `${score >= 10 ? score.toFixed(0) : score.toFixed(1)}×`;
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

export interface VideoAiReviewModalProps {
  item: AnalyzedVideoItem | null;
  analysis: StoredAiAnalysis<VideoAiReviewResult> | null;
  isLoading: boolean;
  hasGeminiApiKey: boolean | null;
  errorMessage: string | null;
  isApplyingTags: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  onGenerate: (forceRefresh: boolean) => void;
  onApplySuggestedTags: () => void;
}

export function VideoAiReviewModal({
  item,
  analysis,
  isLoading,
  hasGeminiApiKey,
  errorMessage,
  isApplyingTags,
  onClose,
  onOpenSettings,
  onGenerate,
  onApplySuggestedTags,
}: VideoAiReviewModalProps) {
  return (
    <Modal
      opened={item !== null}
      onClose={onClose}
      centered
      size="lg"
      title={
        <Group gap={8}>
          <Sparkles size={16} color="#fbbf24" />
          <Text fw={700} size="sm" lineClamp={1}>
            AI-розбір ролика: {item?.title ?? 'Без назви'}
          </Text>
        </Group>
      }
    >
      {item && (
        <Stack gap="md">
          <Group justify="space-between" align="center" wrap="wrap" gap="xs">
            <Text size="xs" c="dimmed" className="tabular-nums">
              {item.accountName} · {PLATFORM_LABELS[item.platform]} ·{' '}
              {formatNumber(item.views)} перегл. (
              {formatOutlierMultiplier(item.outlierScore)})
            </Text>
            {analysis && (
              <Group gap={6}>
                <Badge size="xs" variant="light" color="gray">
                  {formatModelLabel(analysis.modelUsed)}
                </Badge>
                {analysis.fallbackUsed && (
                  <span className="obsidian-ai-fallback-pill">Інша модель</span>
                )}
              </Group>
            )}
          </Group>

          {isLoading ? (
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
                    onClose();
                    onOpenSettings();
                  }}
                >
                  Відкрити Налаштування
                </Button>
              </Stack>
            </Alert>
          ) : (
            <>
              {errorMessage && (
                <Alert color="orange" variant="light" radius="md" p="xs">
                  <Text size="xs">{errorMessage}</Text>
                </Alert>
              )}

              {analysis ? (
                <Stack gap="sm">
                  {analysis.result.coreTopic && (
                    <div className="obsidian-ai-subbox">
                      <Text size="xs" fw={700} style={{ color: '#fbbf24' }}>
                        Про що це відео
                      </Text>
                      <Text size="xs" lh={1.5}>
                        {analysis.result.coreTopic}
                      </Text>
                    </div>
                  )}

                  <div className="obsidian-ai-subbox">
                    <Text size="xs" fw={700} style={{ color: '#fbbf24' }}>
                      Перші 3 секунди
                    </Text>
                    <Text size="xs" lh={1.5}>
                      {analysis.result.hookFirst3Sec}
                    </Text>
                  </div>

                  <div className="obsidian-ai-two-col">
                    <div className="obsidian-ai-subbox">
                      <Text size="xs" fw={700}>
                        Що чіпляє глядача
                      </Text>
                      <Text size="xs" lh={1.5}>
                        {analysis.result.baitTrigger}
                      </Text>
                    </div>
                    <div className="obsidian-ai-subbox">
                      <Text size="xs" fw={700}>
                        Чому додивляються
                      </Text>
                      <Text size="xs" lh={1.5}>
                        {analysis.result.retentionNotes}
                      </Text>
                    </div>
                  </div>

                  <div className="obsidian-ai-two-col">
                    <div className="obsidian-ai-subbox">
                      <Text size="xs" fw={700} style={{ color: '#f87171' }}>
                        Що заважає росту
                      </Text>
                      <Text size="xs" lh={1.5}>
                        {analysis.result.weakSpot}
                      </Text>
                    </div>
                    <div className="obsidian-ai-subbox">
                      <Text size="xs" fw={700} style={{ color: 'var(--obsidian-positive)' }}>
                        Як повторити успіх
                      </Text>
                      <Text size="xs" lh={1.5}>
                        {analysis.result.howToRepeat}
                      </Text>
                    </div>
                  </div>

                  {analysis.result.suggestedTags.length > 0 && (
                    <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                      <Group gap={6} wrap="wrap">
                        <Text size="xs" c="dimmed">
                          Рекомендовані теги:
                        </Text>
                        {analysis.result.suggestedTags.map((tag) => (
                          <span key={tag} className="obsidian-tag-pill">
                            #{tag}
                          </span>
                        ))}
                      </Group>
                      <Button
                        type="button"
                        size="compact-xs"
                        variant="light"
                        loading={isApplyingTags}
                        onClick={onApplySuggestedTags}
                      >
                        Зберегти теги до ролика
                      </Button>
                    </Group>
                  )}

                  <Group justify="space-between" align="center">
                    <Text size="xs" c="dimmed">
                      Згенеровано {formatDateTime(analysis.createdAt)}
                    </Text>
                    <Button
                      type="button"
                      size="xs"
                      variant="default"
                      leftSection={<RefreshCw size={13} />}
                      onClick={() => onGenerate(true)}
                    >
                      Переробити розбір
                    </Button>
                  </Group>
                </Stack>
              ) : (
                <Stack gap="sm" align="flex-start">
                  <Text size="xs" c="dimmed" lh={1.5}>
                    {item.platform === 'youtube'
                      ? 'Gemini перегляне цей YouTube Short безпосередньо за посиланням (картинка + мова/звук) і розкладе, чому ролик зайшов чи просів.'
                      : 'Програма тимчасово завантажить цей ролик у низькій вазі, передасть у Gemini для аналізу картинки й звуку та одразу видалить тимчасовий файл.'}
                  </Text>
                  <Button
                    type="button"
                    size="xs"
                    leftSection={<Sparkles size={14} />}
                    onClick={() => onGenerate(false)}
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
  );
}

export interface VideoTagEditorModalProps {
  item: AnalyzedVideoItem | null;
  allSelectableTags: readonly string[];
  draftTags: readonly string[];
  draftCustomTag: string;
  draftNote: string;
  draftFavorite: boolean;
  isSaving: boolean;
  errorMessage: string | null;
  onChangeCustomTag: (value: string) => void;
  onChangeNote: (value: string) => void;
  onToggleFavorite: () => void;
  onToggleTag: (tag: string) => void;
  onAddCustomTag: () => void;
  onClose: () => void;
  onSave: () => void;
}

export function VideoTagEditorModal({
  item,
  allSelectableTags,
  draftTags,
  draftCustomTag,
  draftNote,
  draftFavorite,
  isSaving,
  errorMessage,
  onChangeCustomTag,
  onChangeNote,
  onToggleFavorite,
  onToggleTag,
  onAddCustomTag,
  onClose,
  onSave,
}: VideoTagEditorModalProps) {
  return (
    <Modal
      opened={item !== null}
      onClose={onClose}
      centered
      size="md"
      title={
        <Group gap={8}>
          <Tag size={16} />
          <Text fw={700} size="sm" lineClamp={1}>
            {item?.title ?? 'Теги та нотатка'}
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
                  onClick={() => onToggleTag(tag)}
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
            onChange={(e) => onChangeCustomTag(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onAddCustomTag();
              }
            }}
          />
          <Button
            type="button"
            size="xs"
            variant="default"
            leftSection={<Plus size={13} />}
            onClick={onAddCustomTag}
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
          onChange={(e) => onChangeNote(e.currentTarget.value)}
        />

        <Group justify="space-between" align="center">
          <Button
            type="button"
            size="xs"
            variant={draftFavorite ? 'light' : 'subtle'}
            color={draftFavorite ? 'yellow' : 'gray'}
            leftSection={<Star size={14} fill={draftFavorite ? '#fbbf24' : 'none'} />}
            onClick={onToggleFavorite}
          >
            {draftFavorite ? 'В обраних ★' : 'Додати в обрані ★'}
          </Button>

          <Group gap="xs">
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={isSaving}
              onClick={onClose}
            >
              Скасувати
            </Button>
            <Button type="button" size="xs" loading={isSaving} onClick={onSave}>
              Зберегти
            </Button>
          </Group>
        </Group>

        {errorMessage && (
          <Text size="xs" c="red" role="alert">
            {errorMessage}
          </Text>
        )}
      </Stack>
    </Modal>
  );
}
