import {
  Button,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { Layers } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';

import type { Account, AccountOverview, Folder } from '../types';
import {
  formatNumber,
  PLATFORM_HEX,
  PLATFORM_LABELS,
  PLATFORM_SHORT_CODES,
} from '../utils/format';
import { normalizeProjectKey } from '../utils/projects';

export interface MergeProjectModalProps {
  opened: boolean;
  accounts: readonly AccountOverview[];
  folders: readonly Folder[];
  existingProjects: readonly string[];
  onClose: () => void;
  onApplyMerge: (params: {
    projectName: string;
    selectedAccountIds: ReadonlySet<number>;
    previousProjectKey: string | null;
  }) => Promise<void>;
}

export function MergeProjectModal({
  opened,
  accounts,
  folders,
  existingProjects,
  onClose,
  onApplyMerge,
}: MergeProjectModalProps) {
  const datalistId = useId();
  const [projectName, setProjectName] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const folderById = useMemo(
    () => new Map<number, Folder>(folders.map((f) => [f.id, f])),
    [folders],
  );

  const selectMembersOfProject = (rawName: string): void => {
    const key = normalizeProjectKey(rawName);
    if (key === null) {
      return;
    }
    const matching = accounts
      .filter((item) => normalizeProjectKey(item.account.projectName) === key)
      .map((item) => item.account.id);
    if (matching.length > 0) {
      setSelectedIds(new Set(matching));
    }
  };

  useEffect(() => {
    if (!opened) {
      return;
    }
    setErrorMessage(null);
    const firstExisting = existingProjects[0] ?? '';
    setProjectName(firstExisting);
    if (firstExisting) {
      const key = normalizeProjectKey(firstExisting);
      const matching = accounts
        .filter((item) => normalizeProjectKey(item.account.projectName) === key)
        .map((item) => item.account.id);
      setSelectedIds(new Set(matching));
    } else {
      setSelectedIds(new Set());
    }
  }, [opened, existingProjects, accounts]);

  const handleToggleAccount = (account: Account): void => {
    setErrorMessage(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(account.id)) {
        next.delete(account.id);
      } else {
        next.add(account.id);
      }
      return next;
    });
  };

  const selectedStats = useMemo(() => {
    let views = 0;
    let videos = 0;
    for (const item of accounts) {
      if (selectedIds.has(item.account.id) && item.latestSnapshot) {
        views += item.latestSnapshot.totalViews;
        videos += item.latestSnapshot.videoCount;
      }
    }
    return { count: selectedIds.size, views, videos };
  }, [accounts, selectedIds]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmed = projectName.trim();
    if (!trimmed) {
      setErrorMessage('Впишіть спільну назву проєкту (наприклад: Будні без фільтрів).');
      return;
    }
    if (selectedIds.size < 2) {
      setErrorMessage(
        'Відмітьте галочками щонайменше 2 сторінки, щоб об’єднати їх у спільний проєкт.',
      );
      return;
    }

    setErrorMessage(null);
    setIsSaving(true);
    try {
      await onApplyMerge({
        projectName: trimmed,
        selectedAccountIds: selectedIds,
        previousProjectKey: normalizeProjectKey(trimmed),
      });
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося зберегти об’єднання сторінок.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      centered
      size="lg"
      title={
        <Group gap={8}>
          <Layers size={18} />
          <Text fw={700} size="md">
            Об’єднати сторінки в один спільний проєкт
          </Text>
        </Group>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <Stack gap="md">
          <Text size="xs" c="dimmed">
            Якщо ви публікуєте один і той самий контент на YouTube, TikTok,
            Instagram та Facebook — відмітьте ці сторінки нижче. Програма
            зведе їх в одну спільну картку із загальною сумою переглядів.
          </Text>

          <div>
            <TextInput
              label="Назва спільного проєкту"
              name="mergeProjectName"
              required
              data-autofocus
              list={datalistId}
              placeholder="Наприклад: Будні без фільтрів"
              value={projectName}
              onChange={(e) => {
                const val = e.currentTarget.value;
                setProjectName(val);
                setErrorMessage(null);
                selectMembersOfProject(val);
              }}
            />
            {existingProjects.length > 0 && (
              <>
                <datalist id={datalistId}>
                  {existingProjects.map((proj) => (
                    <option key={proj} value={proj} />
                  ))}
                </datalist>
                <Group gap={6} mt={8} wrap="wrap">
                  <Text size="xs" c="dimmed">
                    Існуючі проєкти:
                  </Text>
                  {existingProjects.map((proj) => {
                    const isCurrent =
                      normalizeProjectKey(projectName) ===
                      normalizeProjectKey(proj);
                    return (
                      <button
                        key={proj}
                        type="button"
                        className={`obsidian-filter-chip ${isCurrent ? 'is-active' : ''}`}
                        onClick={() => {
                          setProjectName(proj);
                          selectMembersOfProject(proj);
                        }}
                      >
                        {proj}
                      </button>
                    );
                  })}
                </Group>
              </>
            )}
          </div>

          <fieldset className="obsidian-merge-fieldset">
            <legend className="obsidian-merge-legend">
              Відмітьте сторінки з однаковим контентом ({selectedStats.count}{' '}
              вибрано)
            </legend>

            <ScrollArea.Autosize mah={290} type="auto">
              <Stack gap={6}>
                {accounts.map(({ account, latestSnapshot }) => {
                  const isChecked = selectedIds.has(account.id);
                  const hex = PLATFORM_HEX[account.platform];
                  const folder =
                    account.folderId !== null
                      ? folderById.get(account.folderId)
                      : undefined;

                  return (
                    <label key={account.id} className="obsidian-merge-row">
                      <Group gap={10} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                        <input
                          type="checkbox"
                          name={`acc-${String(account.id)}`}
                          className="obsidian-native-checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleAccount(account)}
                        />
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
                          <Text size="sm" fw={600} truncate>
                            {account.name}
                          </Text>
                          <Text size="xs" c="dimmed" truncate>
                            {PLATFORM_LABELS[account.platform]}
                            {folder ? ` · ${folder.name}` : ''}
                            {account.projectName
                              ? ` · зараз у «${account.projectName}»`
                              : ''}
                          </Text>
                        </div>
                      </Group>

                      <Text
                        size="sm"
                        fw={700}
                        className="tabular-nums"
                        style={{ flexShrink: 0 }}
                      >
                        {latestSnapshot
                          ? formatNumber(latestSnapshot.totalViews)
                          : '—'}
                      </Text>
                    </label>
                  );
                })}
              </Stack>
            </ScrollArea.Autosize>
          </fieldset>

          {selectedStats.count >= 2 && (
            <Group
              justify="space-between"
              px="sm"
              py="xs"
              style={{
                borderRadius: 12,
                backgroundColor: 'var(--obsidian-subtle)',
                border: '1px solid var(--obsidian-border)',
              }}
            >
              <Text size="xs" c="dimmed">
                Попередній підсумок ({selectedStats.count} платформи ·{' '}
                {formatNumber(selectedStats.videos)} відео):
              </Text>
              <Text size="sm" fw={700} className="tabular-nums">
                {formatNumber(selectedStats.views)} переглядів
              </Text>
            </Group>
          )}

          {errorMessage && (
            <Text size="xs" c="red" role="alert">
              {errorMessage}
            </Text>
          )}

          <Group justify="flex-end" mt={4}>
            <Button
              type="button"
              variant="default"
              onClick={onClose}
              disabled={isSaving}
            >
              Скасувати
            </Button>
            <Button type="submit" loading={isSaving}>
              Об’єднати в проєкт ({selectedStats.count})
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
