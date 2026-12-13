export type Platform = 'tiktok' | 'youtube' | 'instagram' | 'facebook';
export type SnapshotSource = 'auto' | 'fallback' | 'manual';
export type AdapterProvider = 'youtube-api' | 'yt-dlp' | 'meta-graph-api';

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

export interface FolderSummary {
  folder: Folder;
  accountCount: number;
  totalViews: number;
  videoCount: number;
}

export interface TopVideoSummary {
  views: number;
  title: string | null;
  url: string | null;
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

export interface AutoScanResponse {
  snapshot: SnapshotRecord;
  provider: AdapterProvider;
  warnings: string[];
}

export interface FallbackScanResponse {
  snapshot: SnapshotRecord;
  ignoredHeaderStats: number;
}

export interface ApiErrorDetail {
  code: string;
  platform?: Platform;
  userMessageUk: string;
  fallbackRecommended?: boolean;
}

export interface YtDlpToolStatus {
  installed: boolean;
  version: string | null;
}

export interface ImportedVideoPayloadItem {
  title?: string;
  url?: string;
  views: number;
  isPinned?: boolean;
  publishedAt?: string;
}

export interface ImportedScanResponse {
  snapshot: SnapshotRecord;
}

export interface MetaSettingsView {
  hasYoutubeApiKey: boolean;
  hasToken: boolean;
  instagramBusinessAccountId: string;
  facebookPageId: string;
}
