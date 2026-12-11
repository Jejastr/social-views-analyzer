import {
  Alert,
  AppShell,
  Badge,
  Button,
  Group,
  Loader,
  Modal,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  Calculator,
  CheckCircle2,
  Download,
  Folder as FolderIcon,
  FolderPlus,
  Link2,
  Plus,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import {
  ApiRequestError,
  createAccount,
  createFolder,
  deleteAccount,
  deleteFolder,
  fetchDashboard,
  fetchYtDlpStatus,
  installYtDlpTool,
  scanAccountAuto,
  scanAccountFallback,
  updateAccount,
  updateFolder,
} from './api';
import { AccountCard, type CardFallbackNotice } from './components/AccountCard';
import { AccountFormDialog } from './components/AccountFormDialog';
import { AccountsTableView } from './components/AccountsTableView';
import { DashboardHeader, type ViewMode } from './components/DashboardHeader';
import { FallbackPasteDialog } from './components/FallbackPasteDialog';
import { FolderFormModal } from './components/FolderFormModal';
import {
  FolderSidebar,
  type ActiveFolderFilter,
} from './components/FolderSidebar';
import { GlobalStatsBar } from './components/GlobalStatsBar';
import { HistoryDialog } from './components/HistoryDialog';
import type {
  Account,
  DashboardSummary,
  Folder,
  FolderColor,
  Platform,
} from './types';
import { deriveAccountNameFromUrl, formatNumber } from './utils/format';

const EMPTY_SUMMARY: DashboardSummary = {
  accounts: [],
  folders: [],
  totalAccounts: 0,
  globalTotalViews: 0,
  globalVideoCount: 0,
  globalAverageViews: 0,
};

export function App() {
  const [navOpened, { toggle: toggleNav, close: closeNav }] = useDisclosure();
  const [viewMode, setViewMode] = useState<ViewMode>('cards');
  const [activeFilter, setActiveFilter] = useState<ActiveFolderFilter>({
    kind: 'all',
  });

  const [summary, setSummary] = useState<DashboardSummary>(EMPTY_SUMMARY);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [scanningIds, setScanningIds] = useState<ReadonlySet<number>>(new Set());
  const [cardNotices, setCardNotices] = useState<
    Readonly<Record<number, CardFallbackNotice>>
  >({});

  const [ytDlpInstalled, setYtDlpInstalled] = useState<boolean | null>(null);
  const [isInstallingYtDlp, setIsInstallingYtDlp] = useState(false);

  const [quickUrl, setQuickUrl] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickFolderValue, setQuickFolderValue] = useState<string>('');
  const [isQuickAdding, setIsQuickAdding] = useState(false);

  const [isAccountFormOpen, setIsAccountFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [fallbackAccount, setFallbackAccount] = useState<Account | null>(null);
  const [detailsAccount, setDetailsAccount] = useState<Account | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);

  const [isFolderModalOpen, setIsFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const data = await fetchDashboard();
      setSummary(data);
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося завантажити список ваших сторінок.',
      );
    } finally {
      setIsInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
    fetchYtDlpStatus()
      .then((res) => setYtDlpInstalled(res.installed))
      .catch(() => setYtDlpInstalled(null));
  }, [loadDashboard]);

  // Keep quick-add folder selector synced with currently selected folder in sidebar
  useEffect(() => {
    if (activeFilter.kind === 'folder') {
      setQuickFolderValue(String(activeFilter.folderId));
    } else {
      setQuickFolderValue('');
    }
  }, [activeFilter]);

  const foldersList = useMemo(
    () => summary.folders.map((item) => item.folder),
    [summary.folders],
  );

  const unassignedCount = useMemo(
    () => summary.accounts.filter((a) => a.account.folderId === null).length,
    [summary.accounts],
  );

  const activeFolderObj = useMemo(() => {
    if (activeFilter.kind !== 'folder') {
      return null;
    }
    return foldersList.find((f) => f.id === activeFilter.folderId) ?? null;
  }, [activeFilter, foldersList]);

  // If currently selected folder was deleted, reset to 'all'
  useEffect(() => {
    if (activeFilter.kind === 'folder' && !isInitialLoading && activeFolderObj === null) {
      setActiveFilter({ kind: 'all' });
    }
  }, [activeFilter, activeFolderObj, isInitialLoading]);

  const visibleAccounts = useMemo(() => {
    if (activeFilter.kind === 'all') {
      return summary.accounts;
    }
    if (activeFilter.kind === 'unassigned') {
      return summary.accounts.filter((a) => a.account.folderId === null);
    }
    return summary.accounts.filter(
      (a) => a.account.folderId === activeFilter.folderId,
    );
  }, [summary.accounts, activeFilter]);

  const scopedMetrics = useMemo(() => {
    let totalViews = 0;
    let videoCount = 0;
    for (const item of visibleAccounts) {
      if (item.latestSnapshot) {
        totalViews += item.latestSnapshot.totalViews;
        videoCount += item.latestSnapshot.videoCount;
      }
    }
    const averageViews = videoCount === 0 ? 0 : Math.round(totalViews / videoCount);
    const scopeLabel =
      activeFilter.kind === 'all'
        ? 'у всіх папках разом'
        : activeFilter.kind === 'unassigned'
          ? 'серед сторінок без папки'
          : `у папці «${activeFolderObj?.name ?? ''}»`;

    return {
      totalViews,
      videoCount,
      averageViews,
      accountCount: visibleAccounts.length,
      scopeLabel,
    };
  }, [visibleAccounts, activeFilter, activeFolderObj]);

  const handleAutoScan = useCallback(
    async (account: Account) => {
      setScanningIds((prev) => {
        const next = new Set(prev);
        next.add(account.id);
        return next;
      });
      setCardNotices((prev) => {
        const copy = { ...prev };
        delete copy[account.id];
        return copy;
      });

      try {
        const result = await scanAccountAuto(account.id);
        setStatusMessage(
          `Сторінка «${account.name}»: пораховано ${formatNumber(result.snapshot.totalViews)} переглядів (${formatNumber(result.snapshot.videoCount)} відео).`,
        );
        await loadDashboard();
      } catch (error) {
        if (error instanceof ApiRequestError) {
          if (error.code === 'TOOL_MISSING') {
            setYtDlpInstalled(false);
          }
          setCardNotices((prev) => ({
            ...prev,
            [account.id]: {
              code: error.code,
              message: error.userMessageUk,
              fallbackRecommended: error.fallbackRecommended,
            },
          }));
        } else {
          setCardNotices((prev) => ({
            ...prev,
            [account.id]: {
              code: 'UNKNOWN_ERROR',
              message:
                error instanceof Error
                  ? error.message
                  : 'Не вдалося автоматично порахувати перегляди.',
              fallbackRecommended: false,
            },
          }));
        }
      } finally {
        setScanningIds((prev) => {
          const next = new Set(prev);
          next.delete(account.id);
          return next;
        });
      }
    },
    [loadDashboard],
  );

  const handleRecalculateScope = useCallback(async () => {
    if (visibleAccounts.length === 0) {
      return;
    }
    setStatusMessage('Оновлюємо перегляди для вибраних сторінок...');
    for (const item of visibleAccounts) {
      await handleAutoScan(item.account);
    }
  }, [visibleAccounts, handleAutoScan]);

  const handleInstallYtDlp = useCallback(
    async (accountToScanAfter?: Account) => {
      setIsInstallingYtDlp(true);
      setStatusMessage('Завантажуємо модуль автоматичного підрахунку...');
      try {
        const res = await installYtDlpTool();
        setYtDlpInstalled(res.installed);
        setCardNotices((prev) => {
          const next: Record<number, CardFallbackNotice> = {};
          for (const [key, val] of Object.entries(prev)) {
            if (val.code !== 'TOOL_MISSING') {
              next[Number(key)] = val;
            }
          }
          return next;
        });
        setStatusMessage('Автоматичний підрахунок увімкнено!');

        if (accountToScanAfter) {
          await handleAutoScan(accountToScanAfter);
        } else {
          const unscanned = visibleAccounts.find((a) => a.latestSnapshot === null);
          if (unscanned) {
            await handleAutoScan(unscanned.account);
          }
        }
      } catch (error) {
        setStatusMessage(
          error instanceof Error
            ? error.message
            : 'Не вдалося завантажити модуль автоматично. Перевірте підключення до інтернету.',
        );
      } finally {
        setIsInstallingYtDlp(false);
      }
    },
    [handleAutoScan, visibleAccounts],
  );

  const handleQuickSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmedUrl = quickUrl.trim();
      if (!trimmedUrl) {
        return;
      }

      const existing = summary.accounts.find(
        (item) => item.account.url.trim().toLowerCase() === trimmedUrl.toLowerCase(),
      );
      if (existing) {
        setQuickUrl('');
        setQuickName('');
        await handleAutoScan(existing.account);
        return;
      }

      setIsQuickAdding(true);
      try {
        const resolvedName =
          quickName.trim() || deriveAccountNameFromUrl(trimmedUrl);
        const folderId = quickFolderValue ? Number(quickFolderValue) : null;
        const created = await createAccount({
          name: resolvedName,
          url: trimmedUrl,
          folderId,
        });
        setQuickUrl('');
        setQuickName('');
        await loadDashboard();
        await handleAutoScan(created);
      } catch (error) {
        setStatusMessage(
          error instanceof Error
            ? error.message
            : 'Не вдалося додати сторінку. Перевірте посилання.',
        );
      } finally {
        setIsQuickAdding(false);
      }
    },
    [
      quickUrl,
      quickName,
      quickFolderValue,
      summary.accounts,
      loadDashboard,
      handleAutoScan,
    ],
  );

  const handleSaveAccount = useCallback(
    async (input: {
      name: string;
      url: string;
      platform?: Platform;
      folderId: number | null;
    }) => {
      if (editingAccount) {
        await updateAccount(editingAccount.id, input);
        setStatusMessage(`Зміни для «${input.name}» збережено.`);
        await loadDashboard();
      } else {
        const created = await createAccount(input);
        await loadDashboard();
        void handleAutoScan(created);
      }
    },
    [editingAccount, loadDashboard, handleAutoScan],
  );

  const handleMoveToFolder = useCallback(
    async (account: Account, folderId: number | null) => {
      try {
        await updateAccount(account.id, { folderId });
        await loadDashboard();
      } catch (error) {
        setStatusMessage(
          error instanceof Error ? error.message : 'Не вдалося перемістити сторінку.',
        );
      }
    },
    [loadDashboard],
  );

  const handleConfirmDeleteAccount = useCallback(async () => {
    if (!deletingAccount) {
      return;
    }
    const target = deletingAccount;
    try {
      await deleteAccount(target.id);
      setStatusMessage(`Сторінку «${target.name}» видалено зі списку.`);
      setDeletingAccount(null);
      await loadDashboard();
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : 'Не вдалося видалити сторінку.',
      );
    }
  }, [deletingAccount, loadDashboard]);

  const handleSaveFolder = useCallback(
    async (data: { name: string; color: FolderColor }) => {
      if (editingFolder) {
        await updateFolder(editingFolder.id, data);
        setStatusMessage(`Папку «${data.name}» оновлено.`);
      } else {
        const created = await createFolder(data);
        setActiveFilter({ kind: 'folder', folderId: created.id });
        setStatusMessage(`Створено папку «${created.name}».`);
      }
      await loadDashboard();
    },
    [editingFolder, loadDashboard],
  );

  const handleConfirmDeleteFolder = useCallback(async () => {
    if (!deletingFolder) {
      return;
    }
    const target = deletingFolder;
    try {
      await deleteFolder(target.id);
      setDeletingFolder(null);
      setStatusMessage(
        `Папку «${target.name}» видалено (усі її сторінки збережено в розділі «Без папки»).`,
      );
      await loadDashboard();
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : 'Не вдалося видалити папку.',
      );
    }
  }, [deletingFolder, loadDashboard]);

  const handleFallbackSubmit = useCallback(
    async (
      accountId: number,
      data: { rawText: string; excludePinned: boolean },
    ) => {
      const result = await scanAccountFallback(accountId, data);
      setCardNotices((prev) => {
        const copy = { ...prev };
        delete copy[accountId];
        return copy;
      });
      setStatusMessage(
        `Пораховано ${formatNumber(result.snapshot.totalViews)} переглядів (${formatNumber(result.snapshot.videoCount)} відео).`,
      );
      await loadDashboard();
    },
    [loadDashboard],
  );

  const quickFolderSelectData = useMemo(
    () => [
      { value: '', label: 'Без папки' },
      ...foldersList.map((f) => ({ value: String(f.id), label: f.name })),
    ],
    [foldersList],
  );

  const viewTitle =
    activeFilter.kind === 'all'
      ? 'Усі сторінки'
      : activeFilter.kind === 'unassigned'
        ? 'Сторінки без папки'
        : activeFolderObj?.name ?? 'Папка';

  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{
        width: 270,
        breakpoint: 'sm',
        collapsed: { mobile: !navOpened },
      }}
      padding="lg"
    >
      <AppShell.Header>
        <DashboardHeader
          navOpened={navOpened}
          onToggleNav={toggleNav}
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          onAddAccount={() => {
            setEditingAccount(null);
            setIsAccountFormOpen(true);
          }}
          onRefreshScope={() => void handleRecalculateScope()}
          isBusy={scanningIds.size > 0 || isInstallingYtDlp}
          hasAccountsInScope={visibleAccounts.length > 0}
        />
      </AppShell.Header>

      <AppShell.Navbar>
        <FolderSidebar
          activeFilter={activeFilter}
          onSelectFilter={(filter) => {
            setActiveFilter(filter);
            closeNav();
          }}
          folders={summary.folders}
          totalAccountsCount={summary.totalAccounts}
          unassignedAccountsCount={unassignedCount}
          onCreateFolder={() => {
            setEditingFolder(null);
            setIsFolderModalOpen(true);
          }}
          onEditFolder={(folder) => {
            setEditingFolder(folder);
            setIsFolderModalOpen(true);
          }}
          onDeleteFolder={(folder) => setDeletingFolder(folder)}
        />
      </AppShell.Navbar>

      <AppShell.Main>
        <Stack gap="lg" maw={1280} mx="auto">
          <Group justify="space-between" align="center">
            <Group gap="xs">
              {activeFolderObj && (
                <FolderIcon
                  size={22}
                  color={`var(--mantine-color-${activeFolderObj.color}-6)`}
                />
              )}
              <Title order={3}>{viewTitle}</Title>
              <Badge variant="light" color={activeFolderObj?.color ?? 'gray'}>
                {visibleAccounts.length}
              </Badge>
            </Group>

            {foldersList.length === 0 && (
              <Button
                variant="subtle"
                size="xs"
                leftSection={<FolderPlus size={14} />}
                onClick={() => {
                  setEditingFolder(null);
                  setIsFolderModalOpen(true);
                }}
              >
                Створити папку для ГЕО
              </Button>
            )}
          </Group>

          <GlobalStatsBar
            totalViews={scopedMetrics.totalViews}
            videoCount={scopedMetrics.videoCount}
            averageViews={scopedMetrics.averageViews}
            accountCount={scopedMetrics.accountCount}
            scopeLabel={scopedMetrics.scopeLabel}
          />

          {ytDlpInstalled === false && (
            <Alert
              color="orange"
              variant="light"
              title="Увімкніть автоматичний підрахунок за посиланням"
              icon={<Download size={18} />}
            >
              <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                <Text size="sm">
                  Щоб програма сама відкривала посилання й рахувала перегляди без ручної
                  роботи, натисніть кнопку праворуч. Це безкоштовно і займає кілька
                  секунд.
                </Text>
                <Button
                  size="xs"
                  leftSection={<Download size={14} />}
                  loading={isInstallingYtDlp}
                  onClick={() => void handleInstallYtDlp()}
                >
                  Увімкнути автопідрахунок
                </Button>
              </Group>
            </Alert>
          )}

          <Paper withBorder p="md" radius="md">
            <form onSubmit={(e) => void handleQuickSubmit(e)}>
              <Group align="flex-end" gap="sm" wrap="wrap">
                <TextInput
                  flex={2}
                  miw={240}
                  name="quickUrl"
                  type="url"
                  required
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  leftSection={<Link2 size={15} />}
                  label="Швидке додавання за посиланням"
                  placeholder="https://www.youtube.com/@ваш_канал або https://www.tiktok.com/@нік"
                  value={quickUrl}
                  onChange={(e) => setQuickUrl(e.currentTarget.value)}
                />

                <TextInput
                  flex={1}
                  miw={170}
                  name="quickName"
                  label="Назва для себе (необов’язково)"
                  placeholder="Наприклад: Канал США"
                  value={quickName}
                  onChange={(e) => setQuickName(e.currentTarget.value)}
                />

                {foldersList.length > 0 && (
                  <Select
                    w={180}
                    name="quickFolder"
                    label="Папка / ГЕО"
                    data={quickFolderSelectData}
                    value={quickFolderValue}
                    onChange={(val) => setQuickFolderValue(val ?? '')}
                  />
                )}

                <Button
                  type="submit"
                  leftSection={<Calculator size={16} />}
                  loading={isQuickAdding}
                  disabled={isInstallingYtDlp}
                >
                  Порахувати перегляди
                </Button>
              </Group>
            </form>
          </Paper>

          {statusMessage && (
            <Alert
              color="blue"
              variant="light"
              withCloseButton
              closeButtonLabel="Закрити повідомлення"
              onClose={() => setStatusMessage(null)}
              icon={<CheckCircle2 size={17} />}
            >
              {statusMessage}
            </Alert>
          )}

          {isInitialLoading ? (
            <Paper withBorder p="xl" radius="md" ta="center">
              <Group justify="center" gap="sm">
                <Loader size="sm" />
                <Text size="sm" c="dimmed">
                  Завантажуємо ваші сторінки...
                </Text>
              </Group>
            </Paper>
          ) : visibleAccounts.length === 0 ? (
            <Paper withBorder p={40} radius="md" ta="center">
              <Stack align="center" gap="xs" maw={480} mx="auto">
                <Text fw={700} size="lg">
                  {activeFilter.kind === 'folder'
                    ? `У папці «${activeFolderObj?.name ?? ''}» ще немає сторінок`
                    : 'Додайте першу сторінку для підрахунку переглядів'}
                </Text>
                <Text size="sm" c="dimmed">
                  Вставте посилання на свій профіль у поле вище та натисніть «Порахувати
                  перегляди» — програма сама збере всі короткі відео і порахує точну суму.
                </Text>
                <Group mt="xs">
                  <Button
                    variant="light"
                    leftSection={<Plus size={15} />}
                    onClick={() => {
                      setEditingAccount(null);
                      setIsAccountFormOpen(true);
                    }}
                  >
                    Додати сторінку через форму
                  </Button>
                </Group>
              </Stack>
            </Paper>
          ) : viewMode === 'table' ? (
            <AccountsTableView
              accounts={visibleAccounts}
              folders={foldersList}
              scanningIds={scanningIds}
              onAutoScan={(acc) => void handleAutoScan(acc)}
              onOpenDetails={(acc) => setDetailsAccount(acc)}
              onMoveToFolder={(acc, fid) => void handleMoveToFolder(acc, fid)}
              onOpenFallback={(acc) => setFallbackAccount(acc)}
              onEdit={(acc) => {
                setEditingAccount(acc);
                setIsAccountFormOpen(true);
              }}
              onDelete={(acc) => setDeletingAccount(acc)}
            />
          ) : (
            <SimpleGrid cols={{ base: 1, md: 2, xl: 3 }} spacing="md">
              {visibleAccounts.map((overview) => (
                <AccountCard
                  key={overview.account.id}
                  overview={overview}
                  folders={foldersList}
                  showFolderBadge={activeFilter.kind === 'all'}
                  isScanning={scanningIds.has(overview.account.id)}
                  isInstallingYtDlp={isInstallingYtDlp}
                  notice={cardNotices[overview.account.id]}
                  onAutoScan={(acc) => void handleAutoScan(acc)}
                  onInstallYtDlpAndScan={(acc) => void handleInstallYtDlp(acc)}
                  onMoveToFolder={(acc, fid) => void handleMoveToFolder(acc, fid)}
                  onOpenFallback={(acc) => setFallbackAccount(acc)}
                  onOpenDetails={(acc) => setDetailsAccount(acc)}
                  onEdit={(acc) => {
                    setEditingAccount(acc);
                    setIsAccountFormOpen(true);
                  }}
                  onDelete={(acc) => setDeletingAccount(acc)}
                />
              ))}
            </SimpleGrid>
          )}
        </Stack>
      </AppShell.Main>

      <FolderFormModal
        opened={isFolderModalOpen}
        editingFolder={editingFolder}
        onClose={() => setIsFolderModalOpen(false)}
        onSubmit={handleSaveFolder}
      />

      <AccountFormDialog
        isOpen={isAccountFormOpen}
        editingAccount={editingAccount}
        folders={foldersList}
        defaultFolderId={
          activeFilter.kind === 'folder' ? activeFilter.folderId : null
        }
        onClose={() => setIsAccountFormOpen(false)}
        onSubmit={handleSaveAccount}
      />

      <FallbackPasteDialog
        isOpen={fallbackAccount !== null}
        account={fallbackAccount}
        onClose={() => setFallbackAccount(null)}
        onSubmit={handleFallbackSubmit}
      />

      <HistoryDialog
        isOpen={detailsAccount !== null}
        account={detailsAccount}
        onClose={() => setDetailsAccount(null)}
      />

      <Modal
        opened={deletingAccount !== null}
        onClose={() => setDeletingAccount(null)}
        centered
        title={
          <Text fw={700} size="md">
            Видалити сторінку зі списку?
          </Text>
        }
      >
        <Stack gap="md">
          <Text size="sm">
            Сторінку <b>«{deletingAccount?.name ?? ''}»</b> та історію її підрахунків буде
            видалено з програми. На ваш профіль у соцмережі це ніяк не вплине.
          </Text>
          <Group justify="flex-end">
            <Button
              variant="default"
              data-autofocus
              onClick={() => setDeletingAccount(null)}
            >
              Залишити
            </Button>
            <Button color="red" onClick={() => void handleConfirmDeleteAccount()}>
              Видалити зі списку
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={deletingFolder !== null}
        onClose={() => setDeletingFolder(null)}
        centered
        title={
          <Text fw={700} size="md">
            Видалити папку «{deletingFolder?.name ?? ''}»?
          </Text>
        }
      >
        <Stack gap="md">
          <Text size="sm">
            Саму папку буде видалено, але <b>усі сторінки та їхні перегляди залишаться</b>{' '}
            і просто перейдуть у розділ «Без папки».
          </Text>
          <Group justify="flex-end">
            <Button
              variant="default"
              data-autofocus
              onClick={() => setDeletingFolder(null)}
            >
              Скасувати
            </Button>
            <Button color="red" onClick={() => void handleConfirmDeleteFolder()}>
              Видалити папку
            </Button>
          </Group>
        </Stack>
      </Modal>
    </AppShell>
  );
}
