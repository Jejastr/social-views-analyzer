import { useCallback, useEffect, useId, useRef, useState } from 'react';

import {
  ApiRequestError,
  createAccount,
  deleteAccount,
  fetchDashboard,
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
import { formatNumber } from './utils/format';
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
  }, [loadDashboard]);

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
      } else {
        await createAccount(input);
        setStatusMessage(`Акаунт «${input.name}» додано.`);
      }
      await loadDashboard();
    },
    [editingAccount, loadDashboard],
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
          setCardNotices((prev) => ({
            ...prev,
            [account.id]: {
              message: error.userMessageUk,
              fallbackRecommended: error.fallbackRecommended,
            },
          }));
        } else {
          setCardNotices((prev) => ({
            ...prev,
            [account.id]: {
              message:
                error instanceof Error
                  ? error.message
                  : 'Не вдалося виконати автозбір.',
              fallbackRecommended: true,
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
        isBusy={scanningIds.size > 0}
        hasAccounts={summary.totalAccounts > 0}
      />

      <GlobalStatsBar summary={summary} />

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
            <h2>Додайте свій перший акаунт</h2>
            <p>
              Вставте посилання на свій профіль у TikTok, YouTube Shorts, Instagram Reels
              або Facebook Reels, щоб швидко підраховувати перегляди та відстежувати
              динаміку без калькулятора.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleOpenAdd}
            >
              + Додати перший акаунт
            </button>
          </section>
        ) : (
          <section className="accounts-grid" aria-label="Список акаунтів">
            {summary.accounts.map((overview) => (
              <AccountCard
                key={overview.account.id}
                overview={overview}
                isScanning={scanningIds.has(overview.account.id)}
                notice={cardNotices[overview.account.id]}
                onAutoScan={(acc) => void handleAutoScan(acc)}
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
