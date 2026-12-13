import type { DatabaseSync } from 'node:sqlite';

interface PragmaColumnRow {
  name: string;
}

/**
 * Initializes the SQLite database schema (`folders`, `accounts`, `snapshots`, `videos`),
 * runs safe column migrations on existing databases, and enables foreign keys & WAL mode.
 */
export function initializeSchema(db: DatabaseSync): void {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA temp_store = MEMORY;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT 'blue',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      platform TEXT NOT NULL CHECK (platform IN ('tiktok', 'youtube', 'instagram', 'facebook')),
      url TEXT NOT NULL,
      folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL,
      project_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      source TEXT NOT NULL CHECK (source IN ('auto', 'fallback', 'manual')),
      total_views INTEGER NOT NULL,
      video_count INTEGER NOT NULL,
      average_views INTEGER NOT NULL,
      top_video_views INTEGER,
      top_video_title TEXT,
      top_video_url TEXT,
      scanned_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      snapshot_id INTEGER NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      external_id TEXT,
      title TEXT,
      url TEXT,
      views INTEGER NOT NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      published_at TEXT
    );
  `);

  // Safe migrations for databases created in earlier versions:
  const accountColumns = db
    .prepare('PRAGMA table_info(accounts)')
    .all() as unknown as PragmaColumnRow[];
  const hasFolderId = accountColumns.some((col) => col.name === 'folder_id');
  if (!hasFolderId) {
    db.exec(
      'ALTER TABLE accounts ADD COLUMN folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL;',
    );
  }
  const hasProjectName = accountColumns.some((col) => col.name === 'project_name');
  if (!hasProjectName) {
    db.exec('ALTER TABLE accounts ADD COLUMN project_name TEXT;');
  }

  const videoColumns = db
    .prepare('PRAGMA table_info(videos)')
    .all() as unknown as PragmaColumnRow[];
  const hasPublishedAt = videoColumns.some((col) => col.name === 'published_at');
  if (!hasPublishedAt) {
    db.exec('ALTER TABLE videos ADD COLUMN published_at TEXT;');
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_accounts_folder
      ON accounts(folder_id);

    CREATE INDEX IF NOT EXISTS idx_accounts_project
      ON accounts(project_name);

    CREATE INDEX IF NOT EXISTS idx_snapshots_account_scanned
      ON snapshots(account_id, scanned_at DESC, id DESC);

    CREATE INDEX IF NOT EXISTS idx_videos_snapshot_position
      ON videos(snapshot_id, position ASC);

    CREATE TABLE IF NOT EXISTS video_annotations (
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      video_key TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      note TEXT NOT NULL DEFAULT '',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (account_id, video_key)
    );

    CREATE INDEX IF NOT EXISTS idx_video_annotations_account
      ON video_annotations(account_id);

    CREATE TABLE IF NOT EXISTS ai_analyses (
      cache_key TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('scope', 'video')),
      model_used TEXT NOT NULL,
      fallback_used INTEGER NOT NULL DEFAULT 0,
      attempted_models_json TEXT NOT NULL DEFAULT '[]',
      video_count INTEGER NOT NULL DEFAULT 0,
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ai_analyses_kind
      ON ai_analyses(kind);
  `);
}
