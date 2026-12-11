import type { Account, AccountOverview } from '../types';
import {
  formatDateTime,
  formatNumber,
  formatSignedDelta,
  PLATFORM_LABELS,
} from '../utils/format';

export interface CardFallbackNotice {
  code: string;
  message: string;
  fallbackRecommended: boolean;
}

export interface AccountCardProps {
  overview: AccountOverview;
  isScanning: boolean;
  isInstallingYtDlp: boolean;
  notice?: CardFallbackNotice;
  onAutoScan: (account: Account) => void;
  onInstallYtDlpAndScan: (account: Account) => void;
  onOpenFallback: (account: Account) => void;
  onOpenHistory: (account: Account) => void;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
}

export function AccountCard({
  overview,
  isScanning,
  isInstallingYtDlp,
  notice,
  onAutoScan,
  onInstallYtDlpAndScan,
  onOpenFallback,
  onOpenHistory,
  onEdit,
  onDelete,
}: AccountCardProps) {
  const { account, latestSnapshot, diff } = overview;
  const isToolMissing = notice?.code === 'TOOL_MISSING';

  return (
    <article className="account-card">
      <div className="card-top">
        <div className="card-info">
          <span className={`platform-badge platform-${account.platform}`}>
            {PLATFORM_LABELS[account.platform]}
          </span>
          <h2 className="account-name">{account.name}</h2>
          <a
            href={
              /^https?:\/\//i.test(account.url)
                ? account.url
                : `https://${account.url}`
            }
            target="_blank"
            rel="noopener noreferrer"
            className="account-link"
            title={`Відкрити у новій вкладці: ${account.url}`}
          >
            {account.url}
          </a>
        </div>

        <div className="card-icon-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onEdit(account)}
            aria-label={`Змінити назву або посилання для ${account.name}`}
            title="Змінити назву або посилання"
          >
            ✏️
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger-ghost"
            onClick={() => onDelete(account)}
            aria-label={`Видалити сторінку ${account.name} зі списку`}
            title="Видалити зі списку"
          >
            🗑️
          </button>
        </div>
      </div>

      {latestSnapshot ? (
        <>
          <div className="metrics-grid">
            <div className="metric-item">
              <span className="metric-item-label">Усього переглядів</span>
              <span className="metric-item-value">
                {formatNumber(latestSnapshot.totalViews)}
                {diff && diff.totalViewsDelta !== 0 && (
                  <span
                    className="delta-pill"
                    title="Зміна кількості переглядів від попереднього підрахунку"
                  >
                    {formatSignedDelta(diff.totalViewsDelta)}
                  </span>
                )}
              </span>
            </div>

            <div className="metric-item">
              <span className="metric-item-label">Кількість відео</span>
              <span className="metric-item-value">
                {formatNumber(latestSnapshot.videoCount)}
                {diff && diff.videoCountDelta !== 0 && (
                  <span
                    className="delta-pill"
                    title="Зміна кількості відео від попереднього підрахунку"
                  >
                    {formatSignedDelta(diff.videoCountDelta)}
                  </span>
                )}
              </span>
            </div>

            <div className="metric-item">
              <span className="metric-item-label">У середньому на відео</span>
              <span className="metric-item-value">
                {formatNumber(latestSnapshot.averageViews)}
              </span>
            </div>

            <div className="metric-item">
              <span className="metric-item-label">Найпопулярніше відео</span>
              <span className="metric-item-value">
                {latestSnapshot.topVideo
                  ? formatNumber(latestSnapshot.topVideo.views)
                  : '—'}
              </span>
            </div>
          </div>

          {latestSnapshot.topVideo?.title && (
            <div className="top-video-line" title={latestSnapshot.topVideo.title}>
              🔥 Найбільше набрало: «{latestSnapshot.topVideo.title}»
            </div>
          )}

          <div className="scan-meta">
            <span>Останній підрахунок: {formatDateTime(latestSnapshot.scannedAt)}</span>
          </div>
        </>
      ) : (
        <div className="hint-box">
          {isScanning
            ? 'Відкриваємо сторінку та рахуємо перегляди кожного відео...'
            : 'Перегляди ще не рахували. Натисніть «Порахувати перегляди» нижче.'}
        </div>
      )}

      {notice && (
        <div className="fallback-alert" role="status">
          <span>{notice.message}</span>
          {isToolMissing ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onInstallYtDlpAndScan(account)}
                disabled={isInstallingYtDlp || isScanning}
              >
                {isInstallingYtDlp
                  ? '⏳ Завантажуємо модуль...'
                  : '⬇️ Увімкнути автопідрахунок і порахувати'}
              </button>
            </div>
          ) : (
            notice.fallbackRecommended && (
              <div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenFallback(account)}
                >
                  Порахувати зі скопійованої сторінки
                </button>
              </div>
            )
          )}
        </div>
      )}

      <div className="card-actions">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => onAutoScan(account)}
          disabled={isScanning || isInstallingYtDlp}
        >
          {isScanning
            ? '⏳ Рахуємо перегляди...'
            : latestSnapshot
              ? '🔄 Перерахувати перегляди'
              : '⚡ Порахувати перегляди'}
        </button>

        {latestSnapshot && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenHistory(account)}
            disabled={isScanning}
          >
            📈 Історія підрахунків
          </button>
        )}
      </div>
    </article>
  );
}
