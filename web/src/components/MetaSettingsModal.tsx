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

  const [hasSavedYtKey, setHasSavedYtKey] = useState(false);
  const [newYtKey, setNewYtKey] = useState('');
  const [clearYtKey, setClearYtKey] = useState(false);

  const [hasSavedMetaToken, setHasSavedMetaToken] = useState(false);
  const [newMetaToken, setNewMetaToken] = useState('');
  const [clearMetaToken, setClearMetaToken] = useState(false);
  const [igAccountId, setIgAccountId] = useState('');
  const [fbPageId, setFbPageId] = useState('');

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) {
      return;
    }
    setErrorMessage(null);
    setNewYtKey('');
    setClearYtKey(false);
    setNewMetaToken('');
    setClearMetaToken(false);
    setIsLoading(true);

    fetchMetaSettings()
      .then((view) => {
        setHasSavedYtKey(view.hasYoutubeApiKey);
        setHasSavedMetaToken(view.hasToken);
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
        ...(newYtKey.trim().length > 0 ? { youtubeApiKey: newYtKey.trim() } : {}),
        ...(clearYtKey ? { clearYoutubeApiKey: true } : {}),
        ...(newMetaToken.trim().length > 0
          ? { metaAccessToken: newMetaToken.trim() }
          : {}),
        ...(clearMetaToken ? { clearToken: true } : {}),
        instagramBusinessAccountId: igAccountId.trim(),
        facebookPageId: fbPageId.trim(),
      });
      setHasSavedYtKey(updated.hasYoutubeApiKey);
      setHasSavedMetaToken(updated.hasToken);
      onSaved('Налаштування збережено локально.');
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
            Налаштування
          </Text>
        </Group>
      }
    >
      {isLoading ? (
        <Group justify="center" py="lg" gap="xs">
          <Loader size="xs" />
          <Text size="sm" c="dimmed">
            Завантажуємо налаштування...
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
                Програма працює з коробки без жодних ключів. Якщо у вас багато
                великих YouTube-каналів (100+ Shorts), безкоштовний ключ{' '}
                <b>YouTube Data API v3</b> дозволяє збирати по 50 відео за 1 запит
                миттєво та без лімітів.
              </Text>
            </Alert>

            <Group justify="space-between" align="center">
              <Text size="xs" fw={600}>
                Ключ YouTube Data API (необов’язково):
              </Text>
              <Badge
                size="sm"
                variant="light"
                color={hasSavedYtKey ? 'teal' : 'gray'}
              >
                {hasSavedYtKey ? 'Підключено' : 'Не використовується'}
              </Badge>
            </Group>

            <PasswordInput
              label={
                hasSavedYtKey
                  ? 'Новий ключ YouTube Data API (залиште порожнім, щоб не змінювати)'
                  : 'Ключ YouTube Data API'
              }
              name="youtubeApiKey"
              placeholder="AIzaSy..."
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={clearYtKey}
              value={newYtKey}
              onChange={(e) => setNewYtKey(e.currentTarget.value)}
            />

            {hasSavedYtKey && (
              <Checkbox
                name="clearYoutubeApiKey"
                label="Видалити збережений ключ YouTube API"
                checked={clearYtKey}
                onChange={(e) => setClearYtKey(e.currentTarget.checked)}
              />
            )}

            {/* Meta Graph API tucked cleanly inside collapsed native <details> */}
            <details className="yt-info-details">
              <summary>
                Додатково: Meta Graph API (для бізнес-акаунтів Instagram /
                Facebook)
              </summary>

              <Stack gap="sm" mt="xs">
                <Group justify="space-between" align="center">
                  <Text size="xs" c="dimmed">
                    Статус Meta API:
                  </Text>
                  <Badge
                    size="xs"
                    variant="light"
                    color={hasSavedMetaToken ? 'teal' : 'gray'}
                  >
                    {hasSavedMetaToken ? 'Ключ збережено' : 'Не підключено'}
                  </Badge>
                </Group>

                <PasswordInput
                  size="xs"
                  label={
                    hasSavedMetaToken
                      ? 'Новий Meta Access Token'
                      : 'Meta Access Token'
                  }
                  name="metaAccessToken"
                  placeholder="EAAB..."
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={clearMetaToken}
                  value={newMetaToken}
                  onChange={(e) => setNewMetaToken(e.currentTarget.value)}
                />

                {hasSavedMetaToken && (
                  <Checkbox
                    size="xs"
                    name="clearMetaToken"
                    label="Видалити збережений ключ Meta API"
                    checked={clearMetaToken}
                    onChange={(e) => setClearMetaToken(e.currentTarget.checked)}
                  />
                )}

                <TextInput
                  size="xs"
                  label="ID бізнес-акаунта Instagram"
                  name="instagramBusinessAccountId"
                  placeholder="17841400000000000"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={igAccountId}
                  onChange={(e) => setIgAccountId(e.currentTarget.value)}
                />

                <TextInput
                  size="xs"
                  label="ID сторінки Facebook"
                  name="facebookPageId"
                  placeholder="10008899776655"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={fbPageId}
                  onChange={(e) => setFbPageId(e.currentTarget.value)}
                />
              </Stack>
            </details>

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
                Зберегти
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
