import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  Modal,
  PasswordInput,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { KeyRound, Settings } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

import { fetchMetaSettings, saveMetaSettings } from '../api';

export interface MetaSettingsModalProps {
  opened: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function MetaSettingsModal({
  opened,
  onClose,
  onSaved,
}: MetaSettingsModalProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [hasSavedToken, setHasSavedToken] = useState(false);
  const [newToken, setNewToken] = useState('');
  const [clearToken, setClearToken] = useState(false);
  const [igAccountId, setIgAccountId] = useState('');
  const [fbPageId, setFbPageId] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) {
      return;
    }
    setErrorMessage(null);
    setNewToken('');
    setClearToken(false);
    setIsLoading(true);

    fetchMetaSettings()
      .then((view) => {
        setHasSavedToken(view.hasToken);
        setIgAccountId(view.instagramBusinessAccountId);
        setFbPageId(view.facebookPageId);
      })
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Не вдалося завантажити налаштування.',
        );
      })
      .finally(() => setIsLoading(false));
  }, [opened]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setErrorMessage(null);
    setIsSaving(true);

    try {
      const updated = await saveMetaSettings({
        ...(newToken.trim().length > 0
          ? { metaAccessToken: newToken.trim() }
          : {}),
        ...(clearToken ? { clearToken: true } : {}),
        instagramBusinessAccountId: igAccountId.trim(),
        facebookPageId: fbPageId.trim(),
      });
      setHasSavedToken(updated.hasToken);
      onSaved(
        updated.hasToken
          ? 'Налаштування Meta Graph API збережено локально.'
          : 'Налаштування Meta оновлено.',
      );
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося зберегти налаштування.',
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
      size="md"
      title={
        <Group gap={8}>
          <Settings size={18} />
          <Text fw={700} size="md">
            Налаштування Meta Graph API (опційно)
          </Text>
        </Group>
      }
    >
      {isLoading ? (
        <Group justify="center" py="lg" gap="xs">
          <Loader size="xs" />
          <Text size="sm" c="dimmed">
            Перевіряємо налаштування...
          </Text>
        </Group>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)}>
          <Stack gap="md">
            <Alert
              color="gray"
              variant="light"
              radius="md"
              p="xs"
              icon={<KeyRound size={15} />}
            >
              <Text size="xs">
                Ці налаштування потрібні <b>лише</b> якщо ви хочете повністю
                автоматичне оновлення професійних акаунтів Instagram / Facebook
                через офіційний Meta Graph API. Для щоденної роботи без токенів
                достатньо закладки <b>«Порахувати Reels»</b>.
              </Text>
            </Alert>

            <Group justify="space-between" align="center">
              <Text size="xs" fw={600}>
                Статус ключа доступу:
              </Text>
              <Badge
                size="sm"
                variant="light"
                color={hasSavedToken ? 'teal' : 'gray'}
              >
                {hasSavedToken ? 'Ключ збережено локально' : 'Не підключено'}
              </Badge>
            </Group>

            <PasswordInput
              label={
                hasSavedToken
                  ? 'Новий Meta Access Token (залиште порожнім, щоб не змінювати)'
                  : 'Meta Access Token'
              }
              name="metaAccessToken"
              placeholder="EAAB..."
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={clearToken}
              value={newToken}
              onChange={(e) => setNewToken(e.currentTarget.value)}
            />

            {hasSavedToken && (
              <Checkbox
                name="clearMetaToken"
                label="Видалити збережений ключ доступу з цього комп’ютера"
                checked={clearToken}
                onChange={(e) => setClearToken(e.currentTarget.checked)}
              />
            )}

            <TextInput
              label="ID бізнес-акаунта Instagram (необов’язково)"
              name="instagramBusinessAccountId"
              placeholder="Наприклад: 17841400000000000"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={igAccountId}
              onChange={(e) => setIgAccountId(e.currentTarget.value)}
            />

            <TextInput
              label="ID сторінки Facebook (необов’язково)"
              name="facebookPageId"
              placeholder="Наприклад: 10008899776655"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={fbPageId}
              onChange={(e) => setFbPageId(e.currentTarget.value)}
            />

            {errorMessage && (
              <Text size="xs" c="red" role="alert">
                {errorMessage}
              </Text>
            )}

            <Group justify="flex-end" mt="xs">
              <Button
                type="button"
                variant="default"
                onClick={onClose}
                disabled={isSaving}
              >
                Скасувати
              </Button>
              <Button type="submit" loading={isSaving}>
                Зберегти локально
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
