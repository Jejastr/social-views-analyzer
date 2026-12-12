import {
  Button,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';

import type { Account, Folder, Platform } from '../types';
import { detectPlatformClient, PLATFORM_LABELS } from '../utils/format';

export interface AccountFormDialogProps {
  isOpen: boolean;
  editingAccount: Account | null;
  folders: readonly Folder[];
  existingProjects: readonly string[];
  defaultFolderId: number | null;
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    url: string;
    platform?: Platform;
    folderId: number | null;
    projectName: string | null;
  }) => Promise<void>;
}

export function AccountFormDialog({
  isOpen,
  editingAccount,
  folders,
  existingProjects,
  defaultFolderId,
  onClose,
  onSubmit,
}: AccountFormDialogProps) {
  const projectListId = useId();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [projectName, setProjectName] = useState('');
  const [platformOverride, setPlatformOverride] = useState<Platform | ''>('');
  const [folderValue, setFolderValue] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setErrorMessage(null);
    if (editingAccount) {
      setName(editingAccount.name);
      setUrl(editingAccount.url);
      setProjectName(editingAccount.projectName ?? '');
      setPlatformOverride(editingAccount.platform);
      setFolderValue(
        editingAccount.folderId !== null ? String(editingAccount.folderId) : '',
      );
    } else {
      setName('');
      setUrl('');
      setProjectName('');
      setPlatformOverride('');
      setFolderValue(defaultFolderId !== null ? String(defaultFolderId) : '');
    }
  }, [isOpen, editingAccount, defaultFolderId]);

  const detectedPlatform = useMemo(() => detectPlatformClient(url), [url]);

  const folderOptions = useMemo(
    () => [
      { value: '', label: 'Без папки' },
      ...folders.map((f) => ({ value: String(f.id), label: f.name })),
    ],
    [folders],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const resolvedPlatform = platformOverride || detectedPlatform || undefined;
      const folderId = folderValue ? Number(folderValue) : null;
      const normalizedProject = projectName.trim() || null;
      await onSubmit({
        name: name.trim(),
        url: url.trim(),
        folderId,
        projectName: normalizedProject,
        ...(resolvedPlatform !== undefined ? { platform: resolvedPlatform } : {}),
      });
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося зберегти сторінку. Перевірте посилання та спробуйте ще раз.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      opened={isOpen}
      onClose={onClose}
      centered
      title={
        <Text fw={700} size="md">
          {editingAccount ? 'Змінити сторінку' : 'Додати нову сторінку'}
        </Text>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <Stack gap="md">
          <TextInput
            label="Назва для себе"
            name="accountName"
            required
            data-autofocus
            placeholder="Наприклад: Будні TikTok або YouTube США"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
          />

          <TextInput
            label="Посилання на сторінку з відео"
            name="accountUrl"
            type="url"
            required
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Наприклад: https://www.youtube.com/@ваш_канал"
            description={
              detectedPlatform
                ? `Соцмережу розпізнано автоматично: ${PLATFORM_LABELS[detectedPlatform]}`
                : 'Підійде посилання на профіль у TikTok, YouTube, Instagram або Facebook'
            }
            value={url}
            onChange={(e) => setUrl(e.currentTarget.value)}
          />

          <div>
            <TextInput
              label="Спільний проєкт (необов’язково)"
              name="projectName"
              list={projectListId}
              placeholder="Наприклад: Будні без фільтрів"
              description="Вкажіть одну назву для YouTube, TikTok, Instagram і Facebook з однаковим контентом — програма автоматично підсумує їх разом"
              value={projectName}
              onChange={(e) => setProjectName(e.currentTarget.value)}
            />
            {existingProjects.length > 0 && (
              <datalist id={projectListId}>
                {existingProjects.map((proj) => (
                  <option key={proj} value={proj} />
                ))}
              </datalist>
            )}
          </div>

          <Select
            label="Папка / ГЕО"
            name="folderId"
            data={folderOptions}
            value={folderValue}
            onChange={(val) => setFolderValue(val ?? '')}
          />

          <Select
            label="Соцмережа"
            name="platform"
            value={platformOverride}
            onChange={(val) => setPlatformOverride((val ?? '') as Platform | '')}
            data={[
              { value: '', label: 'Визначити автоматично за посиланням' },
              { value: 'tiktok', label: 'TikTok' },
              { value: 'youtube', label: 'YouTube Shorts' },
              { value: 'instagram', label: 'Instagram Reels' },
              { value: 'facebook', label: 'Facebook Reels' },
            ]}
          />

          {errorMessage && (
            <Text size="sm" c="red" role="alert">
              {errorMessage}
            </Text>
          )}

          <Group justify="flex-end" mt="xs">
            <Button variant="default" onClick={onClose} disabled={isSubmitting}>
              Скасувати
            </Button>
            <Button type="submit" loading={isSubmitting}>
              {editingAccount ? 'Зберегти зміни' : 'Додати і порахувати'}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
