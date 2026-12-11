import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import {
  ApiRequestError,
  createAccount,
  deleteAccount,
  fetchDashboard,
  fetchYtDlpStatus,
  installYtDlpTool,
  scanAccountAuto,
  scanAccountFallback,
  updateAccount,
} from './api';
import { AccountCard, type CardFallbackNotice } from './components/AccountCard';
import { AccountFormDialog } from './components/AccountFormDialog';
import { DashboardHeader } from './components/DashboardHeader';
import { FallbackPasteDialog } from './components/FallbackPasteDialog';
import { GlobalStatsBar } from './components/GlobalStatsBar';
import { HistoryDialog } from './components/HistoryDialog';
import type { Account, DashboardSummary, Platform } from './types';
import { deriveAccountNameFromUrl, formatNumber } from './utils/format';
import { useModalDialog } from './utils/useModalDialog';

const EMPTY_SUMMARY: DashboardSummary = {
  accounts: [],
  totalAccounts: 0,
  globalTotalViews: 0,
  globalVideoCount: 0,
  globalAverageViews: 0,
};

export function App() {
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
  const [isQuickAdding, setIsQuickAdding] = useState(false);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [fallbackAccount, setFallbackAccount] = useState<Account | null>(null);
  const [historyAccount, setHistoryAccount] = useState<Account | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);

  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);
  const deleteTitleId = useId();
  useModalDialog(
    deleteDialogRef,
    deletingAccount !== null,
    useCallback(() => setDeletingAccount(null), []),
  );

  const loadDashboard = useCallback(async () => {
    try {
      const data = await fetchDashboard();
      setSummary(data);
    } catch (error) {
      setStatusMessage(
        error instanceof Error
          ? error.message
          : 'Не вдалося завантажити дані дашборду.',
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
          `«${account.name}»: нараховано ${formatNumber(result.snapshot.totalViews)} переглядів (${formatNumber(result.snapshot.videoCount)} відео).`,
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
                  : 'Не вдалося виконати автозбір.',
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

  const handleInstallYtDlp = useCallback(
    async (accountToScanAfter?: Account) => {
      setIsInstallingYtDlp(true);
      setStatusMessage('Завантажую офіційну утиліту yt-dlp...');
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
        setStatusMessage(
          `Утиліту yt-dlp ${res.version ? `(${res.version}) ` : ''}успішно встановлено! Запускаю підрахунок...`,
        );

        if (accountToScanAfter) {
          await handleAutoScan(accountToScanAfter);
        } else {
          const unscanned = summary.accounts.find((a) => a.latestSnapshot === null);
          if (unscanned) {
            await handleAutoScan(unscanned.account);
          }
        }
      } catch (error) {
        setStatusMessage(
          error instanceof Error
            ? error.message
            : 'Не вдалося встановити yt-dlp автоматично. Виконайте в PowerShell: winget install yt-dlp.yt-dlp',
        );
      } finally {
        setIsInstallingYtDlp(false);
      }
    },
    [handleAutoScan, summary.accounts],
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
        const created = await createAccount({
          name: resolvedName,
          url: trimmedUrl,
        });
        setQuickUrl('');
        setQuickName('');
        await loadDashboard();
        await handleAutoScan(created);
      } catch (error) {
        setStatusMessage(
          error instanceof Error
            ? error.message
            : 'Не вдалося додати посилання. Перевірте правильність URL.',
        );
      } finally {
        setIsQuickAdding(false);
      }
    },
    [quickUrl, quickName, summary.accounts, loadDashboard, handleAutoScan],
  );

  const handleOpenAdd = useCallback(() => {
    setEditingAccount(null);
    setIsFormOpen(true);
  }, []);

  const handleOpenEdit = useCallback((account: Account) => {
    setEditingAccount(account);
    setIsFormOpen(true);
  }, []);

  const handleCloseForm = useCallback(() => {
    setIsFormOpen(false);
  }, []);

  const handleSaveAccount = useCallback(
    async (input: { name: string; url: string; platform?: Platform }) => {
      if (editingAccount) {
        await updateAccount(editingAccount.id, input);
        setStatusMessage(`Акаунт «${input.name}» оновлено.`);
        await loadDashboard();
      } else {
        const created = await createAccount(input);
        await loadDashboard();
        void handleAutoScan(created);
      }
    },
    [editingAccount, loadDashboard, handleAutoScan],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deletingAccount) {
      return;
    }
    const target = deletingAccount;
    try {
      await deleteAccount(target.id);
      setStatusMessage(`Акаунт «${target.name}» видалено.`);
      deleteDialogRef.current?.close();
      setDeletingAccount(null);
      await loadDashboard();
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : 'Не вдалося видалити акаунт.',
      );
    }
  }, [deletingAccount, loadDashboard]);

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
        `Збережено замір: ${formatNumber(result.snapshot.totalViews)} переглядів (${formatNumber(result.snapshot.videoCount)} відео).`,
      );
      await loadDashboard();
    },
    [loadDashboard],
  );

  return (
    <div className="app-shell">
      <DashboardHeader
        onAddAccount={handleOpenAdd}
        onRefreshAll={() => void loadDashboard()}
        isBusy={scanningIds.size > 0 || isInstallingYtDlp}
        hasAccounts={summary.totalAccounts > 0}
      />

      <GlobalStatsBar summary={summary} />

      {ytDlpInstalled === false && (
        <section className="tool-banner" role="region" aria-label="Рекомендація встановлення yt-dlp">
          <div className="tool-banner-text">
            <strong>Рекомендовано встановити утиліту yt-dlp</strong>
            <span>
              Вона потрібна, щоб програма автоматично рахувала перегляди прямо за
              посиланням без ручних дій. Можна встановити в 1 клік або командою:
              <code className="tool-banner-code">winget install yt-dlp.yt-dlp</code>
            </span>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleInstallYtDlp()}
            disabled={isInstallingYtDlp}
          >
            {isInstallingYtDlp
              ? '⏳ Встановлюю yt-dlp...'
              : '⬇️ Встановити yt-dlp автоматично'}
          </button>
        </section>
      )}

      <form className="quick-add-bar" onSubmit={(e) => void handleQuickSubmit(e)}>
        <input
          type="url"
          required
          className="input quick-add-url"
          placeholder="Вставте посилання на профіль (YouTube, TikTok, Instagram, Facebook)..."
          aria-label="Посилання на профіль"
          value={quickUrl}
          onChange={(e) => setQuickUrl(e.target.value)}
        />
        <input
          type="text"
          className="input quick-add-name"
          placeholder="Підпис (необов’язково)"
          aria-label="Власний підпис акаунта"
          value={quickName}
          onChange={(e) => setQuickName(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={isQuickAdding || isInstallingYtDlp}
        >
          {isQuickAdding ? '⏳ Додаю...' : '⚡ Порахувати'}
        </button>
      </form>

      {statusMessage && (
        <div className="status-banner" role="status">
          <span>{statusMessage}</span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setStatusMessage(null)}
            aria-label="Приховати повідомлення"
          >
            ✕
          </button>
        </div>
      )}

      <main>
        {isInitialLoading ? (
          <div className="empty-state">
            <p>Завантаження даних...</p>
          </div>
        ) : summary.accounts.length === 0 ? (
          <section className="empty-state">
            <h2>Вставте посилання у поле вище</h2>
            <p>
              Скопіюйте посилання на свій канал або профіль, вставте його зверху і
              натисніть «Порахувати» — програма сама підрахує суму переглядів і кількість
              відео.
            </p>
          </section>
        ) : (
          <section className="accounts-grid" aria-label="Список акаунтів">
            {summary.accounts.map((overview) => (
              <AccountCard
                key={overview.account.id}
                overview={overview}
                isScanning={scanningIds.has(overview.account.id)}
                isInstallingYtDlp={isInstallingYtDlp}
                notice={cardNotices[overview.account.id]}
                onAutoScan={(acc) => void handleAutoScan(acc)}
                onInstallYtDlpAndScan={(acc) => void handleInstallYtDlp(acc)}
                onOpenFallback={(acc) => setFallbackAccount(acc)}
                onOpenHistory={(acc) => setHistoryAccount(acc)}
                onEdit={handleOpenEdit}
                onDelete={(acc) => setDeletingAccount(acc)}
              />
            ))}
          </section>
        )}
      </main>

      <AccountFormDialog
        isOpen={isFormOpen}
        editingAccount={editingAccount}
        onClose={handleCloseForm}
        onSubmit={handleSaveAccount}
      />

      <FallbackPasteDialog
        isOpen={fallbackAccount !== null}
        account={fallbackAccount}
        onClose={useCallback(() => setFallbackAccount(null), [])}
        onSubmit={handleFallbackSubmit}
      />

      <HistoryDialog
        isOpen={historyAccount !== null}
        account={historyAccount}
        onClose={useCallback(() => setHistoryAccount(null), [])}
      />

      <dialog ref={deleteDialogRef} closedby="any" aria-labelledby={deleteTitleId}>
        <div className="dialog-header">
          <h1 id={deleteTitleId} className="dialog-title">
            Видалити акаунт?
          </h1>
        </div>
        <div className="dialog-body">
          <p style={{ margin: 0 }}>
            Ви дійсно хочете видалити акаунт{' '}
            <strong>«{deletingAccount?.name ?? ''}»</strong> разом з усією історією його
            замірів? Цю дію неможливо скасувати.
          </p>
        </div>
        <div className="dialog-footer">
          <button
            type="button"
            className="btn"
            autoFocus
            onClick={() => deleteDialogRef.current?.close()}
          >
            Скасувати
          </button>
          <button
            type="button"
            className="btn btn-danger-ghost"
            onClick={() => void handleConfirmDelete()}
          >
            Видалити
          </button>
        </div>
      </dialog>
    </div>
  );
}
