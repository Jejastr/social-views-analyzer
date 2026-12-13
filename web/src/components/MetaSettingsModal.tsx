import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  Modal,
  PasswordInput,
  Select,
  Stack,
  Tabs,
  Text,
  TextInput,
} from '@mantine/core';
import {
  Archive,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  Settings,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';

import {
  downloadPortableZip,
  exportBackupData,
  fetchMetaSettings,
  fetchSystemInfo,
  restoreBackupData,
  saveMetaSettings,
} from '../api';
import type { BackupPayload, GeminiModelId, SystemInfoResponse } from '../types';
import { triggerJsonDownload } from '../utils/browserActions';

export type SettingsModalTab = 'backup' | 'ai' | 'sources';

const FREE_GEMINI_MODELS: readonly { value: GeminiModelId; label: string }[] = [
  {
    value: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Рекомендовано · Безкоштовний тариф)',
  },
  {
    value: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (Найшвидша · Безкоштовний тариф)',
  },
  {
    value: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite (Резервна · Безкоштовний тариф)',
  },
];

export interface MetaSettingsModalProps {
  opened: boolean;
  initialTab?: SettingsModalTab;
  onClose: () => void;
  onSaved: (message: string) => void;
  onBackupRestored?: (message: string) => void;
}

function isValidBackupShape(raw: unknown): raw is BackupPayload {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  return (
    obj.format === 'social-views-analyzer-backup' &&
    obj.version === 1 &&
    Array.isArray(obj.folders) &&
    Array.isArray(obj.accounts) &&
    Array.isArray(obj.snapshots)
  );
}

