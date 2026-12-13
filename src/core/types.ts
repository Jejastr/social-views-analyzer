export const PLATFORMS = ['tiktok', 'youtube', 'instagram', 'facebook'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const SNAPSHOT_SOURCES = ['auto', 'fallback', 'manual'] as const;
export type SnapshotSource = (typeof SNAPSHOT_SOURCES)[number];

export const FOLDER_COLORS = [
  'blue',
  'teal',
  'violet',
  'orange',
  'red',
  'green',
  'gray',
] as const;
export type FolderColor = (typeof FOLDER_COLORS)[number];

export interface Folder {
  id: number;
  name: string;
  color: FolderColor;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFolderInput {
  name: string;
  color?: FolderColor;
}

export interface UpdateFolderInput {
  name?: string;
  color?: FolderColor;
}

export interface FolderSummary {
  folder: Folder;
  accountCount: number;
  totalViews: number;
  videoCount: number;
}

export interface VideoEntry {
  externalId?: string;
  title?: string;
  url?: string;
  views: number;
  isPinned?: boolean;
  publishedAt?: string;
}

export interface TopVideoSummary {
  views: number;
  title: string | null;
  url: string | null;
}

export interface MetricsSummary {
  totalViews: number;
  videoCount: number;
  averageViews: number;
  topVideo: TopVideoSummary | null;
}

export interface MetricsDiff {
  totalViewsDelta: number;
  videoCountDelta: number;
  averageViewsDelta: number;
}

export interface Account {
  id: number;
  name: string;
  platform: Platform;
  url: string;
  folderId: number | null;
  projectName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAccountInput {
  name: string;
  platform?: Platform;
  url: string;
  folderId?: number | null;
  projectName?: string | null;
}

export interface UpdateAccountInput {
  name?: string;
  platform?: Platform;
  url?: string;
  folderId?: number | null;
  projectName?: string | null;
}

export interface StoredVideoRecord {
  id: number;
  snapshotId: number;
  position: number;
  externalId: string | null;
  title: string | null;
  url: string | null;
  views: number;
  isPinned: boolean;
  publishedAt: string | null;
}

export interface SnapshotRecord {
  id: number;
  accountId: number;
  source: SnapshotSource;
  totalViews: number;
  videoCount: number;
  averageViews: number;
  topVideo: TopVideoSummary | null;
  scannedAt: string;
}

export interface CreateSnapshotInput {
  accountId: number;
  source: SnapshotSource;
  videos: readonly VideoEntry[];
  scannedAt?: string;
}

export interface AccountOverview {
  account: Account;
  latestSnapshot: SnapshotRecord | null;
  previousSnapshot: SnapshotRecord | null;
  diff: MetricsDiff | null;
}

export interface DashboardDateRange {
  from?: string;
  to?: string;
}

export interface DashboardPeriodMeta {
  from: string | null;
  to: string | null;
  undatedVideoCount: number;
}

export interface DashboardSummary {
  accounts: AccountOverview[];
  folders: FolderSummary[];
  totalAccounts: number;
  globalTotalViews: number;
  globalVideoCount: number;
  globalAverageViews: number;
  periodFilter?: DashboardPeriodMeta;
}

export interface BackupSnapshotEntry extends SnapshotRecord {
  videos: StoredVideoRecord[];
}

export interface BackupPayload {
  format: 'social-views-analyzer-backup';
  version: 1;
  exportedAt: string;
  folders: Folder[];
  accounts: Account[];
  snapshots: BackupSnapshotEntry[];
}

export interface BackupRestoreSummary {
  foldersCount: number;
  accountsCount: number;
  snapshotsCount: number;
  videosCount: number;
}
