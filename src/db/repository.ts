import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  calculateMetrics,
  calculateMetricsDiff,
  detectPlatformFromUrl,
} from '../core/calculateMetrics.js';
import {
  FOLDER_COLORS,
  PLATFORMS,
  SNAPSHOT_SOURCES,
  type Account,
  type AccountOverview,
  type CreateAccountInput,
  type CreateFolderInput,
  type CreateSnapshotInput,
  type DashboardSummary,
  type Folder,
  type FolderColor,
  type FolderSummary,
  type Platform,
  type SnapshotRecord,
  type SnapshotSource,
  type StoredVideoRecord,
  type UpdateAccountInput,
  type UpdateFolderInput,
} from '../core/types.js';
import { initializeSchema } from './schema.js';

interface FolderRow {
  id: number;
  name: string;
  color: string;
  created_at: string;
  updated_at: string;
}

interface AccountRow {
  id: number;
  name: string;
  platform: string;
  url: string;
  folder_id: number | null;
  project_name: string | null;
  created_at: string;
  updated_at: string;
}

interface SnapshotRow {
  id: number;
  account_id: number;
  source: string;
  total_views: number;
  video_count: number;
  average_views: number;
  top_video_views: number | null;
  top_video_title: string | null;
  top_video_url: string | null;
  scanned_at: string;
}

interface VideoRow {
  id: number;
  snapshot_id: number;
  position: number;
  external_id: string | null;
  title: string | null;
  url: string | null;
  views: number;
  is_pinned: number;
  published_at: string | null;
}

function isValidPlatform(value: string): value is Platform {
  return (PLATFORMS as readonly string[]).includes(value);
}

function isValidSnapshotSource(value: string): value is SnapshotSource {
  return (SNAPSHOT_SOURCES as readonly string[]).includes(value);
}

function isValidFolderColor(value: string): value is FolderColor {
  return (FOLDER_COLORS as readonly string[]).includes(value);
}

