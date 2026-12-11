import type { DashboardSummary } from '../types';
import { formatNumber } from '../utils/format';

export interface GlobalStatsBarProps {
  summary: DashboardSummary;
}

export function GlobalStatsBar({ summary }: GlobalStatsBarProps) {
  return (
    <section className="stats-bar" aria-label="Загальні показники по всіх акаунтах">
      <article className="stat-tile">
        <p className="stat-label">Усього переглядів</p>
        <p className="stat-value">{formatNumber(summary.globalTotalViews)}</p>
      </article>

      <article className="stat-tile">
        <p className="stat-label">Кількість відео</p>
        <p className="stat-value">{formatNumber(summary.globalVideoCount)}</p>
      </article>

      <article className="stat-tile">
        <p className="stat-label">Середній перегляд</p>
        <p className="stat-value">{formatNumber(summary.globalAverageViews)}</p>
      </article>

      <article className="stat-tile">
        <p className="stat-label">Підключено акаунтів</p>
        <p className="stat-value">{formatNumber(summary.totalAccounts)}</p>
      </article>
    </section>
  );
}
