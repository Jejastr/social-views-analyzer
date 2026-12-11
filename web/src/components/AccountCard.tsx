import type { Account, AccountOverview } from '../types';
import {
  formatDateTime,
  formatNumber,
  formatSignedDelta,
  PLATFORM_LABELS,
  SOURCE_LABELS,
} from '../utils/format';

export interface CardFallbackNotice {
  message: string;
  fallbackRecommended: boolean;
}

export interface AccountCardProps {
  overview: AccountOverview;
  isScanning: boolean;
  notice?: CardFallbackNotice;
  onAutoScan: (account: Account) => void;
  onOpenFallback: (account: Account) => void;
  onOpenHistory: (account: Account) => void;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
}

export function AccountCard({
  overview,
  isScanning,
  notice,
  onAutoScan,
  onOpenFallback,
  onOpenHistory,
  onEdit,
  onDelete,
}: AccountCardProps) {
  const { account, latestSnapshot, diff } = overview;

  return (
    <article className="account-card">
      <div className="card-top">
        <div>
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
            title={account.url}
          >
            {account.url}
          </a>
        </div>

        <div style={{ display: 'flex', gap: '0.35rem' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onEdit(account)}
            aria-label={`Редагувати акаунт ${account.name}`}
            title="Редагувати"
          >
            ✏️
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger-ghost"
            onClick={() => onDelete(account)}
            aria-label={`Видалити акаунт ${account.name}`}
            title="Видалити"
          >
            🗑️
          </button>
        </div>
      </div>

      {latestSnapshot ? (
        <>
          <div className="metrics-grid">
            <div className="metric-item">
              <span className="metric-item-label">Сума переглядів</span>
              <span className="metric-item-value">
                {formatNumber(latestSnapshot.totalViews)}
                {diff && diff.totalViewsDelta !== 0 && (
                  <span className="delta-pill">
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
                  <span className="delta-pill">
                    {formatSignedDelta(diff.videoCountDelta)}
                  </span>
                )}
              </span>
            </div>

            <div className="metric-item">
              <span className="metric-item-label">Середній перегляд</span>
              <span className="metric-item-value">
                {formatNumber(latestSnapshot.averageViews)}
              </span>
            </div>

            <div className="metric-item">
              <span className="metric-item-label">Топ-відео</span>
              <span className="metric-item-value">
                {latestSnapshot.topVideo
                  ? formatNumber(latestSnapshot.topVideo.views)
                  : '—'}
              </span>
            </div>
          </div>

          {latestSnapshot.topVideo?.title && (
            <div className="top-video-line" title={latestSnapshot.topVideo.title}>
              🏆 Топ: {latestSnapshot.topVideo.title}
            </div>
          )}

          <div className="scan-meta">
            <span>Оновлено: {formatDateTime(latestSnapshot.scannedAt)}</span>
            <span>{SOURCE_LABELS[latestSnapshot.source]}</span>
          </div>
        </>
      ) : (
        <div className="hint-box">
          Ще немає жодного заміру. Натисніть «Оновити за URL» або «Швидка вставка».
        </div>
      )}

      {notice && (
        <div className="fallback-alert" role="status">
          <span>{notice.message}</span>
          {notice.fallbackRecommended && (
            <div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onOpenFallback(account)}
              >
                📋 Відкрити швидку вставку (Ctrl+V)
              </button>
            </div>
          )}
        </div>
      )}

      <div className="card-actions">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => onAutoScan(account)}
          disabled={isScanning}
        >
          {isScanning ? '⏳ Аналізую...' : '⚡ Оновити за URL'}
        </button>

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onOpenFallback(account)}
          disabled={isScanning}
        >
          📋 Швидка вставка
        </button>

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => onOpenHistory(account)}
          disabled={isScanning}
        >
          📈 Історія
        </button>
      </div>
    </article>
  );
}
