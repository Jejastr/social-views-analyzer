export type Platform = 'tiktok' | 'youtube' | 'instagram' | 'facebook';
export type SnapshotSource = 'auto' | 'fallback' | 'manual';
export type AdapterProvider = 'youtube-api' | 'yt-dlp' | 'meta-graph-api';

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
}

export interface AccountOverview {
  account: Account;
  latestSnapshot: SnapshotRecord | null;
  previousSnapshot: SnapshotRecord | null;
  diff: MetricsDiff | null;
}

export interface DashboardSummary {
  accounts: AccountOverview[];
  totalAccounts: number;
  globalTotalViews: number;
  globalVideoCount: number;
  globalAverageViews: number;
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
