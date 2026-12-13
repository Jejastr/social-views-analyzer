import type {
  Account,
  ApiErrorDetail,
  AutoScanResponse,
  BackupPayload,
  BackupRestoreSummary,
  ContentAnalyzerResponse,
  DashboardDateRange,
  DashboardSummary,
  FallbackScanResponse,
  Folder,
  FolderColor,
  GeminiModelId,
  ImportedScanResponse,
  ImportedVideoPayloadItem,
  MetaSettingsView,
  Platform,
  ScopeAiSummaryResult,
  SnapshotRecord,
  StoredAiAnalysis,
  StoredVideoRecord,
  SystemInfoResponse,
  UpsertVideoAnnotationInput,
  VideoAiReviewResult,
  VideoAnnotationRecord,
  ViralPlaybookResult,
  YtDlpToolStatus,
} from './types';

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly userMessageUk: string;
  public readonly fallbackRecommended: boolean;
  public readonly platform?: Platform;

  public constructor(status: number, detail: ApiErrorDetail) {
    super(detail.userMessageUk);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = detail.code;
    this.userMessageUk = detail.userMessageUk;
    this.fallbackRecommended = detail.fallbackRecommended === true;
    if (detail.platform !== undefined) {
      this.platform = detail.platform;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiRequestError(0, {
      code: 'NETWORK_ERROR',
      userMessageUk:
        'Програму на комп’ютері зараз зупинено. Відкрийте її через ярлик «Аналіз переглядів» на робочому столі.',
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const rawError = isRecord(payload) && isRecord(payload.error) ? payload.error : null;
    const code = typeof rawError?.code === 'string' ? rawError.code : 'HTTP_ERROR';
    const userMessageUk =
      typeof rawError?.userMessageUk === 'string'
        ? rawError.userMessageUk
        : `Помилка запиту (${String(response.status)}).`;
    const fallbackRecommended = rawError?.fallbackRecommended === true;
    const platform =
      rawError?.platform === 'tiktok' ||
      rawError?.platform === 'youtube' ||
      rawError?.platform === 'instagram' ||
      rawError?.platform === 'facebook'
        ? rawError.platform
        : undefined;

    throw new ApiRequestError(response.status, {
      code,
      userMessageUk,
      fallbackRecommended,
      ...(platform !== undefined ? { platform } : {}),
    });
  }

  return payload as T;
}

export function fetchDashboard(params?: DashboardDateRange): Promise<DashboardSummary> {
  const searchParams = new URLSearchParams();
  if (params?.from) {
    searchParams.set('from', params.from);
  }
  if (params?.to) {
    searchParams.set('to', params.to);
  }
  const query = searchParams.toString();
  return requestJson<DashboardSummary>(query ? `/api/dashboard?${query}` : '/api/dashboard');
}

export function createFolder(input: {
  name: string;
  color?: FolderColor;
}): Promise<Folder> {
  return requestJson<Folder>('/api/folders', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateFolder(
  id: number,
  input: { name?: string; color?: FolderColor },
): Promise<Folder> {
  return requestJson<Folder>(`/api/folders/${String(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteFolder(id: number): Promise<void> {
  return requestJson<void>(`/api/folders/${String(id)}`, {
    method: 'DELETE',
  });
}

export function createAccount(input: {
  name: string;
  url: string;
  platform?: Platform;
  folderId?: number | null;
  projectName?: string | null;
}): Promise<Account> {
  return requestJson<Account>('/api/accounts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateAccount(
  id: number,
  input: {
    name?: string;
    url?: string;
    platform?: Platform;
    folderId?: number | null;
    projectName?: string | null;
  },
): Promise<Account> {
  return requestJson<Account>(`/api/accounts/${String(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteAccount(id: number): Promise<void> {
  return requestJson<void>(`/api/accounts/${String(id)}`, {
    method: 'DELETE',
  });
}

export function scanAccountAuto(accountId: number): Promise<AutoScanResponse> {
  return requestJson<AutoScanResponse>(`/api/accounts/${String(accountId)}/scan/auto`, {
    method: 'POST',
  });
}

export function scanAccountFallback(
  accountId: number,
  input: { rawText: string; excludePinned?: boolean },
): Promise<FallbackScanResponse> {
  return requestJson<FallbackScanResponse>(
    `/api/accounts/${String(accountId)}/scan/fallback`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function fetchAccountSnapshots(accountId: number): Promise<SnapshotRecord[]> {
  return requestJson<SnapshotRecord[]>(`/api/accounts/${String(accountId)}/snapshots`);
}

export function fetchSnapshotVideos(snapshotId: number): Promise<StoredVideoRecord[]> {
  return requestJson<StoredVideoRecord[]>(`/api/snapshots/${String(snapshotId)}/videos`);
}

export function deleteSnapshot(snapshotId: number): Promise<void> {
  return requestJson<void>(`/api/snapshots/${String(snapshotId)}`, {
    method: 'DELETE',
  });
}

export function fetchYtDlpStatus(): Promise<YtDlpToolStatus> {
  return requestJson<YtDlpToolStatus>('/api/tools/yt-dlp');
}

export function installYtDlpTool(): Promise<YtDlpToolStatus> {
  return requestJson<YtDlpToolStatus>('/api/tools/yt-dlp/install', {
    method: 'POST',
  });
}

export function scanAccountImported(
  accountId: number,
  videos: readonly ImportedVideoPayloadItem[],
): Promise<ImportedScanResponse> {
  return requestJson<ImportedScanResponse>(
    `/api/accounts/${String(accountId)}/scan/imported`,
    {
      method: 'POST',
      body: JSON.stringify({ videos }),
    },
  );
}

export function fetchMetaSettings(): Promise<MetaSettingsView> {
  return requestJson<MetaSettingsView>('/api/settings/meta');
}

export function saveMetaSettings(input: {
  youtubeApiKey?: string;
  clearYoutubeApiKey?: boolean;
  metaAccessToken?: string;
  clearToken?: boolean;
  instagramBusinessAccountId?: string;
  facebookPageId?: string;
  geminiApiKey?: string;
  clearGeminiApiKey?: boolean;
  geminiModel?: GeminiModelId;
}): Promise<MetaSettingsView> {
  return requestJson<MetaSettingsView>('/api/settings/meta', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function exportBackupData(): Promise<BackupPayload> {
  return requestJson<BackupPayload>('/api/backup/export');
}

export function restoreBackupData(
  payload: BackupPayload,
): Promise<BackupRestoreSummary> {
  return requestJson<BackupRestoreSummary>('/api/backup/restore', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchSystemInfo(): Promise<SystemInfoResponse> {
  return requestJson<SystemInfoResponse>('/api/system/info');
}

export async function downloadPortableZip(
  includeEnv: boolean,
): Promise<{ filename: string; sizeBytes: number }> {
  const response = await fetch('/api/backup/portable', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ includeEnv }),
  });

  if (!response.ok) {
    let errorDetail: ApiErrorDetail = {
      code: 'HTTP_ERROR',
      userMessageUk: 'Не вдалося зібрати переносний архів. Спробуйте ще раз.',
    };
    try {
      const parsed = (await response.json()) as { error?: ApiErrorDetail };
      if (parsed.error && typeof parsed.error.userMessageUk === 'string') {
        errorDetail = parsed.error;
      }
    } catch {
      // Ignore invalid error JSON
    }
    throw new ApiRequestError(response.status, errorDetail);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const todayIso = new Date().toISOString().slice(0, 10);
  const filename = match?.[1] ?? `SocialViewsAnalyzer-Portable-${todayIso}.zip`;

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

  return { filename, sizeBytes: blob.size };
}

export function fetchContentAnalyzer(
  params?: {
    from?: string;
    to?: string;
    folderId?: number | 'unassigned';
    accountId?: number;
    platform?: Platform;
  },
  signal?: AbortSignal,
): Promise<ContentAnalyzerResponse> {
  const searchParams = new URLSearchParams();
  if (params?.from) {
    searchParams.set('from', params.from);
  }
  if (params?.to) {
    searchParams.set('to', params.to);
  }
  if (params?.folderId !== undefined) {
    searchParams.set('folderId', String(params.folderId));
  }
  if (params?.accountId !== undefined) {
    searchParams.set('accountId', String(params.accountId));
  }
  if (params?.platform) {
    searchParams.set('platform', params.platform);
  }
  const query = searchParams.toString();
  return requestJson<ContentAnalyzerResponse>(
    query ? `/api/analyzer?${query}` : '/api/analyzer',
    signal ? { signal } : undefined,
  );
}

export function saveVideoAnnotation(
  input: UpsertVideoAnnotationInput,
): Promise<VideoAnnotationRecord> {
  return requestJson<VideoAnnotationRecord>('/api/analyzer/annotations', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export interface ScopeAiStatusResponse {
  hasGeminiApiKey: boolean;
  configuredModel: GeminiModelId;
  analysis: StoredAiAnalysis<ScopeAiSummaryResult> | null;
}

export interface VideoAiStatusResponse {
  hasGeminiApiKey: boolean;
  configuredModel: GeminiModelId;
  analysis: StoredAiAnalysis<VideoAiReviewResult> | null;
}

export function fetchScopeAiSummary(
  cacheKey: string,
): Promise<ScopeAiStatusResponse> {
  const query = new URLSearchParams({ cacheKey }).toString();
  return requestJson<ScopeAiStatusResponse>(`/api/analyzer/ai/scope?${query}`);
}

export function generateScopeAiSummary(input: {
  cacheKey: string;
  scopeTitle: string;
  from?: string;
  to?: string;
  folderId?: number | 'unassigned';
  accountId?: number;
  platform?: Platform;
  forceRefresh?: boolean;
}): Promise<{ analysis: StoredAiAnalysis<ScopeAiSummaryResult>; cached: boolean }> {
  return requestJson<{ analysis: StoredAiAnalysis<ScopeAiSummaryResult>; cached: boolean }>(
    '/api/analyzer/ai/scope',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function fetchVideoAiReview(
  accountId: number,
  videoKey: string,
): Promise<VideoAiStatusResponse> {
  const query = new URLSearchParams({
    accountId: String(accountId),
    videoKey,
  }).toString();
  return requestJson<VideoAiStatusResponse>(`/api/analyzer/ai/video?${query}`);
}

export function generateVideoAiReview(input: {
  accountId: number;
  videoKey: string;
  forceRefresh?: boolean;
}): Promise<{ analysis: StoredAiAnalysis<VideoAiReviewResult>; cached: boolean }> {
  return requestJson<{ analysis: StoredAiAnalysis<VideoAiReviewResult>; cached: boolean }>(
    '/api/analyzer/ai/video',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export interface ViralPlaybookStatusResponse {
  hasGeminiApiKey: boolean;
  configuredModel: GeminiModelId;
  analysis: StoredAiAnalysis<ViralPlaybookResult> | null;
}

export function fetchViralPlaybook(
  cacheKey: string,
): Promise<ViralPlaybookStatusResponse> {
  const query = new URLSearchParams({ cacheKey }).toString();
  return requestJson<ViralPlaybookStatusResponse>(`/api/analyzer/ai/viral?${query}`);
}

export function generateViralPlaybook(input: {
  cacheKey: string;
  scopeTitle: string;
  from?: string;
  to?: string;
  folderId?: number | 'unassigned';
  accountId?: number;
  platform?: Platform;
  forceRefresh?: boolean;
}): Promise<{ analysis: StoredAiAnalysis<ViralPlaybookResult>; cached: boolean }> {
  return requestJson<{ analysis: StoredAiAnalysis<ViralPlaybookResult>; cached: boolean }>(
    '/api/analyzer/ai/viral',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}
