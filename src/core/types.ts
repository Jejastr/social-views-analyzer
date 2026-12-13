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
  annotations?: VideoAnnotationRecord[];
  aiAnalyses?: StoredAiAnalysis<unknown>[];
}

export interface BackupRestoreSummary {
  foldersCount: number;
  accountsCount: number;
  snapshotsCount: number;
  videosCount: number;
}

export type VideoPerformanceTier = 'hit' | 'normal' | 'underperform';

export interface VideoAnnotationRecord {
  accountId: number;
  videoKey: string;
  tags: string[];
  note: string;
  isFavorite: boolean;
  updatedAt: string;
}

export interface UpsertVideoAnnotationInput {
  accountId: number;
  videoKey: string;
  tags: readonly string[];
  note: string;
  isFavorite: boolean;
}

export interface AnalyzedVideoItem {
  videoKey: string;
  accountId: number;
  accountName: string;
  platform: Platform;
  folderId: number | null;
  projectName: string | null;
  title: string | null;
  url: string | null;
  views: number;
  publishedAt: string | null;
  isPinned: boolean;
  channelMedianViews: number;
  outlierScore: number;
  tier: VideoPerformanceTier;
  titleWordCount: number;
  tags: string[];
  note: string;
  isFavorite: boolean;
  hasAiReview?: boolean;
}

export interface TagPerformanceStat {
  tag: string;
  videoCount: number;
  medianViews: number;
  averageViews: number;
  averageOutlierScore: number;
  hitCount: number;
  hitRatePercent: number;
}

export interface TitleLengthBucketStat {
  bucket: 'short' | 'medium' | 'long';
  labelUk: string;
  videoCount: number;
  medianViews: number;
  averageOutlierScore: number;
  hitRatePercent: number;
}

export interface ContentAnalyzerSummary {
  totalVideos: number;
  hitCount: number;
  normalCount: number;
  underperformCount: number;
  favoriteCount: number;
  annotatedCount: number;
  medianViews: number;
  topOutlier: {
    title: string | null;
    url: string | null;
    views: number;
    outlierScore: number;
    accountName: string;
    platform: Platform;
  } | null;
}

export interface CrossPostPlatformEntry {
  accountId: number;
  accountName: string;
  platform: Platform;
  videoKey: string;
  url: string | null;
  views: number;
  outlierScore: number;
  hasAiReview?: boolean;
}

export interface CrossPostComparisonItem {
  title: string;
  bestPlatform: Platform;
  bestViews: number;
  worstViews: number;
  gapMultiplier: number | null;
  entries: CrossPostPlatformEntry[];
}

export interface ContentAnalyzerResponse {
  items: AnalyzedVideoItem[];
  summary: ContentAnalyzerSummary;
  tagStats: TagPerformanceStat[];
  titleLengthStats: TitleLengthBucketStat[];
  availableTags: string[];
  autoInsights: AutoInsightItem[];
  crossPosts?: CrossPostComparisonItem[];
  undatedVideoCount: number;
}

export const GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-neon',
] as const;
export type GeminiModelId = (typeof GEMINI_MODELS)[number];

export interface AutoInsightItem {
  id: string;
  kind: 'positive' | 'info' | 'warning';
  title: string;
  detail: string;
}

export interface ScopeAiSummaryResult {
  verdict: string;
  whatWorks: Array<{ pattern: string; evidence: string }>;
  whatFails: Array<{ issue: string; evidence: string }>;
  nextIdeas: Array<{ title: string; why: string }>;
  actionPlan: string[];
  reviewedVideosCount?: number;
  reviewedHitsCount?: number;
  reviewedUnderperformCount?: number;
}

export interface VideoAiReviewResult {
  coreTopic?: string;
  hookFirst3Sec: string;
  baitTrigger: string;
  retentionNotes: string;
  weakSpot: string;
  howToRepeat: string;
  suggestedTags: string[];
}

export interface ViralPlaybookResult {
  formulaSummary: string;
  editingChecklist: string[];
  viralQuestions: Array<{ question: string; why: string }>;
  titleTemplates: Array<{ template: string; example: string }>;
  subtitleTips: string[];
  improvements: Array<{ area: string; action: string }>;
  analyzedHitsCount?: number;
}

export interface ReviewedVideoDigest {
  accountId: number;
  videoKey: string;
  title: string | null;
  platform: Platform;
  accountName: string;
  views: number;
  outlierScore: number;
  tier: VideoPerformanceTier;
  review: VideoAiReviewResult;
}

export interface StoredAiAnalysis<T> {
  cacheKey: string;
  kind: 'scope' | 'video';
  modelUsed: string;
  fallbackUsed: boolean;
  attemptedModels: string[];
  videoCount: number;
  result: T;
  createdAt: string;
}
