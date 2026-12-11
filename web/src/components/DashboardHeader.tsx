import { useCallback, useEffect, useState } from 'react';

export interface DashboardHeaderProps {
  onAddAccount: () => void;
  onRefreshAll: () => void;
  isBusy: boolean;
  hasAccounts: boolean;
}

type ThemeScheme = 'light' | 'dark';

function getSystemScheme(): ThemeScheme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getStoredOverride(): ThemeScheme | null {
  try {
    const stored = localStorage.getItem('color-scheme');
    return stored === 'light' || stored === 'dark' ? stored : null;
  } catch {
    return null;
  }
}

function syncMetaColorScheme(value: string): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = value;
  }
}

export function DashboardHeader({
  onAddAccount,
  onRefreshAll,
  isBusy,
  hasAccounts,
}: DashboardHeaderProps) {
  const [renderedScheme, setRenderedScheme] = useState<ThemeScheme>(() => {
    return getStoredOverride() ?? getSystemScheme();
  });

  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemChange = (): void => {
      const override = getStoredOverride();
      setRenderedScheme(override ?? (mql.matches ? 'dark' : 'light'));
    };

    const handleStorage = (event: StorageEvent): void => {
      if (event.key === 'color-scheme' || event.key === null) {
        const override = getStoredOverride();
        syncMetaColorScheme(override ?? 'light dark');
        setRenderedScheme(override ?? getSystemScheme());
      }
    };

    mql.addEventListener('change', handleSystemChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      mql.removeEventListener('change', handleSystemChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const handleToggleTheme = useCallback(() => {
    const current = getStoredOverride() ?? getSystemScheme();
    const target: ThemeScheme = current === 'dark' ? 'light' : 'dark';
    const system = getSystemScheme();

    try {
      if (target === system) {
        localStorage.removeItem('color-scheme');
        syncMetaColorScheme('light dark');
      } else {
        localStorage.setItem('color-scheme', target);
        syncMetaColorScheme(target);
      }
    } catch {
      syncMetaColorScheme(target);
    }

    setRenderedScheme(target);
  }, []);

  return (
    <header className="dashboard-header">
      <div className="brand-group">
        <img src="/icon.svg" alt="" className="brand-logo" width={42} height={42} />
        <div>
          <h1 className="brand-title">Аналіз переглядів</h1>
          <p className="brand-subtitle">
            TikTok • YouTube Shorts • Instagram Reels • Facebook Reels
          </p>
        </div>
      </div>

      <div className="header-actions">
        <button
          type="button"
          className="btn"
          onClick={handleToggleTheme}
          aria-label={
            renderedScheme === 'dark'
              ? 'Увімкнути світлу тему'
              : 'Увімкнути темну тему'
          }
          title="Перемкнути тему оформлення"
        >
          {renderedScheme === 'dark' ? '☀️ Світла' : '🌙 Темна'}
        </button>

        {hasAccounts && (
          <button
            type="button"
            className="btn"
            onClick={onRefreshAll}
            disabled={isBusy}
          >
            🔄 Оновити дані
          </button>
        )}

        <button
          type="button"
          className="btn btn-primary"
          onClick={onAddAccount}
          disabled={isBusy}
        >
          + Додати акаунт
        </button>
      </div>
    </header>
  );
}