export function MetaSettingsModal({
  opened,
  initialTab = 'backup',
  onClose,
  onSaved,
  onBackupRestored,
}: MetaSettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<SettingsModalTab>(initialTab);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isExportingPortable, setIsExportingPortable] = useState(false);
  const [includeEnvInPortable, setIncludeEnvInPortable] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);
  const [systemInfo, setSystemInfo] = useState<SystemInfoResponse | null>(null);
  const [pendingBackup, setPendingBackup] = useState<BackupPayload | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  const [hasSavedYtKey, setHasSavedYtKey] = useState(false);
  const [newYtKey, setNewYtKey] = useState('');
  const [clearYtKey, setClearYtKey] = useState(false);

  const [hasSavedMetaToken, setHasSavedMetaToken] = useState(false);
  const [newMetaToken, setNewMetaToken] = useState('');
  const [clearMetaToken, setClearMetaToken] = useState(false);
  const [igAccountId, setIgAccountId] = useState('');
  const [fbPageId, setFbPageId] = useState('');

  const [hasSavedGeminiKey, setHasSavedGeminiKey] = useState(false);
  const [newGeminiKey, setNewGeminiKey] = useState('');
  const [clearGeminiKey, setClearGeminiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState<GeminiModelId>('gemini-4-hydrogen');

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) {
      return;
    }
    setActiveTab(initialTab);
    setErrorMessage(null);
    setPendingBackup(null);
    setBackupNotice(null);
    setIncludeEnvInPortable(false);
    setNewYtKey('');
    setClearYtKey(false);
    setNewMetaToken('');
    setClearMetaToken(false);
    setNewGeminiKey('');
    setClearGeminiKey(false);
    setIsLoading(true);

    fetchMetaSettings()
      .then((view) => {
        setHasSavedYtKey(view.hasYoutubeApiKey);
        setHasSavedMetaToken(view.hasToken);
        setIgAccountId(view.instagramBusinessAccountId);
        setFbPageId(view.facebookPageId);
        setHasSavedGeminiKey(view.hasGeminiApiKey);
        const safeModel =
          view.geminiModel === 'gemini-4-neon'
            ? 'gemini-4-hydrogen'
            : view.geminiModel;
        setGeminiModel(safeModel);
      })
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Не вдалося завантажити налаштування.',
        );
      })
      .finally(() => setIsLoading(false));

    fetchSystemInfo()
      .then((info) => setSystemInfo(info))
      .catch(() => {
        // Optional diagnostics strip
      });
  }, [opened, initialTab]);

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
        ...(newGeminiKey.trim().length > 0 ? { geminiApiKey: newGeminiKey.trim() } : {}),
        ...(clearGeminiKey ? { clearGeminiApiKey: true } : {}),
        geminiModel,
      });
      setHasSavedYtKey(updated.hasYoutubeApiKey);
      setHasSavedMetaToken(updated.hasToken);
      setHasSavedGeminiKey(updated.hasGeminiApiKey);
      setGeminiModel(updated.geminiModel);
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

  const handleExportBackup = async (): Promise<void> => {
    setErrorMessage(null);
    setBackupNotice(null);
    setIsExportingBackup(true);
    try {
      const payload = await exportBackupData();
      const todayIso = new Date().toISOString().slice(0, 10);
      triggerJsonDownload(
        `social-views-backup-${todayIso}.json`,
        JSON.stringify(payload, null, 2),
      );
      setBackupNotice(
        `Копію даних збережено (${String(payload.accounts.length)} стор., ${String(payload.snapshots.length)} підрахунків).`,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося експортувати резервну копію.',
      );
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleDownloadPortableZip = async (): Promise<void> => {
    setErrorMessage(null);
    setBackupNotice(null);
    setIsExportingPortable(true);
    try {
      const result = await downloadPortableZip(includeEnvInPortable);
      const sizeKb = (result.sizeBytes / 1024).toFixed(0);
      setBackupNotice(`Архів збережено: ${result.filename} (${sizeKb} КБ).`);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося завантажити переносний архів.',
      );
    } finally {
      setIsExportingPortable(false);
    }
  };

  const handleBackupFileSelected = async (
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) {
      return;
    }

    setErrorMessage(null);
    setBackupNotice(null);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      if (!isValidBackupShape(parsed)) {
        setPendingBackup(null);
        setErrorMessage(
          'Цей файл не схожий на резервну копію Social Views Analyzer (.json).',
        );
        return;
      }
      setPendingBackup(parsed);
    } catch {
      setPendingBackup(null);
      setErrorMessage('Не вдалося прочитати JSON-файл резервної копії.');
    }
  };

  const handleConfirmRestoreBackup = async (): Promise<void> => {
    if (!pendingBackup) {
      return;
    }
    setErrorMessage(null);
    setIsRestoringBackup(true);
    try {
      const result = await restoreBackupData(pendingBackup);
      setPendingBackup(null);
      const message = `Дані відновлено (${String(result.foldersCount)} пап., ${String(result.accountsCount)} стор., ${String(result.snapshotsCount)} підрахунків).`;
      if (onBackupRestored) {
        onBackupRestored(message);
      } else {
        onSaved(message);
      }
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося відновити дані з резервної копії.',
      );
    } finally {
      setIsRestoringBackup(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      centered
      size={540}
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
          <Tabs
            value={activeTab}
            onChange={(val) => {
              if (val === 'backup' || val === 'ai' || val === 'sources') {
                setActiveTab(val);
              }
            }}
          >
            <Tabs.List mb="md">
              <Tabs.Tab value="ai" leftSection={<Sparkles size={14} />}>
                AI-аналіз
              </Tabs.Tab>
              <Tabs.Tab value="backup" leftSection={<HardDrive size={14} />}>
                Копія даних
              </Tabs.Tab>
              <Tabs.Tab value="sources" leftSection={<KeyRound size={14} />}>
                Ключі соцмереж
              </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="ai">
              <Stack gap="sm">
                <Group justify="space-between" align="center">
                  <Text size="xs" fw={600}>
                    Ключ Google Gemini API
                  </Text>
                  <Badge
                    size="sm"
                    variant="light"
                    color={hasSavedGeminiKey ? 'teal' : 'gray'}
                  >
                    {hasSavedGeminiKey ? 'Підключено' : 'Не підключено'}
                  </Badge>
                </Group>

                <Text size="xs" c="dimmed" lh={1.5}>
                  Потрібен для AI-розбору ваших відео в розділі «Аналізатор».{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      color: '#fbbf24',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <span>Отримати безкоштовний ключ у Google AI Studio</span>
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                </Text>

                <PasswordInput
                  size="xs"
                  label={
                    hasSavedGeminiKey
                      ? 'Новий ключ (залиште порожнім, щоб не змінювати)'
                      : 'Вставте ключ Gemini API'
                  }
                  name="geminiApiKey"
                  placeholder="AIzaSy..."
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={clearGeminiKey}
                  value={newGeminiKey}
                  onChange={(e) => setNewGeminiKey(e.currentTarget.value)}
                />

                {hasSavedGeminiKey && (
                  <Checkbox
                    size="xs"
                    name="clearGeminiApiKey"
                    label="Видалити збережений ключ Gemini API"
                    checked={clearGeminiKey}
                    onChange={(e) => setClearGeminiKey(e.currentTarget.checked)}
                  />
                )}

                <Select
                  size="xs"
                  label="Основна модель (безкоштовний тариф)"
                  description="При перевантаженні серверів Google чи ліміті програма сама перемкнеться на резервну модель."
                  data={[...FREE_GEMINI_MODELS]}
                  value={geminiModel}
                  onChange={(val) => {
                    if (val) {
                      setGeminiModel(val as GeminiModelId);
                    }
                  }}
                />
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="backup">
              <Stack gap="sm">
                {systemInfo && (
                  <Text size="xs" c="dimmed" className="tabular-nums">
                    Версія v{systemInfo.version} · {systemInfo.accountsCount} стор. ·{' '}
                    {systemInfo.snapshotsCount} підрахунків
                    {systemInfo.dbSizeBytes > 0
                      ? systemInfo.dbSizeBytes >= 1024 * 1024
                        ? ` · ${(systemInfo.dbSizeBytes / (1024 * 1024)).toFixed(2)} МБ`
                        : ` · ${String(Math.max(1, Math.round(systemInfo.dbSizeBytes / 1024)))} КБ`
                      : ''}
                  </Text>
                )}

                <Text size="xs" c="dimmed" lh={1.5}>
                  Зберігає всі папки, сторінки, проєкти, нотатки, теги, AI-кеш та історію
                  підрахунків в один файл <code>.json</code> (без ваших API-ключів).
                </Text>

                <Group gap="xs" wrap="wrap">
                  <Button
                    type="button"
                    size="xs"
                    variant="light"
                    leftSection={<Download size={14} />}
                    loading={isExportingBackup}
                    disabled={isRestoringBackup || isExportingPortable}
                    onClick={() => void handleExportBackup()}
                  >
                    Зберегти копію
                  </Button>

                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    leftSection={<Upload size={14} />}
                    disabled={isExportingBackup || isRestoringBackup || isExportingPortable}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Відновити з файлу
                  </Button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleBackupFileSelected(e)}
                  />
                </Group>

                <div
                  style={{
                    borderTop: '1px solid var(--obsidian-border)',
                    paddingTop: 12,
                  }}
                >
                  <Stack gap="xs">
                    <Text size="xs" fw={600}>
                      Перенесення на інший ПК (.zip)
                    </Text>
                    <Text size="xs" c="dimmed" lh={1.5}>
                      Збирає легкий ZIP-архів із програмою та базою даних — на новому
                      пристрої достатньо розпакувати й запустити <code>start.cmd</code>.
                    </Text>
                    <Checkbox
                      size="xs"
                      label="Включити мої API-ключі (.env) у ZIP"
                      checked={includeEnvInPortable}
                      disabled={isExportingPortable || isRestoringBackup}
                      onChange={(e) => setIncludeEnvInPortable(e.currentTarget.checked)}
                    />
                    <Group gap="xs">
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        leftSection={<Archive size={14} />}
                        loading={isExportingPortable}
                        disabled={isExportingBackup || isRestoringBackup}
                        onClick={() => void handleDownloadPortableZip()}
                      >
                        Завантажити архів (.zip)
                      </Button>
                    </Group>
                  </Stack>
                </div>

                {backupNotice && (
                  <Text size="xs" c="teal">
                    {backupNotice}
                  </Text>
                )}

                {pendingBackup && (
                  <Alert color="orange" variant="light" radius="md" p="xs">
                    <Stack gap="xs">
                      <Text size="xs">
                        У файлі: <b>{pendingBackup.folders.length}</b> пап.,{' '}
                        <b>{pendingBackup.accounts.length}</b> стор.,{' '}
                        <b>{pendingBackup.snapshots.length}</b> підрахунків. Поточну базу
                        буде замінено — продовжити?
                      </Text>
                      <Group gap="xs">
                        <Button
                          type="button"
                          size="compact-xs"
                          color="orange"
                          loading={isRestoringBackup}
                          onClick={() => void handleConfirmRestoreBackup()}
                        >
                          Підтвердити відновлення
                        </Button>
                        <Button
                          type="button"
                          size="compact-xs"
                          variant="default"
                          disabled={isRestoringBackup}
                          onClick={() => setPendingBackup(null)}
                        >
                          Скасувати
                        </Button>
                      </Group>
                    </Stack>
                  </Alert>
                )}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="sources">
              <Stack gap="sm">
                <Alert
                  color="gray"
                  variant="light"
                  radius="md"
                  p="xs"
                  icon={<KeyRound size={15} />}
                >
                  <Text size="xs">
                    Збір переглядів працює з коробки без ключів. Ключ{' '}
                    <b>YouTube Data API v3</b> корисний лише якщо у вас багато великих
                    каналів (100+ Shorts).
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
                  size="xs"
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
                    size="xs"
                    name="clearYoutubeApiKey"
                    label="Видалити збережений ключ YouTube API"
                    checked={clearYtKey}
                    onChange={(e) => setClearYtKey(e.currentTarget.checked)}
                  />
                )}

                <details className="yt-info-details">
                  <summary>
                    Додатково: Meta Graph API (для бізнес-акаунтів Instagram / Facebook)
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
              </Stack>
            </Tabs.Panel>

            {errorMessage && (
              <Text size="xs" c="red" role="alert" mt="sm">
                {errorMessage}
              </Text>
            )}

            <Group justify="flex-end" mt="md">
              {activeTab === 'backup' ? (
                <Button type="button" variant="default" onClick={onClose}>
                  Закрити
                </Button>
              ) : (
                <>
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
                </>
              )}
            </Group>
          </Tabs>
        </form>
      )}
    </Modal>
  );
}
