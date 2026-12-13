import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  calculateMetrics,
  calculateMetricsDiff,
  detectPlatformFromUrl,
} from '../core/calculateMetrics.js';
import {
  analyzeAccountVideoSets,
  buildAnnotationLookupKey,
  normalizeTags,
  type AccountVideoSetInput,
} from '../core/contentAnalyzer.js';
import { extractIsoCalendarDate, normalizeDateRange } from '../core/dateUtils.js';
import {
  FOLDER_COLORS,
  PLATFORMS,
  SNAPSHOT_SOURCES,
  type Account,
  type AccountOverview,
  type BackupPayload,
  type BackupRestoreSummary,
  type BackupSnapshotEntry,
  type ContentAnalyzerResponse,
  type CreateAccountInput,
  type CreateFolderInput,
  type CreateSnapshotInput,
  type DashboardDateRange,
  type DashboardSummary,
  type Folder,
  type FolderColor,
  type FolderSummary,
  type Platform,
  type SnapshotRecord,
  type SnapshotSource,
  type StoredAiAnalysis,
  type StoredVideoRecord,
  type UpdateAccountInput,
  type UpdateFolderInput,
  type UpsertVideoAnnotationInput,
  type VideoAnnotationRecord,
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

interface VideoAnnotationRow {
  account_id: number;
  video_key: string;
  tags_json: string;
  note: string;
  is_favorite: number;
  updated_at: string;
}

function mapAnnotationRow(row: VideoAnnotationRow): VideoAnnotationRecord {
  let parsedTags: string[] = [];
  try {
    const raw: unknown = JSON.parse(row.tags_json);
    if (Array.isArray(raw)) {
      parsedTags = normalizeTags(
        raw.filter((item): item is string => typeof item === 'string'),
      );
    }
  } catch {
    parsedTags = [];
  }

  return {
    accountId: Number(row.account_id),
    videoKey: row.video_key,
    tags: parsedTags,
    note: row.note,
    isFavorite: Number(row.is_favorite) === 1,
    updatedAt: row.updated_at,
  };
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

  public getSystemCounts(): {
    foldersCount: number;
    accountsCount: number;
    snapshotsCount: number;
  } {
    const row = this.db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM folders) AS folders_count,
          (SELECT COUNT(*) FROM accounts) AS accounts_count,
          (SELECT COUNT(*) FROM snapshots) AS snapshots_count
      `)
      .get() as
      | {
          folders_count: number;
          accounts_count: number;
          snapshots_count: number;
        }
      | undefined;

    return {
      foldersCount: Number(row?.folders_count ?? 0),
      accountsCount: Number(row?.accounts_count ?? 0),
      snapshotsCount: Number(row?.snapshots_count ?? 0),
    };
  }

  private getVideosBySnapshotIds(
    snapshotIds: readonly number[],
  ): Map<number, StoredVideoRecord[]> {
    const grouped = new Map<number, StoredVideoRecord[]>();
    const uniqueIds = Array.from(new Set(snapshotIds));
    if (uniqueIds.length === 0) {
      return grouped;
    }

    const placeholders = uniqueIds.map(() => '?').join(', ');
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
      WHERE snapshot_id IN (${placeholders})
      ORDER BY snapshot_id ASC, position ASC, id ASC
    `);
    const rows = stmt.all(...uniqueIds) as unknown as VideoRow[];
    for (const row of rows) {
      const mapped = mapVideoRow(row);
      const list = grouped.get(mapped.snapshotId);
      if (list) {
        list.push(mapped);
      } else {
        grouped.set(mapped.snapshotId, [mapped]);
      }
    }
    return grouped;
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
    if (accounts.length === 0) {
      return [];
    }

    const snapshotRows = this.db
      .prepare(`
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
        FROM (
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
            scanned_at,
            ROW_NUMBER() OVER (PARTITION BY account_id ORDER BY scanned_at DESC, id DESC) AS rn
          FROM snapshots
        )
        WHERE rn <= 2
        ORDER BY account_id ASC, rn ASC
      `)
      .all() as unknown as SnapshotRow[];

    const recentByAccount = new Map<number, SnapshotRecord[]>();
    for (const row of snapshotRows) {
      const snap = mapSnapshotRow(row);
      const list = recentByAccount.get(snap.accountId);
      if (list) {
        list.push(snap);
      } else {
        recentByAccount.set(snap.accountId, [snap]);
      }
    }

    return accounts.map((account) => {
      const recentSnapshots = recentByAccount.get(account.id) ?? [];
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

  public getDashboardSummary(dateRange?: DashboardDateRange): DashboardSummary {
    const rawOverviews = this.listAccountOverviews();
    const folders = this.listFolders();
    const range = normalizeDateRange(dateRange?.from, dateRange?.to);
    const isPeriodFiltered = range.from !== null || range.to !== null;

    let undatedVideoCount = 0;
    let overviews: AccountOverview[] = rawOverviews;

    if (isPeriodFiltered) {
      const latestSnapshotIds = rawOverviews
        .map((overview) => overview.latestSnapshot?.id)
        .filter((id): id is number => id !== undefined);
      const videosBySnapshot = this.getVideosBySnapshotIds(latestSnapshotIds);

      overviews = rawOverviews.map((overview) => {
        const snap = overview.latestSnapshot;
        if (snap === null) {
          return {
            ...overview,
            diff: null,
          };
        }

        const allVideos = videosBySnapshot.get(snap.id) ?? [];
        const matchedVideos = allVideos.filter((video) => {
          const calDate = extractIsoCalendarDate(video.publishedAt);
          if (calDate === null) {
            undatedVideoCount += 1;
            return false;
          }
          if (range.from !== null && calDate < range.from) {
            return false;
          }
          if (range.to !== null && calDate > range.to) {
            return false;
          }
          return true;
        });

        const filteredMetrics = calculateMetrics(
          matchedVideos.map((v) => ({
            views: v.views,
            ...(v.title !== null ? { title: v.title } : {}),
            ...(v.url !== null ? { url: v.url } : {}),
          })),
        );
        return {
          account: overview.account,
          latestSnapshot: {
            id: snap.id,
            accountId: snap.accountId,
            source: snap.source,
            totalViews: filteredMetrics.totalViews,
            videoCount: filteredMetrics.videoCount,
            averageViews: filteredMetrics.averageViews,
            topVideo: filteredMetrics.topVideo,
            scannedAt: snap.scannedAt,
          },
          previousSnapshot: overview.previousSnapshot,
          diff: null,
        };
      });
    }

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
      ...(isPeriodFiltered
        ? {
            periodFilter: {
              from: range.from,
              to: range.to,
              undatedVideoCount,
            },
          }
        : {}),
    };
  }

  public exportBackup(): BackupPayload {
    const folders = this.listFolders();
    const accounts = this.listAccounts();
    const snapshotStmt = this.db.prepare(`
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
      ORDER BY id ASC
    `);
    const snapshotRows = snapshotStmt.all() as unknown as SnapshotRow[];
    const snapshots: BackupSnapshotEntry[] = snapshotRows.map((row) => {
      const snap = mapSnapshotRow(row);
      return {
        ...snap,
        videos: this.getSnapshotVideos(snap.id),
      };
    });

    return {
      format: 'social-views-analyzer-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      folders,
      accounts,
      snapshots,
      annotations: this.listVideoAnnotations(),
      aiAnalyses: this.listAiAnalyses(),
    };
  }

  public importBackup(payload: BackupPayload): BackupRestoreSummary {
    if (
      payload.format !== 'social-views-analyzer-backup' ||
      payload.version !== 1
    ) {
      throw new Error('Непідтримуваний формат резервної копії.');
    }

    const folderIds = new Set<number>();
    for (const folder of payload.folders) {
      if (!Number.isInteger(folder.id) || folder.id < 1 || folderIds.has(folder.id)) {
        throw new Error('Некоректний або дубльований ID папки у резервній копії.');
      }
      if (folder.name.trim().length === 0 || !isValidFolderColor(folder.color)) {
        throw new Error('Некоректні дані папки у резервній копії.');
      }
      folderIds.add(folder.id);
    }

    const accountIds = new Set<number>();
    for (const account of payload.accounts) {
      if (!Number.isInteger(account.id) || account.id < 1 || accountIds.has(account.id)) {
        throw new Error('Некоректний або дубльований ID сторінки у резервній копії.');
      }
      if (
        account.name.trim().length === 0 ||
        account.url.trim().length === 0 ||
        !isValidPlatform(account.platform)
      ) {
        throw new Error('Некоректні дані сторінки у резервній копії.');
      }
      if (account.folderId !== null && !folderIds.has(account.folderId)) {
        throw new Error('У резервній копії знайдено посилання на неіснуючу папку.');
      }
      accountIds.add(account.id);
    }

    const snapshotIds = new Set<number>();
    let videosCount = 0;
    for (const snap of payload.snapshots) {
      if (!Number.isInteger(snap.id) || snap.id < 1 || snapshotIds.has(snap.id)) {
        throw new Error('Некоректний або дубльований ID підрахунку у резервній копії.');
      }
      if (!accountIds.has(snap.accountId) || !isValidSnapshotSource(snap.source)) {
        throw new Error('Некоректні дані підрахунку у резервній копії.');
      }
      snapshotIds.add(snap.id);
      for (const vid of snap.videos) {
        if (typeof vid.views !== 'number' || !Number.isFinite(vid.views) || vid.views < 0) {
          throw new Error('Некоректна кількість переглядів відео у резервній копії.');
        }
        videosCount += 1;
      }
    }

    const annotations = payload.annotations ?? [];
    for (const ann of annotations) {
      if (
        !accountIds.has(ann.accountId) ||
        typeof ann.videoKey !== 'string' ||
        ann.videoKey.trim().length === 0
      ) {
        throw new Error('Некоректні нотатки відео у резервній копії.');
      }
    }

    const aiAnalyses = payload.aiAnalyses ?? [];

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.exec('DELETE FROM ai_analyses;');
      this.db.exec('DELETE FROM video_annotations;');
      this.db.exec('DELETE FROM videos;');
      this.db.exec('DELETE FROM snapshots;');
      this.db.exec('DELETE FROM accounts;');
      this.db.exec('DELETE FROM folders;');

      const insertFolderStmt = this.db.prepare(`
        INSERT INTO folders (id, name, color, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const folder of payload.folders) {
        insertFolderStmt.run(
          folder.id,
          folder.name.trim(),
          folder.color,
          folder.createdAt,
          folder.updatedAt,
        );
      }

      const insertAccountStmt = this.db.prepare(`
        INSERT INTO accounts (id, name, platform, url, folder_id, project_name, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const account of payload.accounts) {
        insertAccountStmt.run(
          account.id,
          account.name.trim(),
          account.platform,
          account.url.trim(),
          account.folderId,
          normalizeProjectName(account.projectName),
          account.createdAt,
          account.updatedAt,
        );
      }

      const insertSnapshotStmt = this.db.prepare(`
        INSERT INTO snapshots (
          id, account_id, source, total_views, video_count, average_views,
          top_video_views, top_video_title, top_video_url, scanned_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertVideoStmt = this.db.prepare(`
        INSERT INTO videos (
          snapshot_id, position, external_id, title, url, views, is_pinned, published_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const snap of payload.snapshots) {
        insertSnapshotStmt.run(
          snap.id,
          snap.accountId,
          snap.source,
          Math.round(snap.totalViews),
          Math.round(snap.videoCount),
          Math.round(snap.averageViews),
          snap.topVideo ? Math.round(snap.topVideo.views) : null,
          snap.topVideo?.title ?? null,
          snap.topVideo?.url ?? null,
          snap.scannedAt,
        );

        for (let idx = 0; idx < snap.videos.length; idx += 1) {
          const vid = snap.videos[idx];
          if (!vid) {
            continue;
          }
          insertVideoStmt.run(
            snap.id,
            Number.isInteger(vid.position) ? vid.position : idx,
            vid.externalId ?? null,
            vid.title ?? null,
            vid.url ?? null,
            Math.round(vid.views),
            vid.isPinned ? 1 : 0,
            vid.publishedAt ?? null,
          );
        }
      }

      const insertAnnotationStmt = this.db.prepare(`
        INSERT INTO video_annotations (
          account_id, video_key, tags_json, note, is_favorite, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const ann of annotations) {
        insertAnnotationStmt.run(
          ann.accountId,
          ann.videoKey.trim(),
          JSON.stringify(normalizeTags(ann.tags)),
          ann.note.trim().slice(0, 500),
          ann.isFavorite ? 1 : 0,
          ann.updatedAt,
        );
      }

      const insertAiStmt = this.db.prepare(`
        INSERT INTO ai_analyses (
          cache_key, kind, model_used, fallback_used,
          attempted_models_json, video_count, result_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const aiItem of aiAnalyses) {
        insertAiStmt.run(
          aiItem.cacheKey,
          aiItem.kind,
          aiItem.modelUsed,
          aiItem.fallbackUsed ? 1 : 0,
          JSON.stringify(aiItem.attemptedModels ?? []),
          Math.round(aiItem.videoCount),
          JSON.stringify(aiItem.result),
          aiItem.createdAt,
        );
      }

      this.db.exec('COMMIT;');
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }

    return {
      foldersCount: payload.folders.length,
      accountsCount: payload.accounts.length,
      snapshotsCount: payload.snapshots.length,
      videosCount,
    };
  }

  public listVideoAnnotations(accountId?: number): VideoAnnotationRecord[] {
    if (accountId !== undefined) {
      const stmt = this.db.prepare(`
        SELECT account_id, video_key, tags_json, note, is_favorite, updated_at
        FROM video_annotations
        WHERE account_id = ?
        ORDER BY updated_at DESC
      `);
      const rows = stmt.all(accountId) as unknown as VideoAnnotationRow[];
      return rows.map(mapAnnotationRow);
    }

    const stmt = this.db.prepare(`
      SELECT account_id, video_key, tags_json, note, is_favorite, updated_at
      FROM video_annotations
      ORDER BY account_id ASC, updated_at DESC
    `);
    const rows = stmt.all() as unknown as VideoAnnotationRow[];
    return rows.map(mapAnnotationRow);
  }

  public upsertVideoAnnotation(
    input: UpsertVideoAnnotationInput,
  ): VideoAnnotationRecord {
    const account = this.getAccountById(input.accountId);
    if (account === null) {
      throw new Error(`Account with id ${String(input.accountId)} does not exist.`);
    }

    const videoKey = input.videoKey.trim();
    if (videoKey.length === 0) {
      throw new Error('Video key must not be empty.');
    }

    const tags = normalizeTags(input.tags);
    const note = input.note.trim().slice(0, 500);
    const isFavorite = input.isFavorite === true;
    const now = new Date().toISOString();

    if (tags.length === 0 && note.length === 0 && !isFavorite) {
      this.db
        .prepare('DELETE FROM video_annotations WHERE account_id = ? AND video_key = ?')
        .run(input.accountId, videoKey);
      return {
        accountId: input.accountId,
        videoKey,
        tags: [],
        note: '',
        isFavorite: false,
        updatedAt: now,
      };
    }

    this.db
      .prepare(`
        INSERT INTO video_annotations (
          account_id, video_key, tags_json, note, is_favorite, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(account_id, video_key) DO UPDATE SET
          tags_json = excluded.tags_json,
          note = excluded.note,
          is_favorite = excluded.is_favorite,
          updated_at = excluded.updated_at
      `)
      .run(
        input.accountId,
        videoKey,
        JSON.stringify(tags),
        note,
        isFavorite ? 1 : 0,
        now,
      );

    return {
      accountId: input.accountId,
      videoKey,
      tags,
      note,
      isFavorite,
      updatedAt: now,
    };
  }

  public getContentAnalyzerReport(options?: {
    from?: string;
    to?: string;
    folderId?: number | 'unassigned';
    accountId?: number;
    platform?: Platform;
  }): ContentAnalyzerResponse {
    const range = normalizeDateRange(options?.from, options?.to);
    const isPeriodFiltered = range.from !== null || range.to !== null;

    const allAccounts = this.listAccounts();
    const scopedAccounts = allAccounts.filter((acc) => {
      if (options?.folderId === 'unassigned') {
        if (acc.folderId !== null) {
          return false;
        }
      } else if (typeof options?.folderId === 'number') {
        if (acc.folderId !== options.folderId) {
          return false;
        }
      }
      if (options?.accountId !== undefined && acc.id !== options.accountId) {
        return false;
      }
      if (options?.platform !== undefined && acc.platform !== options.platform) {
        return false;
      }
      return true;
    });

    let undatedVideoCount = 0;
    const accountSets: AccountVideoSetInput[] = [];

    if (scopedAccounts.length > 0) {
      const latestSnapshotRows = this.db
        .prepare(`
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
          FROM (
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
              scanned_at,
              ROW_NUMBER() OVER (PARTITION BY account_id ORDER BY scanned_at DESC, id DESC) AS rn
            FROM snapshots
          )
          WHERE rn = 1
        `)
        .all() as unknown as SnapshotRow[];

      const latestSnapshotByAccount = new Map<number, SnapshotRecord>();
      for (const row of latestSnapshotRows) {
        const snap = mapSnapshotRow(row);
        latestSnapshotByAccount.set(snap.accountId, snap);
      }

      const scopedSnapIds: number[] = [];
      for (const account of scopedAccounts) {
        const latest = latestSnapshotByAccount.get(account.id);
        if (latest) {
          scopedSnapIds.push(latest.id);
        }
      }

      const videosBySnapshot = this.getVideosBySnapshotIds(scopedSnapIds);

      for (const account of scopedAccounts) {
        const latest = latestSnapshotByAccount.get(account.id);
        if (!latest) {
          continue;
        }
        const rawVideos = videosBySnapshot.get(latest.id) ?? [];
        if (!isPeriodFiltered) {
          accountSets.push({ account, videos: rawVideos });
          continue;
        }

        const filteredVideos = rawVideos.filter((video) => {
          const calDate = extractIsoCalendarDate(video.publishedAt);
          if (calDate === null) {
            undatedVideoCount += 1;
            return false;
          }
          if (range.from !== null && calDate < range.from) {
            return false;
          }
          if (range.to !== null && calDate > range.to) {
            return false;
          }
          return true;
        });
        accountSets.push({ account, videos: filteredVideos });
      }
    }

    const annotations = this.listVideoAnnotations();
    const annotationMap = new Map<string, VideoAnnotationRecord>();
    for (const ann of annotations) {
      annotationMap.set(buildAnnotationLookupKey(ann.accountId, ann.videoKey), ann);
    }

    const report = analyzeAccountVideoSets(accountSets, annotationMap, undatedVideoCount);
    const reviewedRows = this.db
      .prepare(`SELECT cache_key FROM ai_analyses WHERE kind = 'video'`)
      .all() as unknown as Array<{ cache_key: string }>;
    const reviewedKeys = new Set(reviewedRows.map((row) => row.cache_key));

    for (const item of report.items) {
      item.hasAiReview = reviewedKeys.has(
        `video:${String(item.accountId)}:${item.videoKey}`,
      );
    }
    for (const group of report.crossPosts ?? []) {
      for (const entry of group.entries) {
        entry.hasAiReview = reviewedKeys.has(
          `video:${String(entry.accountId)}:${entry.videoKey}`,
        );
      }
    }

    return report;
  }

  public getAiAnalysis<T>(cacheKey: string): StoredAiAnalysis<T> | null {
    const stmt = this.db.prepare(`
      SELECT
        cache_key,
        kind,
        model_used,
        fallback_used,
        attempted_models_json,
        video_count,
        result_json,
        created_at
      FROM ai_analyses
      WHERE cache_key = ?
    `);
    const row = stmt.get(cacheKey) as
      | {
          cache_key: string;
          kind: string;
          model_used: string;
          fallback_used: number;
          attempted_models_json: string;
          video_count: number;
          result_json: string;
          created_at: string;
        }
      | undefined;

    if (!row) {
      return null;
    }

    let attemptedModels: string[] = [];
    try {
      const parsed: unknown = JSON.parse(row.attempted_models_json);
      if (Array.isArray(parsed)) {
        attemptedModels = parsed.filter((m): m is string => typeof m === 'string');
      }
    } catch {
      attemptedModels = [];
    }

    const result = JSON.parse(row.result_json) as T;
    return {
      cacheKey: row.cache_key,
      kind: row.kind === 'video' ? 'video' : 'scope',
      modelUsed: row.model_used,
      fallbackUsed: Number(row.fallback_used) === 1,
      attemptedModels,
      videoCount: Number(row.video_count),
      result,
      createdAt: row.created_at,
    };
  }

  public saveAiAnalysis<T>(record: StoredAiAnalysis<T>): StoredAiAnalysis<T> {
    this.db
      .prepare(`
        INSERT INTO ai_analyses (
          cache_key, kind, model_used, fallback_used,
          attempted_models_json, video_count, result_json, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          kind = excluded.kind,
          model_used = excluded.model_used,
          fallback_used = excluded.fallback_used,
          attempted_models_json = excluded.attempted_models_json,
          video_count = excluded.video_count,
          result_json = excluded.result_json,
          created_at = excluded.created_at
      `)
      .run(
        record.cacheKey,
        record.kind,
        record.modelUsed,
        record.fallbackUsed ? 1 : 0,
        JSON.stringify(record.attemptedModels),
        Math.round(record.videoCount),
        JSON.stringify(record.result),
        record.createdAt,
      );

    return record;
  }

  public listAiAnalyses(): StoredAiAnalysis<unknown>[] {
    const stmt = this.db.prepare(`
      SELECT
        cache_key,
        kind,
        model_used,
        fallback_used,
        attempted_models_json,
        video_count,
        result_json,
        created_at
      FROM ai_analyses
      ORDER BY created_at DESC
    `);
    const rows = stmt.all() as unknown as Array<{
      cache_key: string;
      kind: string;
      model_used: string;
      fallback_used: number;
      attempted_models_json: string;
      video_count: number;
      result_json: string;
      created_at: string;
    }>;

    return rows.map((row) => {
      let attemptedModels: string[] = [];
      try {
        const parsed: unknown = JSON.parse(row.attempted_models_json);
        if (Array.isArray(parsed)) {
          attemptedModels = parsed.filter((m): m is string => typeof m === 'string');
        }
      } catch {
        attemptedModels = [];
      }
      return {
        cacheKey: row.cache_key,
        kind: row.kind === 'video' ? 'video' : 'scope',
        modelUsed: row.model_used,
        fallbackUsed: Number(row.fallback_used) === 1,
        attemptedModels,
        videoCount: Number(row.video_count),
        result: JSON.parse(row.result_json) as unknown,
        createdAt: row.created_at,
      };
    });
  }
}
