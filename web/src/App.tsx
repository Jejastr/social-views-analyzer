import {
  Alert,
  AppShell,
  Button,
  Collapse,
  Group,
  Loader,
  Modal,
  Select,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import {
  Calendar,
  CheckCircle2,
  Download,
  Link2,
  Plus,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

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
  scanAccountImported,
  updateAccount,
  updateFolder,
} from './api';
import { AccountCard, type CardFallbackNotice } from './components/AccountCard';
import { AccountFormDialog } from './components/AccountFormDialog';
import { AccountsTableView } from './components/AccountsTableView';
import {
  DashboardHeader,
  type AppRoute,
  type ViewMode,
} from './components/DashboardHeader';
import { FallbackPasteDialog } from './components/FallbackPasteDialog';
import { FolderFormModal } from './components/FolderFormModal';
import {
  FolderSidebar,
  type ActiveFolderFilter,
} from './components/FolderSidebar';
import { GlobalStatsBar } from './components/GlobalStatsBar';
import type { SettingsModalTab } from './components/MetaSettingsModal';
import { ProjectGroupCard } from './components/ProjectGroupCard';
import {
  ScopeFilterBar,
  type PlatformCountChip,
} from './components/ScopeFilterBar';

const ContentAnalyzerView = lazy(() =>
  import('./components/ContentAnalyzerView').then((m) => ({
    default: m.ContentAnalyzerView,
  })),
);
const HistoryDialog = lazy(() =>
  import('./components/HistoryDialog').then((m) => ({
    default: m.HistoryDialog,
  })),
);
const MergeProjectModal = lazy(() =>
  import('./components/MergeProjectModal').then((m) => ({
    default: m.MergeProjectModal,
  })),
);
const ReelsBookmarkletModal = lazy(() =>
  import('./components/ReelsBookmarkletModal').then((m) => ({
    default: m.ReelsBookmarkletModal,
  })),
);
const MetaSettingsModal = lazy(() =>
  import('./components/MetaSettingsModal').then((m) => ({
    default: m.MetaSettingsModal,
  })),
);
import type {
  Account,
  DashboardSummary,
  Folder,
  FolderColor,
  Platform,
} from './types';
import {
  decodeBookmarkletImportPayload,
  matchAccountForBookmarkletImport,
  type BookmarkletImportPayload,
} from './utils/bookmarklet';
import {
  resolveDateFilterRange,
  type VideoDateFilter,
  type VideoDatePreset,
} from './utils/dateFilter';
import {
  deriveAccountNameFromUrl,
  formatNumber,
  PLATFORM_LABELS,
} from './utils/format';
import {
  collectDistinctProjectNames,
  groupAndSortAccounts,
  normalizeProjectKey,
  type AccountSortBy,
} from './utils/projects';

const DASHBOARD_DATE_PRESETS: readonly { value: VideoDatePreset; label: string }[] = [
  { value: 'all', label: 'За весь час' },
  { value: '7d', label: '7 днів' },
  { value: '30d', label: '30 днів' },
  { value: 'thisMonth', label: 'Цей місяць' },
  { value: 'custom', label: 'Період' },
];

interface BatchScanProgress {
  completed: number;
  total: number;
  currentName: string;
  succeeded: number;
  failed: number;
}

const EMPTY_SUMMARY: DashboardSummary = {
  accounts: [],
  folders: [],
  totalAccounts: 0,
  globalTotalViews: 0,
  globalVideoCount: 0,
  globalAverageViews: 0,
};

const PLATFORM_ORDER: readonly Platform[] = [
  'youtube',
  'tiktok',
  'instagram',
  'facebook',
];

const SIDEBAR_STORAGE_WIDTH_KEY = 'sva:sidebar-width';
const SIDEBAR_STORAGE_COLLAPSED_KEY = 'sva:sidebar-collapsed';
const SIDEBAR_DEFAULT_WIDTH = 256;
const SIDEBAR_MIN_WIDTH = 216;
const SIDEBAR_MAX_WIDTH = 380;
const SIDEBAR_COLLAPSED_WIDTH = 76;
const SIDEBAR_COLLAPSE_THRESHOLD = 170;
const SIDEBAR_EXPAND_THRESHOLD = 115;

function clampSidebarWidth(value: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(value)));
}

function readInitialSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_WIDTH_KEY);
    if (!raw) {
      return SIDEBAR_DEFAULT_WIDTH;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed)
      ? clampSidebarWidth(parsed)
      : SIDEBAR_DEFAULT_WIDTH;
  } catch {
    return SIDEBAR_DEFAULT_WIDTH;
  }
}

function readInitialSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function readInitialRoute(): AppRoute {
  return window.location.pathname.startsWith('/analyzer')
    ? 'analyzer'
    : 'dashboard';
}