function mapFolderRow(row: FolderRow): Folder {
  const color: FolderColor = isValidFolderColor(row.color) ? row.color : 'blue';
  return {
    id: Number(row.id),
    name: row.name,
    color,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeProjectName(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mapAccountRow(row: AccountRow): Account {
  if (!isValidPlatform(row.platform)) {
    throw new Error(`Unexpected platform stored in database: ${row.platform}`);
  }
  return {
    id: Number(row.id),
    name: row.name,
    platform: row.platform,
    url: row.url,
    folderId: row.folder_id === null ? null : Number(row.folder_id),
    projectName: normalizeProjectName(row.project_name),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSnapshotRow(row: SnapshotRow): SnapshotRecord {
  if (!isValidSnapshotSource(row.source)) {
    throw new Error(`Unexpected snapshot source stored in database: ${row.source}`);
  }
  return {
    id: Number(row.id),
    accountId: Number(row.account_id),
    source: row.source,
    totalViews: Number(row.total_views),
    videoCount: Number(row.video_count),
    averageViews: Number(row.average_views),
    topVideo:
      row.top_video_views === null
        ? null
        : {
            views: Number(row.top_video_views),
            title: row.top_video_title,
            url: row.top_video_url,
          },
    scannedAt: row.scanned_at,
  };
}

function mapVideoRow(row: VideoRow): StoredVideoRecord {
  return {
    id: Number(row.id),
    snapshotId: Number(row.snapshot_id),
    position: Number(row.position),
    externalId: row.external_id,
    title: row.title,
    url: row.url,
    views: Number(row.views),
    isPinned: Number(row.is_pinned) === 1,
    publishedAt: row.published_at ?? null,
  };
}

export class AnalyticsRepository {
  private readonly db: DatabaseSync;

  public constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    initializeSchema(this.db);
  }

  public close(): void {
    this.db.close();
  }

  public createFolder(input: CreateFolderInput): Folder {
    const name = input.name.trim();
    if (name.length === 0) {
      throw new Error('Folder name must not be empty.');
    }

    const color: FolderColor = input.color ?? 'blue';
    if (!isValidFolderColor(color)) {
      throw new Error(`Unsupported folder color: ${String(color)}`);
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO folders (name, color, created_at, updated_at)
      VALUES (?, ?, ?, ?)
    `);
    const result = stmt.run(name, color, now, now);
    const insertedId = Number(result.lastInsertRowid);
    const created = this.getFolderById(insertedId);
    if (created === null) {
      throw new Error('Failed to retrieve newly created folder.');
    }
    return created;
  }

  public getFolderById(id: number): Folder | null {
    const stmt = this.db.prepare(`
      SELECT id, name, color, created_at, updated_at
      FROM folders
      WHERE id = ?
    `);
    const row = stmt.get(id) as FolderRow | undefined;
    return row ? mapFolderRow(row) : null;
  }

  public listFolders(): Folder[] {
    const stmt = this.db.prepare(`
      SELECT id, name, color, created_at, updated_at
      FROM folders
      ORDER BY id ASC
    `);
    const rows = stmt.all() as unknown as FolderRow[];
    return rows.map(mapFolderRow);
  }

  public updateFolder(id: number, input: UpdateFolderInput): Folder | null {
    const existing = this.getFolderById(id);
    if (existing === null) {
      return null;
    }

    const name = input.name !== undefined ? input.name.trim() : existing.name;
    if (name.length === 0) {
      throw new Error('Folder name must not be empty.');
    }

    const color = input.color ?? existing.color;
    if (!isValidFolderColor(color)) {
      throw new Error(`Unsupported folder color: ${String(color)}`);
    }

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE folders
      SET name = ?, color = ?, updated_at = ?
      WHERE id = ?
    `);
    stmt.run(name, color, now, id);
    return this.getFolderById(id);
  }

  public deleteFolder(id: number): boolean {
    const stmt = this.db.prepare('DELETE FROM folders WHERE id = ?');
    const result = stmt.run(id);
    return Number(result.changes) > 0;
  }

  public createAccount(input: CreateAccountInput): Account {
    const name = input.name.trim();
    const url = input.url.trim();

    if (name.length === 0) {
      throw new Error('Account name must not be empty.');
    }
    if (url.length === 0) {
      throw new Error('Account URL must not be empty.');
    }

    const platform = input.platform ?? detectPlatformFromUrl(url);
    if (platform === null || !isValidPlatform(platform)) {
      throw new Error(
        `Could not determine supported platform from URL "${url}". Please specify platform explicitly.`,
      );
    }

    const folderId = input.folderId ?? null;
    if (folderId !== null && this.getFolderById(folderId) === null) {
      throw new Error(`Folder with id ${String(folderId)} does not exist.`);
    }
    const projectName = normalizeProjectName(input.projectName);

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT INTO accounts (name, platform, url, folder_id, project_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const result = stmt.run(name, platform, url, folderId, projectName, now, now);
    const insertedId = Number(result.lastInsertRowid);

    const created = this.getAccountById(insertedId);
    if (created === null) {
      throw new Error('Failed to retrieve newly created account.');
    }
    return created;
  }

  public getAccountById(id: number): Account | null {
    const stmt = this.db.prepare(`
      SELECT id, name, platform, url, folder_id, project_name, created_at, updated_at
      FROM accounts
      WHERE id = ?
    `);
    const row = stmt.get(id) as AccountRow | undefined;
    return row ? mapAccountRow(row) : null;
  }

  public listAccounts(): Account[] {
    const stmt = this.db.prepare(`
      SELECT id, name, platform, url, folder_id, project_name, created_at, updated_at
      FROM accounts
      ORDER BY id ASC
    `);
    const rows = stmt.all() as unknown as AccountRow[];
    return rows.map(mapAccountRow);
  }

  public updateAccount(id: number, input: UpdateAccountInput): Account | null {
    const existing = this.getAccountById(id);
    if (existing === null) {
      return null;
    }

    const name = input.name !== undefined ? input.name.trim() : existing.name;
    const url = input.url !== undefined ? input.url.trim() : existing.url;

    if (name.length === 0) {
      throw new Error('Account name must not be empty.');
    }
    if (url.length === 0) {
      throw new Error('Account URL must not be empty.');
    }

    let platform: Platform = existing.platform;
    if (input.platform !== undefined) {
      if (!isValidPlatform(input.platform)) {
        throw new Error(`Unsupported platform: ${String(input.platform)}`);
      }
      platform = input.platform;
    } else if (input.url !== undefined) {
      const detected = detectPlatformFromUrl(url);
      if (detected !== null) {
        platform = detected;
      }
    }

    const folderId =
      input.folderId !== undefined ? input.folderId : existing.folderId;
    if (folderId !== null && this.getFolderById(folderId) === null) {
      throw new Error(`Folder with id ${String(folderId)} does not exist.`);
    }
    const projectName =
      input.projectName !== undefined
        ? normalizeProjectName(input.projectName)
        : existing.projectName;

    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE accounts
      SET name = ?, platform = ?, url = ?, folder_id = ?, project_name = ?, updated_at = ?
      WHERE id = ?
    `);
    stmt.run(name, platform, url, folderId, projectName, now, id);

    return this.getAccountById(id);
  }

  public deleteAccount(id: number): boolean {
    const stmt = this.db.prepare('DELETE FROM accounts WHERE id = ?');
    const result = stmt.run(id);
    return Number(result.changes) > 0;
  }

  public createSnapshot(input: CreateSnapshotInput): SnapshotRecord {
    const account = this.getAccountById(input.accountId);
    if (account === null) {
      throw new Error(`Account with id ${String(input.accountId)} does not exist.`);
    }
    if (!isValidSnapshotSource(input.source)) {
      throw new Error(`Invalid snapshot source: ${String(input.source)}`);
    }

    const metrics = calculateMetrics(input.videos);
    const scannedAt = input.scannedAt ?? new Date().toISOString();

    this.db.exec('BEGIN IMMEDIATE;');
    let snapshotId: number;
    try {
      const insertSnapshotStmt = this.db.prepare(`
        INSERT INTO snapshots (
          account_id,
          source,
          total_views,
          video_count,
          average_views,
          top_video_views,
          top_video_title,
          top_video_url,
          scanned_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const snapshotResult = insertSnapshotStmt.run(
        input.accountId,
        input.source,
        metrics.totalViews,
        metrics.videoCount,
        metrics.averageViews,
        metrics.topVideo ? metrics.topVideo.views : null,
        metrics.topVideo ? metrics.topVideo.title : null,
        metrics.topVideo ? metrics.topVideo.url : null,
        scannedAt,
      );
      snapshotId = Number(snapshotResult.lastInsertRowid);

      if (input.videos.length > 0) {
        const insertVideoStmt = this.db.prepare(`
          INSERT INTO videos (
            snapshot_id,
            position,
            external_id,
            title,
            url,
            views,
            is_pinned,
            published_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (let index = 0; index < input.videos.length; index += 1) {
          const video = input.videos[index];
          if (video === undefined) {
            continue;
          }
          insertVideoStmt.run(
            snapshotId,
            index,
            video.externalId?.trim() || null,
            video.title?.trim() || null,
            video.url?.trim() || null,
            Math.round(video.views),
            video.isPinned === true ? 1 : 0,
            video.publishedAt?.trim() || null,
          );
        }
      }

      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    const created = this.getSnapshotById(snapshotId);
    if (created === null) {
      throw new Error('Failed to retrieve newly created snapshot.');
    }
    return created;
  }

  public getSnapshotById(id: number): SnapshotRecord | null {
    const stmt = this.db.prepare(`
      SELECT
        id,
        account_id,
        source,
        total_views,
        video_count,
        average_views,
        top_video_views,
        top_video_title,
        top_video_url,
        scanned_at
      FROM snapshots
      WHERE id = ?
    `);
    const row = stmt.get(id) as SnapshotRow | undefined;
    return row ? mapSnapshotRow(row) : null;
  }

  public getSnapshotVideos(snapshotId: number): StoredVideoRecord[] {
    const stmt = this.db.prepare(`
      SELECT
        id,
        snapshot_id,
        position,
        external_id,
        title,
        url,
        views,
        is_pinned,
        published_at
      FROM videos
      WHERE snapshot_id = ?
      ORDER BY position ASC
    `);
    const rows = stmt.all(snapshotId) as unknown as VideoRow[];
    return rows.map(mapVideoRow);
  }

  public deleteSnapshot(id: number): boolean {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.prepare('DELETE FROM videos WHERE snapshot_id = ?').run(id);
      const stmt = this.db.prepare('DELETE FROM snapshots WHERE id = ?');
      const result = stmt.run(id);
      this.db.exec('COMMIT;');
      return Number(result.changes) > 0;
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  public listSnapshotsByAccount(accountId: number, limit?: number): SnapshotRecord[] {
    if (limit !== undefined) {
      const stmt = this.db.prepare(`
        SELECT
          id,
          account_id,
          source,
          total_views,
          video_count,
          average_views,
          top_video_views,
          top_video_title,
          top_video_url,
          scanned_at
        FROM snapshots
        WHERE account_id = ?
        ORDER BY scanned_at DESC, id DESC
        LIMIT ?
      `);
      const rows = stmt.all(accountId, limit) as unknown as SnapshotRow[];
      return rows.map(mapSnapshotRow);
    }

    const stmt = this.db.prepare(`
      SELECT
        id,
        account_id,
        source,
        total_views,
        video_count,
        average_views,
        top_video_views,
        top_video_title,
        top_video_url,
        scanned_at
      FROM snapshots
      WHERE account_id = ?
      ORDER BY scanned_at DESC, id DESC
    `);
    const rows = stmt.all(accountId) as unknown as SnapshotRow[];
    return rows.map(mapSnapshotRow);
  }

  public getAccountOverview(accountId: number): AccountOverview | null {
    const account = this.getAccountById(accountId);
    if (account === null) {
      return null;
    }

    const recentSnapshots = this.listSnapshotsByAccount(accountId, 2);
    const latestSnapshot = recentSnapshots[0] ?? null;
    const previousSnapshot = recentSnapshots[1] ?? null;
    const diff =
      latestSnapshot !== null
        ? calculateMetricsDiff(latestSnapshot, previousSnapshot)
        : null;

    return {
      account,
      latestSnapshot,
      previousSnapshot,
      diff,
    };
  }

  public listAccountOverviews(): AccountOverview[] {
    const accounts = this.listAccounts();
    return accounts.map((account) => {
      const recentSnapshots = this.listSnapshotsByAccount(account.id, 2);
      const latestSnapshot = recentSnapshots[0] ?? null;
      const previousSnapshot = recentSnapshots[1] ?? null;
      const diff =
        latestSnapshot !== null
          ? calculateMetricsDiff(latestSnapshot, previousSnapshot)
          : null;

      return {
        account,
        latestSnapshot,
        previousSnapshot,
        diff,
      };
    });
  }

  public getDashboardSummary(): DashboardSummary {
    const overviews = this.listAccountOverviews();
    const folders = this.listFolders();
    let globalTotalViews = 0;
    let globalVideoCount = 0;

    const folderStatsMap = new Map<
      number,
      { accountCount: number; totalViews: number; videoCount: number }
    >();
    for (const folder of folders) {
      folderStatsMap.set(folder.id, {
        accountCount: 0,
        totalViews: 0,
        videoCount: 0,
      });
    }

    for (const overview of overviews) {
      const snap = overview.latestSnapshot;
      if (snap !== null) {
        globalTotalViews += snap.totalViews;
        globalVideoCount += snap.videoCount;
      }

      if (overview.account.folderId !== null) {
        const stat = folderStatsMap.get(overview.account.folderId);
        if (stat) {
          stat.accountCount += 1;
          if (snap !== null) {
            stat.totalViews += snap.totalViews;
            stat.videoCount += snap.videoCount;
          }
        }
      }
    }

    const folderSummaries: FolderSummary[] = folders.map((folder) => {
      const stat = folderStatsMap.get(folder.id) ?? {
        accountCount: 0,
        totalViews: 0,
        videoCount: 0,
      };
      return {
        folder,
        accountCount: stat.accountCount,
        totalViews: stat.totalViews,
        videoCount: stat.videoCount,
      };
    });

    const globalAverageViews =
      globalVideoCount === 0 ? 0 : Math.round(globalTotalViews / globalVideoCount);

    return {
      accounts: overviews,
      folders: folderSummaries,
      totalAccounts: overviews.length,
      globalTotalViews,
      globalVideoCount,
      globalAverageViews,
    };
  }
}
