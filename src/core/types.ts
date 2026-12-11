export const PLATFORMS = ['tiktok', 'youtube', 'instagram', 'facebook'] as const;
export type Platform = (typeof PLATFORMS)[number];

export const SNAPSHOT_SOURCES = ['auto', 'fallback', 'manual'] as const;
export type SnapshotSource = (typeof SNAPSHOT_SOURCES)[number];

export interface VideoEntry {
  externalId?: string;
  title?: string;
  url?: string;
  views: number;
  isPinned?: boolean;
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
  createdAt: string;
  updatedAt: string;
}

export interface CreateAccountInput {
  name: string;
  platform?: Platform;
  url: string;
}

export interface UpdateAccountInput {
  name?: string;
  platform?: Platform;
  url?: string;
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

export interface DashboardSummary {
  accounts: AccountOverview[];
  totalAccounts: number;
  globalTotalViews: number;
  globalVideoCount: number;
  globalAverageViews: number;
}