export function App() {
  const [activeRoute, setActiveRoute] = useState<AppRoute>(readInitialRoute);
  const quickProjectListId = useId();
  const [navOpened, { toggle: toggleNav, close: closeNav }] = useDisclosure();
  const isMobile = useMediaQuery('(max-width: 48em)') ?? false;
  const [sidebarWidth, setSidebarWidth] = useState<number>(readInitialSidebarWidth);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    readInitialSidebarCollapsed,
  );
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [dragSidebarWidth, setDragSidebarWidth] = useState<number | null>(null);
  const cleanupSidebarResizeRef = useRef<(() => void) | null>(null);
  const resizeRafRef = useRef<number | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [activeFilter, setActiveFilter] = useState<ActiveFolderFilter>({
    kind: 'all',
  });
  const [selectedPlatform, setSelectedPlatform] = useState<Platform | 'all'>('all');
  const [sortBy, setSortBy] = useState<AccountSortBy>('views');

  const [summary, setSummary] = useState<DashboardSummary>(EMPTY_SUMMARY);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [scanningIds, setScanningIds] = useState<ReadonlySet<number>>(new Set());
  const [drawerRefreshTrigger, setDrawerRefreshTrigger] = useState(0);
  const [cardNotices, setCardNotices] = useState<
    Readonly<Record<number, CardFallbackNotice>>
  >({});

  const [ytDlpInstalled, setYtDlpInstalled] = useState<boolean | null>(null);
  const [isInstallingYtDlp, setIsInstallingYtDlp] = useState(false);

  const [quickUrl, setQuickUrl] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickProjectName, setQuickProjectName] = useState('');
  const [quickFolderValue, setQuickFolderValue] = useState<string>('');
  const [isQuickAdding, setIsQuickAdding] = useState(false);
  const [isAddBarOpen, setIsAddBarOpen] = useState(false);
  const quickUrlInputRef = useRef<HTMLInputElement | null>(null);

  const [isAccountFormOpen, setIsAccountFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [fallbackAccount, setFallbackAccount] = useState<Account | null>(null);
  const [detailsAccount, setDetailsAccount] = useState<Account | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);

  const [isFolderModalOpen, setIsFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null);

  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [isBookmarkletModalOpen, setIsBookmarkletModalOpen] = useState(false);
  const [isMetaSettingsOpen, setIsMetaSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] =
    useState<SettingsModalTab>('backup');

  const [dashboardDatePreset, setDashboardDatePreset] =
    useState<VideoDatePreset>('all');
  const [dashboardFromDate, setDashboardFromDate] = useState('');
  const [dashboardToDate, setDashboardToDate] = useState('');
  const [batchScanProgress, setBatchScanProgress] =
    useState<BatchScanProgress | null>(null);
  const batchCancelRef = useRef(false);
  const dashboardRequestSeqRef = useRef(0);

  const [pendingReelsImport, setPendingReelsImport] =
    useState<BookmarkletImportPayload | null>(null);
  const [needsImportTargetChoice, setNeedsImportTargetChoice] = useState(false);
  const [importTargetAccountId, setImportTargetAccountId] = useState<string>('');
  const [importNewAccountName, setImportNewAccountName] = useState<string>('');
  const [isSavingImport, setIsSavingImport] = useState(false);
  const autoImportHandledRef = useRef(false);

  const dashboardDateFilter = useMemo<VideoDateFilter>(
    () => ({
      preset: dashboardDatePreset,
      ...(dashboardFromDate ? { fromDate: dashboardFromDate } : {}),
      ...(dashboardToDate ? { toDate: dashboardToDate } : {}),
    }),
    [dashboardDatePreset, dashboardFromDate, dashboardToDate],
  );

  const resolvedPeriod = useMemo(
    () => resolveDateFilterRange(dashboardDateFilter),
    [dashboardDateFilter],
  );

  const loadDashboard = useCallback(async () => {
    const reqSeq = ++dashboardRequestSeqRef.current;
    try {
      const data = await fetchDashboard({
        ...(resolvedPeriod.from ? { from: resolvedPeriod.from } : {}),
        ...(resolvedPeriod.to ? { to: resolvedPeriod.to } : {}),
      });
      if (reqSeq === dashboardRequestSeqRef.current) {
        setSummary(data);
      }
    } catch (error) {
      if (reqSeq === dashboardRequestSeqRef.current) {
        setStatusMessage(
          error instanceof Error
            ? error.message
            : 'Не вдалося завантажити список ваших сторінок.',
        );
      }
    } finally {
      if (reqSeq === dashboardRequestSeqRef.current) {
        setIsInitialLoading(false);
      }
    }
  }, [resolvedPeriod.from, resolvedPeriod.to]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    fetchYtDlpStatus()
      .then((res) => setYtDlpInstalled(res.installed))
      .catch(() => setYtDlpInstalled(null));
  }, []);

  useEffect(() => {
    if (isAddBarOpen) {
      quickUrlInputRef.current?.focus();
    }
  }, [isAddBarOpen]);

  // Listen for `#sva-import=<base64url>` from the 1-click Reels bookmarklet
  useEffect(() => {
    const consumeHashImport = (): void => {
      const hash = window.location.hash;
      if (!hash.includes('sva-import=')) {
        return;
      }
      const decoded = decodeBookmarkletImportPayload(hash);
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
      if (decoded !== null) {
        autoImportHandledRef.current = false;
        setNeedsImportTargetChoice(false);
        setPendingReelsImport(decoded);
      } else {
        setStatusMessage(
          'Не вдалося розпізнати дані з закладки Reels. Прокрутіть сторінку Reels і спробуйте ще раз.',
        );
      }
    };

    consumeHashImport();
    window.addEventListener('hashchange', consumeHashImport);
    return () => window.removeEventListener('hashchange', consumeHashImport);
  }, []);

  // Auto-save Reels import when profile handle matches an existing account, or prompt 1-click destination choice
  useEffect(() => {
    if (
      isInitialLoading ||
      pendingReelsImport === null ||
      autoImportHandledRef.current
    ) {
      return;
    }
    autoImportHandledRef.current = true;

    const allAccounts = summary.accounts.map((a) => a.account);
    const { exactMatch, platformCandidates } = matchAccountForBookmarkletImport(
      pendingReelsImport,
      allAccounts,
    );

    if (exactMatch !== null) {
      setIsSavingImport(true);
      scanAccountImported(exactMatch.id, pendingReelsImport.videos)
        .then(async (res) => {
          setCardNotices((prev) => {
            const copy = { ...prev };
            delete copy[exactMatch.id];
            return copy;
          });
          setStatusMessage(
            `Отримано з браузера для «${exactMatch.name}»: ${formatNumber(res.snapshot.totalViews)} переглядів (${formatNumber(res.snapshot.videoCount)} Reels).`,
          );
          setPendingReelsImport(null);
          await loadDashboard();
          setDrawerRefreshTrigger((n) => n + 1);
        })
        .catch((error: unknown) => {
          setStatusMessage(
            error instanceof Error
              ? error.message
              : 'Не вдалося зберегти перегляди Reels.',
          );
          setPendingReelsImport(null);
        })
        .finally(() => setIsSavingImport(false));
    } else {
      const firstCandidate = platformCandidates[0];
      setImportTargetAccountId(firstCandidate ? String(firstCandidate.id) : 'new');
      setImportNewAccountName(
        deriveAccountNameFromUrl(pendingReelsImport.profileUrl),
      );
      setNeedsImportTargetChoice(true);
    }
  }, [isInitialLoading, pendingReelsImport, summary.accounts, loadDashboard]);

  const handleConfirmManualReelsImport = async (): Promise<void> => {
    if (!pendingReelsImport) {
      return;
    }
    setIsSavingImport(true);
    try {
      let targetAccount: Account | null = null;
      if (importTargetAccountId !== 'new') {
        const idNum = Number(importTargetAccountId);
        targetAccount =
          summary.accounts.find((a) => a.account.id === idNum)?.account ?? null;
      }

      if (targetAccount === null) {
        const nameToUse =
          importNewAccountName.trim() ||
          deriveAccountNameFromUrl(pendingReelsImport.profileUrl);
        targetAccount = await createAccount({
          name: nameToUse,
          url: pendingReelsImport.profileUrl,
          platform: pendingReelsImport.platform,
          folderId: activeFilter.kind === 'folder' ? activeFilter.folderId : null,
        });
      }

      const res = await scanAccountImported(
        targetAccount.id,
        pendingReelsImport.videos,
      );
      setCardNotices((prev) => {
        const copy = { ...prev };
        if (targetAccount) {
          delete copy[targetAccount.id];
        }
        return copy;
      });
      setStatusMessage(
        `Збережено для «${targetAccount.name}»: ${formatNumber(res.snapshot.totalViews)} переглядів (${formatNumber(res.snapshot.videoCount)} Reels).`,
      );
      setNeedsImportTargetChoice(false);
      setPendingReelsImport(null);
      await loadDashboard();
      setDrawerRefreshTrigger((n) => n + 1);
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося зберегти імпортовані Reels.',
      );
    } finally {
      setIsSavingImport(false);
    }
  };

  useEffect(() => {
    setSelectedPlatform('all');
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

  const existingProjects = useMemo(
    () => collectDistinctProjectNames(summary.accounts),
    [summary.accounts],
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

  useEffect(() => {
    if (activeFilter.kind === 'folder' && !isInitialLoading && activeFolderObj === null) {
      setActiveFilter({ kind: 'all' });
    }
  }, [activeFilter, activeFolderObj, isInitialLoading]);

  useEffect(() => {
    if (
      activeFilter.kind === 'unassigned' &&
      !isInitialLoading &&
      (foldersList.length === 0 || unassignedCount === 0)
    ) {
      setActiveFilter({ kind: 'all' });
    }
  }, [activeFilter.kind, foldersList.length, isInitialLoading, unassignedCount]);

  const folderScopedAccounts = useMemo(() => {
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

  const availablePlatforms = useMemo<readonly PlatformCountChip[]>(() => {
    const counts: Record<Platform, number> = {
      youtube: 0,
      tiktok: 0,
      instagram: 0,
      facebook: 0,
    };
    for (const item of folderScopedAccounts) {
      counts[item.account.platform] += 1;
    }
    return PLATFORM_ORDER.filter((p) => counts[p] > 0).map((platform) => ({
      platform,
      count: counts[platform],
    }));
  }, [folderScopedAccounts]);

  useEffect(() => {
    if (
      selectedPlatform !== 'all' &&
      !availablePlatforms.some((item) => item.platform === selectedPlatform)
    ) {
      setSelectedPlatform('all');
    }
  }, [selectedPlatform, availablePlatforms]);

  const visibleAccounts = useMemo(() => {
    if (selectedPlatform === 'all') {
      return folderScopedAccounts;
    }
    return folderScopedAccounts.filter(
      (item) => item.account.platform === selectedPlatform,
    );
  }, [folderScopedAccounts, selectedPlatform]);

  const displayItems = useMemo(
    () => groupAndSortAccounts(visibleAccounts, sortBy),
    [visibleAccounts, sortBy],
  );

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

    return {
      totalViews,
      videoCount,
      averageViews,
      accountCount: visibleAccounts.length,
    };
  }, [visibleAccounts]);

  const handleAutoScan = useCallback(
    async (
      account: Account,
      options?: { silentStatus?: boolean },
    ): Promise<boolean> => {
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
        if (!options?.silentStatus) {
          setStatusMessage(
            `«${account.name}»: ${formatNumber(result.snapshot.totalViews)} переглядів (${formatNumber(result.snapshot.videoCount)} відео).`,
          );
        }
        await loadDashboard();
        setDrawerRefreshTrigger((n) => n + 1);
        return true;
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
        return false;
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

  const runBatchScan = useCallback(
    async (accounts: readonly Account[]) => {
      if (accounts.length === 0) {
        return;
      }
      if (accounts.length === 1) {
        const single = accounts[0];
        if (single) {
          await handleAutoScan(single);
        }
        return;
      }

      batchCancelRef.current = false;
      let succeeded = 0;
      let failed = 0;

      setBatchScanProgress({
        completed: 0,
        total: accounts.length,
        currentName: accounts[0]?.name ?? '',
        succeeded: 0,
        failed: 0,
      });

      for (let i = 0; i < accounts.length; i += 1) {
        if (batchCancelRef.current) {
          break;
        }
        const acc = accounts[i];
        if (!acc) {
          continue;
        }

        setBatchScanProgress({
          completed: i,
          total: accounts.length,
          currentName: acc.name,
          succeeded,
          failed,
        });

        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, 700));
          if (batchCancelRef.current) {
            break;
          }
        }

        const ok = await handleAutoScan(acc, { silentStatus: true });
        if (ok) {
          succeeded += 1;
        } else {
          failed += 1;
        }

        setBatchScanProgress({
          completed: i + 1,
          total: accounts.length,
          currentName: acc.name,
          succeeded,
          failed,
        });
      }

      const cancelled = batchCancelRef.current;
      batchCancelRef.current = false;
      setBatchScanProgress(null);

      if (cancelled) {
        setStatusMessage(
          `Оновлення зупинено: успішно ${String(succeeded)} із ${String(accounts.length)}${
            failed > 0 ? `, помилок: ${String(failed)}` : ''
          }.`,
        );
      } else {
        setStatusMessage(
          `Оновлено ${String(succeeded)} із ${String(accounts.length)} стор.${
            failed > 0 ? ` (${String(failed)} потребують ручної вставки або уваги)` : ''
          }.`,
        );
      }
    },
    [handleAutoScan],
  );

  const handleRecalculateScope = useCallback(async () => {
    await runBatchScan(visibleAccounts.map((item) => item.account));
  }, [visibleAccounts, runBatchScan]);

  const handleScanProject = useCallback(
    async (projectAccounts: readonly Account[]) => {
      await runBatchScan(projectAccounts);
    },
    [runBatchScan],
  );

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
        setQuickProjectName('');
        setIsAddBarOpen(false);
        await handleAutoScan(existing.account);
        return;
      }

      setIsQuickAdding(true);
      try {
        const resolvedName =
          quickName.trim() || deriveAccountNameFromUrl(trimmedUrl);
        const folderId = quickFolderValue ? Number(quickFolderValue) : null;
        const projectName = quickProjectName.trim() || null;
        const created = await createAccount({
          name: resolvedName,
          url: trimmedUrl,
          folderId,
          projectName,
        });
        setQuickUrl('');
        setQuickName('');
        setQuickProjectName('');
        setIsAddBarOpen(false);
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
      quickProjectName,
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
      projectName: string | null;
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

  const handleAssignProject = useCallback(
    async (account: Account, projectName: string | null) => {
      try {
        await updateAccount(account.id, { projectName });
        setStatusMessage(
          projectName
            ? `«${account.name}» додано до проєкту «${projectName}».`
            : `«${account.name}» відокремлено з проєкту.`,
        );
        await loadDashboard();
      } catch (error) {
        setStatusMessage(
          error instanceof Error ? error.message : 'Не вдалося оновити проєкт.',
        );
      }
    },
    [loadDashboard],
  );

  const handleApplyMerge = useCallback(
    async ({
      projectName,
      selectedAccountIds,
      previousProjectKey,
    }: {
      projectName: string;
      selectedAccountIds: ReadonlySet<number>;
      previousProjectKey: string | null;
    }) => {
      const updates: Promise<Account>[] = [];
      for (const { account } of summary.accounts) {
        const shouldBelong = selectedAccountIds.has(account.id);
        const currentKey = normalizeProjectKey(account.projectName);
        if (shouldBelong && account.projectName !== projectName) {
          updates.push(updateAccount(account.id, { projectName }));
        } else if (
          !shouldBelong &&
          previousProjectKey !== null &&
          currentKey === previousProjectKey
        ) {
          updates.push(updateAccount(account.id, { projectName: null }));
        }
      }
      await Promise.all(updates);
      setStatusMessage(
        `Об’єднано ${String(selectedAccountIds.size)} стор. у спільний проєкт «${projectName}».`,
      );
      await loadDashboard();
    },
    [summary.accounts, loadDashboard],
  );

  const handleConfirmDeleteAccount = useCallback(async () => {
    if (!deletingAccount) {
      return;
    }
    const target = deletingAccount;
    try {
      await deleteAccount(target.id);
      setStatusMessage(`Сторінку «${target.name}» видалено зі списку.`);
      if (detailsAccount?.id === target.id) {
        setDetailsAccount(null);
      }
      setDeletingAccount(null);
      await loadDashboard();
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : 'Не вдалося видалити сторінку.',
      );
    }
  }, [deletingAccount, detailsAccount, loadDashboard]);

  const handleSaveFolder = useCallback(
    async (data: { name: string; color: FolderColor }) => {
      if (editingFolder) {
        await updateFolder(editingFolder.id, data);
        setStatusMessage(`Папку «${data.name}» оновлено.`);
      } else {
        const created = await createFolder(data);
        setActiveFilter({ kind: 'folder', folderId: created.id });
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
        `Папку «${target.name}» видалено (сторінки збережено в «Без папки»).`,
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
      setDrawerRefreshTrigger((n) => n + 1);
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

  const importCandidateOptions = useMemo(() => {
    if (!pendingReelsImport) {
      return [];
    }
    const samePlatform = summary.accounts
      .filter((a) => a.account.platform === pendingReelsImport.platform)
      .map((a) => ({
        value: String(a.account.id),
        label: `${a.account.name} (${PLATFORM_LABELS[a.account.platform]})`,
      }));
    return [
      ...samePlatform,
      {
        value: 'new',
        label: `+ Створити нову сторінку (${PLATFORM_LABELS[pendingReelsImport.platform]})`,
      },
    ];
  }, [pendingReelsImport, summary.accounts]);

  const pendingImportTotalViews = useMemo(() => {
    if (!pendingReelsImport) {
      return 0;
    }
    return pendingReelsImport.videos.reduce((s, v) => s + v.views, 0);
  }, [pendingReelsImport]);

  const sectionTitle =
    activeFilter.kind === 'all'
      ? 'Усі сторінки'
      : activeFilter.kind === 'unassigned'
        ? 'Без папки'
        : activeFolderObj?.name ?? 'Папка';

  const hasTypedUrl = quickUrl.trim().length > 0;
  const showAddBar =
    isAddBarOpen || (!isInitialLoading && summary.totalAccounts === 0);
  const showSidebar = activeRoute === 'dashboard' || summary.folders.length > 0;
  const isDraggingWidth = !isMobile && dragSidebarWidth !== null;
  const effectiveSidebarWidth = isDraggingWidth
    ? dragSidebarWidth
    : !isMobile && sidebarCollapsed
      ? SIDEBAR_COLLAPSED_WIDTH
      : sidebarWidth;
  const effectiveSidebarCollapsed = isDraggingWidth
    ? dragSidebarWidth < 140
    : !isMobile && sidebarCollapsed;

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_WIDTH_KEY, String(sidebarWidth));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [sidebarWidth]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SIDEBAR_STORAGE_COLLAPSED_KEY,
        String(sidebarCollapsed),
      );
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const handlePopState = (): void => {
      setActiveRoute(readInitialRoute());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateToRoute = useCallback((route: AppRoute) => {
    const targetPath = route === 'analyzer' ? '/analyzer' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
    setActiveRoute(route);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!showSidebar) {
        return;
      }
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.code !== 'KeyB'
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      setSidebarCollapsed((prev) => !prev);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSidebar]);

  useEffect(() => {
    return () => {
      cleanupSidebarResizeRef.current?.();
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current);
      }
    };
  }, []);

  const handleStartSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (isMobile || event.button !== 0) {
        return;
      }
      event.preventDefault();
      cleanupSidebarResizeRef.current?.();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setIsResizingSidebar(true);

      const startedCollapsed = effectiveSidebarCollapsed;
      const startX = event.clientX;
      const startWidth = effectiveSidebarWidth;
      let didDrag = false;
      let latestWidth = startWidth;

      const previousCursor = document.body.style.cursor;
      const previousUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const handlePointerMove = (moveEvent: PointerEvent): void => {
        if (Math.abs(moveEvent.clientX - startX) >= 5) {
          didDrag = true;
        }
        const nextWidth = Math.min(
          SIDEBAR_MAX_WIDTH,
          Math.max(
            SIDEBAR_COLLAPSED_WIDTH,
            Math.round(startWidth + (moveEvent.clientX - startX)),
          ),
        );
        latestWidth = nextWidth;
        if (resizeRafRef.current !== null) {
          window.cancelAnimationFrame(resizeRafRef.current);
        }
        resizeRafRef.current = window.requestAnimationFrame(() => {
          resizeRafRef.current = null;
          setDragSidebarWidth(nextWidth);
        });
      };

      const stopResize = (endEvent?: PointerEvent): void => {
        if (resizeRafRef.current !== null) {
          window.cancelAnimationFrame(resizeRafRef.current);
          resizeRafRef.current = null;
        }
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', stopResize);
        window.removeEventListener('pointercancel', stopResize);
        document.body.style.cursor = previousCursor;
        document.body.style.userSelect = previousUserSelect;
        cleanupSidebarResizeRef.current = null;
        setDragSidebarWidth(null);
        setIsResizingSidebar(false);

        if (!didDrag) {
          if (endEvent?.type === 'pointerup') {
            setSidebarCollapsed((prev) => !prev);
          }
          return;
        }

        if (startedCollapsed) {
          if (latestWidth >= SIDEBAR_EXPAND_THRESHOLD) {
            setSidebarCollapsed(false);
            setSidebarWidth(clampSidebarWidth(latestWidth));
          } else {
            setSidebarCollapsed(true);
          }
        } else if (latestWidth <= SIDEBAR_COLLAPSE_THRESHOLD) {
          setSidebarCollapsed(true);
        } else {
          setSidebarCollapsed(false);
          setSidebarWidth(clampSidebarWidth(latestWidth));
        }
      };

      cleanupSidebarResizeRef.current = () => stopResize();
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', stopResize);
      window.addEventListener('pointercancel', stopResize);
    },
    [isMobile, effectiveSidebarCollapsed, effectiveSidebarWidth],
  );

  const handleResetSidebarWidth = useCallback(() => {
    setSidebarCollapsed(false);
    setSidebarWidth(SIDEBAR_DEFAULT_WIDTH);
  }, []);

  const handleStepSidebarResize = useCallback(
    (delta: number) => {
      if (delta <= -900) {
        setSidebarCollapsed(true);
        return;
      }
      if (sidebarCollapsed && delta > 0) {
        setSidebarCollapsed(false);
        setSidebarWidth(SIDEBAR_MIN_WIDTH);
        return;
      }
      const next = sidebarWidth + delta;
      if (next < SIDEBAR_COLLAPSE_THRESHOLD) {
        setSidebarCollapsed(true);
        return;
      }
      setSidebarCollapsed(false);
      setSidebarWidth(clampSidebarWidth(next));
    },
    [sidebarCollapsed, sidebarWidth],
  );

  return (
    <AppShell
      header={{ height: 54 }}
      transitionDuration={isResizingSidebar ? 0 : 220}
      transitionTimingFunction="cubic-bezier(0.2, 0, 0, 1)"
      navbar={{
        width: isMobile ? SIDEBAR_DEFAULT_WIDTH : effectiveSidebarWidth,
        breakpoint: 'sm',
        collapsed: {
          mobile: !navOpened || !showSidebar,
          desktop: !showSidebar,
        },
      }}
      padding="lg"
      classNames={{
        header: 'obsidian-app-header',
        navbar: 'obsidian-app-navbar',
      }}
    >
      <AppShell.Header>
        <DashboardHeader
          activeRoute={activeRoute}
          onNavigateRoute={navigateToRoute}
          showNavBurger={showSidebar}
          navOpened={navOpened}
          onToggleNav={toggleNav}
          sectionTitle={sectionTitle}
          sectionColor={activeFolderObj?.color}
          sectionCount={visibleAccounts.length}
          isAddBarOpen={showAddBar}
          onToggleAddBar={() => setIsAddBarOpen((prev) => !prev)}
          onRefreshScope={() => void handleRecalculateScope()}
          isBusy={scanningIds.size > 0 || isInstallingYtDlp}
          hasAccountsInScope={visibleAccounts.length > 0}
        />
      </AppShell.Header>

      <AppShell.Navbar>
        <FolderSidebar
          activeRoute={activeRoute}
          activeFilter={activeFilter}
          onSelectFilter={(filter) => {
            setActiveFilter(filter);
            closeNav();
          }}
          folders={summary.folders}
          totalAccountsCount={summary.totalAccounts}
          globalTotalViews={summary.globalTotalViews}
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
          onOpenBookmarkletModal={() => setIsBookmarkletModalOpen(true)}
          onOpenMetaSettings={() => {
            setSettingsInitialTab(activeRoute === 'analyzer' ? 'ai' : 'backup');
            setIsMetaSettingsOpen(true);
          }}
          collapsed={effectiveSidebarCollapsed}
          width={effectiveSidebarWidth}
          isResizing={isResizingSidebar}
          onStartResize={handleStartSidebarResize}
          onResetWidth={handleResetSidebarWidth}
          onStepResize={handleStepSidebarResize}
          onToggleCollapsed={() => setSidebarCollapsed((prev) => !prev)}
        />
      </AppShell.Navbar>

      <AppShell.Main>
        {activeRoute === 'analyzer' ? (
          <Suspense
            fallback={
              <Group justify="center" py="xl" gap="xs">
                <Loader size="xs" />
                <Text size="sm" c="dimmed">
                  Відкриваємо аналізатор…
                </Text>
              </Group>
            }
          >
            <ContentAnalyzerView
              activeFilter={activeFilter}
              activeFolderColor={activeFolderObj?.color}
              hasFolders={foldersList.length > 0}
              onResetFolderFilter={() => setActiveFilter({ kind: 'all' })}
              sectionTitle={sectionTitle}
              folderScopedAccounts={folderScopedAccounts}
              datePreset={dashboardDatePreset}
              fromDate={dashboardFromDate}
              toDate={dashboardToDate}
              onChangeDatePreset={setDashboardDatePreset}
              onChangeFromDate={setDashboardFromDate}
              onChangeToDate={setDashboardToDate}
              onOpenSettings={() => {
                setSettingsInitialTab('ai');
                setIsMetaSettingsOpen(true);
              }}
              refreshTrigger={drawerRefreshTrigger}
            />
          </Suspense>
        ) : (
        <Stack gap={14} maw={1080} mx="auto">
          {/* Collapsible Obsidian Arc Capsule URL Bar (Progressive Disclosure) */}
          <Collapse expanded={showAddBar}>
            <div className="obsidian-capsule">
              <form
                onSubmit={(e) => void handleQuickSubmit(e)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && isAddBarOpen) {
                    e.preventDefault();
                    setIsAddBarOpen(false);
                  }
                }}
              >
                <Group gap="xs" wrap="nowrap">
                  <Link2
                    size={16}
                    style={{ color: 'var(--obsidian-muted)', flexShrink: 0 }}
                    aria-hidden="true"
                  />
                  <input
                    ref={quickUrlInputRef}
                    className="obsidian-url-input"
                  name="quickUrl"
                  type="url"
                  required
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-label="Посилання на сторінку в соцмережі"
                  placeholder="Вставте посилання на YouTube, TikTok, Instagram або Facebook..."
                  value={quickUrl}
                  onChange={(e) => setQuickUrl(e.currentTarget.value)}
                />

                <button
                  type="submit"
                  className="obsidian-btn-primary"
                  disabled={isQuickAdding || isInstallingYtDlp}
                >
                  {isQuickAdding && <Loader size={13} color="currentColor" />}
                  <span>{isQuickAdding ? 'Рахуємо...' : 'Порахувати'}</span>
                </button>
              </Group>

              <Collapse expanded={hasTypedUrl}>
                <Group
                  gap="sm"
                  mt="xs"
                  pt="xs"
                  pb={4}
                  px={4}
                  wrap="wrap"
                  style={{ borderTop: '1px solid var(--obsidian-border)' }}
                >
                  <TextInput
                    flex={1}
                    miw={170}
                    size="xs"
                    name="quickName"
                    label="Назва для себе (необов’язково)"
                    placeholder="Якщо порожньо — візьмемо з посилання"
                    value={quickName}
                    onChange={(e) => setQuickName(e.currentTarget.value)}
                  />

                  <TextInput
                    flex={1}
                    miw={170}
                    size="xs"
                    name="quickProject"
                    list={quickProjectListId}
                    label="Спільний проєкт (необов’язково)"
                    placeholder="Одна назва для YT / TT / IG / FB"
                    value={quickProjectName}
                    onChange={(e) => setQuickProjectName(e.currentTarget.value)}
                  />
                  {existingProjects.length > 0 && (
                    <datalist id={quickProjectListId}>
                      {existingProjects.map((proj) => (
                        <option key={proj} value={proj} />
                      ))}
                    </datalist>
                  )}

                  {foldersList.length > 0 && (
                    <Select
                      w={190}
                      size="xs"
                      name="quickFolder"
                      label="Папка / ГЕО"
                      data={quickFolderSelectData}
                      value={quickFolderValue}
                      onChange={(val) => setQuickFolderValue(val ?? '')}
                    />
                  )}
                </Group>
              </Collapse>
            </form>
            </div>
          </Collapse>

          {ytDlpInstalled === false && (
            <Alert
              color="orange"
              variant="light"
              radius="lg"
              title="Увімкніть автоматичний підрахунок за посиланням"
              icon={<Download size={17} />}
            >
              <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                <Text size="sm">
                  Натисніть кнопку праворуч, щоб за кілька секунд завантажити безкоштовний
                  модуль автоматичного збору переглядів.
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

          {summary.totalAccounts > 0 && (
            <div className="obsidian-period-bar" aria-label="Період підрахунку переглядів">
              <Group gap="xs" wrap="wrap" align="center">
                <Calendar
                  size={15}
                  style={{ color: 'var(--obsidian-muted)', flexShrink: 0 }}
                  aria-hidden="true"
                />
                <SegmentedControl
                  size="xs"
                  radius="md"
                  value={dashboardDatePreset}
                  onChange={(val) => setDashboardDatePreset(val as VideoDatePreset)}
                  data={[...DASHBOARD_DATE_PRESETS]}
                />

                {dashboardDatePreset === 'custom' && (
                  <Group gap={8} wrap="wrap" align="center">
                    <label className="obsidian-date-field">
                      <span>від</span>
                      <input
                        type="date"
                        className="obsidian-date-input"
                        value={dashboardFromDate}
                        onChange={(e) => setDashboardFromDate(e.currentTarget.value)}
                      />
                    </label>
                    <label className="obsidian-date-field">
                      <span>до</span>
                      <input
                        type="date"
                        className="obsidian-date-input"
                        value={dashboardToDate}
                        onChange={(e) => setDashboardToDate(e.currentTarget.value)}
                      />
                    </label>
                  </Group>
                )}
              </Group>

              {summary.periodFilter && summary.periodFilter.undatedVideoCount > 0 && (
                <Tooltip
                  label="Щоб врахувати ролики без дати у періоді, натисніть «Оновити все» або перерахуйте сторінку"
                  multiline
                  maw={280}
                >
                  <Text size="xs" c="dimmed">
                    Без дати: {formatNumber(summary.periodFilter.undatedVideoCount)} відео
                  </Text>
                </Tooltip>
              )}
            </div>
          )}

          {batchScanProgress && (
            <div
              className="obsidian-progress-bar-card"
              role="status"
              aria-live="polite"
            >
              <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                  <Loader size={14} color="yellow" />
                  <Text size="xs" fw={600} truncate>
                    Оновлюємо «{batchScanProgress.currentName}»
                  </Text>
                  <Text size="xs" c="dimmed" className="tabular-nums">
                    {batchScanProgress.completed} з {batchScanProgress.total}
                  </Text>
                </Group>

                <Button
                  type="button"
                  size="compact-xs"
                  variant="default"
                  onClick={() => {
                    batchCancelRef.current = true;
                  }}
                >
                  Зупинити
                </Button>
              </Group>

              <div className="obsidian-progress-track" aria-hidden="true">
                <div
                  className="obsidian-progress-fill"
                  style={{
                    width: `${String(
                      Math.max(
                        6,
                        Math.round(
                          (batchScanProgress.completed /
                            Math.max(1, batchScanProgress.total)) *
                            100,
                        ),
                      ),
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {folderScopedAccounts.length > 0 && (
            <GlobalStatsBar
              sectionTitle={sectionTitle}
              periodLabelUk={resolvedPeriod.periodLabelUk}
              accounts={visibleAccounts}
              platformAccounts={folderScopedAccounts}
              selectedPlatform={selectedPlatform}
              onSelectPlatform={setSelectedPlatform}
              folders={foldersList}
              totalViews={scopedMetrics.totalViews}
              videoCount={scopedMetrics.videoCount}
              averageViews={scopedMetrics.averageViews}
              accountCount={scopedMetrics.accountCount}
              viewMode={viewMode}
              onChangeViewMode={setViewMode}
              canMergeProjects={summary.totalAccounts >= 2}
              onOpenMergeModal={() => setIsMergeModalOpen(true)}
            />
          )}

          {statusMessage && (
            <Alert
              color="gray"
              variant="light"
              radius="lg"
              p="xs"
              withCloseButton
              closeButtonLabel="Закрити повідомлення"
              onClose={() => setStatusMessage(null)}
              icon={<CheckCircle2 size={15} />}
            >
              <Text size="xs">{statusMessage}</Text>
            </Alert>
          )}

          {folderScopedAccounts.length > 0 && (
            <ScopeFilterBar
              availablePlatforms={availablePlatforms}
              selectedPlatform={selectedPlatform}
              onSelectPlatform={setSelectedPlatform}
              totalCountInFolder={folderScopedAccounts.length}
              visibleItemCount={displayItems.length}
              sortBy={sortBy}
              onChangeSortBy={setSortBy}
            />
          )}

          {isInitialLoading ? (
            <Group justify="center" py="xl" gap="xs">
              <Loader size="xs" />
              <Text size="sm" c="dimmed">
                Завантажуємо...
              </Text>
            </Group>
          ) : visibleAccounts.length === 0 ? (
            <div
              className="obsidian-bento-card"
              style={{ padding: '40px 24px', textAlign: 'center' }}
            >
              <Stack align="center" gap={8} maw={460} mx="auto">
                <Text fw={600} size="md">
                  {activeFilter.kind === 'folder'
                    ? `Папка «${activeFolderObj?.name ?? ''}» порожня`
                    : 'Ще немає доданих сторінок'}
                </Text>
                <Text size="sm" c="dimmed">
                  {activeFilter.kind === 'folder'
                    ? 'Додайте нову сторінку прямо в цю папку або перенесіть існуючу через меню ⋯ → «Редагувати» на вкладці «Усі сторінки».'
                    : 'Вставте посилання на канал або профіль у капсулу вище та натисніть «Порахувати» — усі короткі відео та сума їхніх переглядів з’являться тут.'}
                </Text>
                {activeFilter.kind === 'folder' && (
                  <Button
                    size="xs"
                    mt={4}
                    leftSection={<Plus size={14} />}
                    onClick={() => setIsAddBarOpen(true)}
                  >
                    Додати сторінку в цю папку
                  </Button>
                )}
              </Stack>
            </div>
          ) : (
            <>
              {viewMode === 'table' ? (
                <AccountsTableView
                  items={displayItems}
                  folders={foldersList}
                  existingProjects={existingProjects}
                  showFolderColumn={activeFilter.kind === 'all' && foldersList.length > 0}
                  scanningIds={scanningIds}
                  isInstallingYtDlp={isInstallingYtDlp}
                  notices={cardNotices}
                  onScanProject={(accs) => void handleScanProject(accs)}
                  onAutoScan={(acc) => void handleAutoScan(acc)}
                  onInstallYtDlpAndScan={(acc) => void handleInstallYtDlp(acc)}
                  onOpenDetails={(acc) => setDetailsAccount(acc)}
                  onMoveToFolder={(acc, fid) => void handleMoveToFolder(acc, fid)}
                  onAssignProject={(acc, proj) => void handleAssignProject(acc, proj)}
                  onOpenFallback={(acc) => setFallbackAccount(acc)}
                  onOpenBookmarkletModal={() => setIsBookmarkletModalOpen(true)}
                  onEdit={(acc) => {
                    setEditingAccount(acc);
                    setIsAccountFormOpen(true);
                  }}
                  onDelete={(acc) => setDeletingAccount(acc)}
                />
              ) : (
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={14}>
                  {displayItems.map((item) =>
                    item.kind === 'project' ? (
                      <ProjectGroupCard
                        key={`proj-card-${item.projectKey}`}
                        group={item}
                        folders={foldersList}
                        existingProjects={existingProjects}
                        showFolderBadge={activeFilter.kind === 'all'}
                        scanningIds={scanningIds}
                        isInstallingYtDlp={isInstallingYtDlp}
                        notices={cardNotices}
                        onScanProject={(accs) => void handleScanProject(accs)}
                        onAutoScan={(acc) => void handleAutoScan(acc)}
                        onInstallYtDlpAndScan={(acc) => void handleInstallYtDlp(acc)}
                        onOpenDetails={(acc) => setDetailsAccount(acc)}
                        onMoveToFolder={(acc, fid) => void handleMoveToFolder(acc, fid)}
                        onAssignProject={(acc, proj) =>
                          void handleAssignProject(acc, proj)
                        }
                        onOpenFallback={(acc) => setFallbackAccount(acc)}
                        onOpenBookmarkletModal={() => setIsBookmarkletModalOpen(true)}
                        onEdit={(acc) => {
                          setEditingAccount(acc);
                          setIsAccountFormOpen(true);
                        }}
                        onDelete={(acc) => setDeletingAccount(acc)}
                      />
                    ) : (
                      <AccountCard
                        key={item.overview.account.id}
                        overview={item.overview}
                        folders={foldersList}
                        existingProjects={existingProjects}
                        showFolderBadge={activeFilter.kind === 'all'}
                        isScanning={scanningIds.has(item.overview.account.id)}
                        isInstallingYtDlp={isInstallingYtDlp}
                        notice={cardNotices[item.overview.account.id]}
                        onAutoScan={(acc) => void handleAutoScan(acc)}
                        onInstallYtDlpAndScan={(acc) => void handleInstallYtDlp(acc)}
                        onMoveToFolder={(acc, fid) => void handleMoveToFolder(acc, fid)}
                        onAssignProject={(acc, proj) =>
                          void handleAssignProject(acc, proj)
                        }
                        onOpenFallback={(acc) => setFallbackAccount(acc)}
                        onOpenBookmarkletModal={() => setIsBookmarkletModalOpen(true)}
                        onOpenDetails={(acc) => setDetailsAccount(acc)}
                        onEdit={(acc) => {
                          setEditingAccount(acc);
                          setIsAccountFormOpen(true);
                        }}
                        onDelete={(acc) => setDeletingAccount(acc)}
                      />
                    ),
                  )}
                </SimpleGrid>
              )}
            </>
          )}
        </Stack>
        )}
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
        existingProjects={existingProjects}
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
        onOpenBookmarkletModal={() => setIsBookmarkletModalOpen(true)}
        onSubmit={handleFallbackSubmit}
      />

      <Suspense fallback={null}>
        {detailsAccount !== null && (
          <HistoryDialog
            isOpen
            account={detailsAccount}
            isScanning={scanningIds.has(detailsAccount.id)}
            refreshTrigger={drawerRefreshTrigger}
            initialDateFilter={dashboardDateFilter}
            onAutoScan={(acc) => void handleAutoScan(acc)}
            onSnapshotDeleted={() => void loadDashboard()}
            onClose={() => setDetailsAccount(null)}
          />
        )}

        {isMergeModalOpen && (
          <MergeProjectModal
            opened
            accounts={summary.accounts}
            folders={foldersList}
            existingProjects={existingProjects}
            onClose={() => setIsMergeModalOpen(false)}
            onApplyMerge={handleApplyMerge}
          />
        )}

        {isBookmarkletModalOpen && (
          <ReelsBookmarkletModal
            opened
            onClose={() => setIsBookmarkletModalOpen(false)}
          />
        )}

        {isMetaSettingsOpen && (
          <MetaSettingsModal
            opened
            initialTab={settingsInitialTab}
            onClose={() => setIsMetaSettingsOpen(false)}
            onSaved={(msg) => {
              setStatusMessage(msg);
              setDrawerRefreshTrigger((n) => n + 1);
            }}
            onBackupRestored={(msg) => {
              setActiveFilter({ kind: 'all' });
              setStatusMessage(msg);
              setDrawerRefreshTrigger((n) => n + 1);
              void loadDashboard();
            }}
          />
        )}
      </Suspense>

      {/* 1-click destination choice when imported Reels profile URL isn't in DB yet */}
      <Modal
        opened={needsImportTargetChoice && pendingReelsImport !== null}
        onClose={() => {
          setNeedsImportTargetChoice(false);
          setPendingReelsImport(null);
        }}
        centered
        title={
          <Text fw={700} size="md">
            Зберегти отримані Reels ({pendingReelsImport?.videos.length ?? 0} відео)
          </Text>
        }
      >
        <Stack gap="md">
          <Text size="xs" c="dimmed">
            Закладка передала{' '}
            <b>{formatNumber(pendingReelsImport?.videos.length ?? 0)} Reels</b> на
            загальну суму <b>{formatNumber(pendingImportTotalViews)} переглядів</b>.
            Оберіть, до якої сторінки зберегти цей підрахунок:
          </Text>

          <Select
            label="Сторінка"
            name="importTargetAccount"
            data={importCandidateOptions}
            value={importTargetAccountId}
            onChange={(val) => setImportTargetAccountId(val ?? 'new')}
          />

          {importTargetAccountId === 'new' && (
            <TextInput
              label="Назва нової сторінки"
              name="importNewAccountName"
              required
              value={importNewAccountName}
              onChange={(e) => setImportNewAccountName(e.currentTarget.value)}
            />
          )}

          <Group justify="flex-end">
            <Button
              type="button"
              variant="default"
              disabled={isSavingImport}
              onClick={() => {
                setNeedsImportTargetChoice(false);
                setPendingReelsImport(null);
              }}
            >
              Скасувати
            </Button>
            <Button
              type="button"
              loading={isSavingImport}
              onClick={() => void handleConfirmManualReelsImport()}
            >
              Зберегти перегляди
            </Button>
          </Group>
        </Stack>
      </Modal>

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
