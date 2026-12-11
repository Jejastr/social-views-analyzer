import type { DashboardSummary } from '../types';
import { formatNumber } from '../utils/format';

export interface GlobalStatsBarProps {
  summary: DashboardSummary;
}

export function GlobalStatsBar({ summary }: GlobalStatsBarProps) {
  return (
    <section className="stats-bar" aria-label="Загальні підсумки по всіх сторінках">
      <article className="stat-tile">
        <p className="stat-label">Усього переглядів</p>
        <p className="stat-value">{formatNumber(summary.globalTotalViews)}</p>
        <p className="stat-hint">сума на всіх доданих сторінках</p>
      </article>

      <article className="stat-tile">
        <p className="stat-label">Кількість відео</p>
        <p className="stat-value">{formatNumber(summary.globalVideoCount)}</p>
        <p className="stat-hint">коротких відео загалом</p>
      </article>

      <article className="stat-tile">
        <p className="stat-label">У середньому на відео</p>
        <p className="stat-value">{formatNumber(summary.globalAverageViews)}</p>
        <p className="stat-hint">середня кількість переглядів</p>
      </article>

      <article className="stat-tile">
        <p className="stat-label">Додано сторінок</p>
        <p className="stat-value">{formatNumber(summary.totalAccounts)}</p>
        <p className="stat-hint">профілів у вашому списку</p>
      </article>
    </section>
  );
}
