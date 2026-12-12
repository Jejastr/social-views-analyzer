import { describe, expect, it } from 'vitest';

import type {
  AccountOverview,
  Folder,
  SnapshotRecord,
  StoredVideoRecord,
} from '../web/src/types.js';
import { computeGrowthChartGeometry } from '../web/src/utils/chart.js';
import {
  buildAccountsCsv,
  buildSummaryClipboardText,
  buildVideosCsv,
  escapeCsvCell,
  sanitizeExportFilename,
} from '../web/src/utils/export.js';
import {
  collectDistinctProjectNames,
  groupAndSortAccounts,
} from '../web/src/utils/projects.js';

function makeOverview(params: {
  id: number;
  name: string;
  platform: 'youtube' | 'tiktok' | 'instagram' | 'facebook';
  projectName?: string | null;
  folderId?: number | null;
  totalViews?: number;
  videoCount?: number;
  delta?: number;
  scannedAt?: string;
}): AccountOverview {
  const totalViews = params.totalViews;
  const videoCount = params.videoCount ?? 10;
  const scannedAt = params.scannedAt ?? '2026-12-12T10:00:00.000Z';

  const latestSnapshot: SnapshotRecord | null =
    totalViews !== undefined
      ? {
          id: params.id * 100,
          accountId: params.id,
          source: 'auto',
          totalViews,
          videoCount,
          averageViews: videoCount > 0 ? Math.round(totalViews / videoCount) : 0,
          topVideo: { views: totalViews, title: 'Top', url: null },
          scannedAt,
        }
      : null;

  return {
    account: {
      id: params.id,
      name: params.name,
      platform: params.platform,
      url: `https://${params.platform}.com/@acc_${String(params.id)}`,
      folderId: params.folderId ?? null,
      projectName: params.projectName ?? null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: scannedAt,
    },
    latestSnapshot,
    previousSnapshot: null,
    diff:
      params.delta !== undefined
        ? {
            totalViewsDelta: params.delta,
            videoCountDelta: 0,
            averageViewsDelta: 0,
          }
        : null,
  };
}

describe('v1.3 Shared Projects, Export & Growth Chart Utilities', () => {
  it('groups 2+ accounts sharing projectName case-insensitively and sums real metrics', () => {
    const accounts: AccountOverview[] = [
      makeOverview({
        id: 1,
        name: 'Будні YT',
        platform: 'youtube',
        projectName: 'Будні без фільтрів',
        totalViews: 90_000,
        videoCount: 60,
        delta: 1_500,
        scannedAt: '2026-12-12T08:00:00.000Z',
      }),
      makeOverview({
        id: 2,
        name: 'Будні TikTok',
        platform: 'tiktok',
        projectName: '  будні без фільтрів ',
        totalViews: 210_000,
        videoCount: 60,
        delta: 8_500,
        scannedAt: '2026-12-12T11:00:00.000Z',
      }),
      makeOverview({
        id: 3,
        name: 'Соло Instagram',
        platform: 'instagram',
        projectName: 'Одиночний проєкт',
        totalViews: 40_000,
        videoCount: 20,
        scannedAt: '2026-12-12T09:00:00.000Z',
      }),
      makeOverview({
        id: 4,
        name: 'Окремий канал',
        platform: 'facebook',
        projectName: null,
        totalViews: 120_000,
        videoCount: 30,
        scannedAt: '2026-12-12T12:00:00.000Z',
      }),
    ];

    expect(collectDistinctProjectNames(accounts)).toEqual([
      'Будні без фільтрів',
      'Одиночний проєкт',
    ]);

    const byViews = groupAndSortAccounts(accounts, 'views');
    expect(byViews).toHaveLength(3);
    expect(byViews[0]?.kind).toBe('project');
    if (byViews[0]?.kind === 'project') {
      expect(byViews[0].projectName).toBe('Будні без фільтрів');
      expect(byViews[0].totalViews).toBe(300_000);
      expect(byViews[0].videoCount).toBe(120);
      expect(byViews[0].averageViews).toBe(2_500);
      expect(byViews[0].totalViewsDelta).toBe(10_000);
      expect(byViews[0].members.map((m) => m.account.platform)).toEqual([
        'tiktok',
        'youtube',
      ]);
    }

    // Lone account with unique projectName stays a standalone item
    expect(byViews[2]?.kind).toBe('account');

    const byUpdated = groupAndSortAccounts(accounts, 'updated');
    expect(
      byUpdated[0]?.kind === 'account' ? byUpdated[0].overview.account.name : '',
    ).toBe('Окремий канал');
  });

  it('builds UTF-8 BOM CSVs with RFC 4180 escaping, formula neutralization, and clipboard summary', () => {
    expect(escapeCsvCell('Проста назва')).toBe('Проста назва');
    expect(escapeCsvCell('Назва, з "лапками"')).toBe('"Назва, з ""лапками"""');
    expect(escapeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(escapeCsvCell(-450)).toBe('-450');

    const folders: Folder[] = [
      {
        id: 10,
        name: 'Україна',
        color: 'blue',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const accounts: AccountOverview[] = [
      makeOverview({
        id: 1,
        name: 'Будні YT',
        platform: 'youtube',
        projectName: 'Будні',
        folderId: 10,
        totalViews: 90_000,
        videoCount: 60,
        delta: 1_000,
      }),
      makeOverview({
        id: 2,
        name: 'Будні TT',
        platform: 'tiktok',
        projectName: 'Будні',
        folderId: 10,
        totalViews: 110_000,
        videoCount: 40,
        delta: 4_000,
      }),
    ];

    const accountsCsv = buildAccountsCsv(accounts, folders);
    expect(accountsCsv.startsWith('\uFEFF')).toBe(true);
    expect(accountsCsv).toContain('Будні YT,Будні,YouTube Shorts,Україна,90000,60,1500,1000');

    const videos: StoredVideoRecord[] = [
      {
        id: 1,
        snapshotId: 100,
        position: 0,
        externalId: 'v1',
        title: 'Кліп, "перший"',
        url: 'https://youtube.com/shorts/v1',
        views: 1_380,
        isPinned: true,
        publishedAt: '2026-12-08',
      },
    ];
    const videosCsv = buildVideosCsv('Будні YT', videos);
    expect(videosCsv.startsWith('\uFEFF')).toBe(true);
    expect(videosCsv).toContain(
      '1,Будні YT,"Кліп, ""перший""",08.12.2026,1380,Так,https://youtube.com/shorts/v1',
    );

    const summaryText = buildSummaryClipboardText({
      sectionTitle: 'Україна',
      accounts,
      totalViews: 200_000,
      videoCount: 100,
      averageViews: 2_000,
      nowIso: '2026-12-12T12:00:00.000Z',
    });
    expect(summaryText).toContain('Підсумок переглядів — Україна');
    expect(summaryText).toContain('Проєкт «Будні» [TT + YT]:');

    expect(sanitizeExportFilename('Україна / ГЕО: Тест?')).toBe('Україна-ГЕО-Тест');
  });

  it('computes real chronological SVG growth chart geometry and returns null for < 2 snapshots', () => {
    const singleSnapshot: SnapshotRecord[] = [
      {
        id: 1,
        accountId: 1,
        source: 'auto',
        totalViews: 89_962,
        videoCount: 69,
        averageViews: 1_304,
        topVideo: null,
        scannedAt: '2026-12-12T10:00:00.000Z',
      },
    ];

    expect(computeGrowthChartGeometry([])).toBeNull();
    expect(computeGrowthChartGeometry(singleSnapshot)).toBeNull();

    // Newest-first input (as returned by API) must be sorted chronologically
    const snapshots: SnapshotRecord[] = [
      {
        id: 3,
        accountId: 1,
        source: 'auto',
        totalViews: 95_000,
        videoCount: 71,
        averageViews: 1_338,
        topVideo: null,
        scannedAt: '2026-12-12T10:00:00.000Z',
      },
      {
        id: 1,
        accountId: 1,
        source: 'auto',
        totalViews: 85_000,
        videoCount: 68,
        averageViews: 1_250,
        topVideo: null,
        scannedAt: '2026-12-10T10:00:00.000Z',
      },
      {
        id: 2,
        accountId: 1,
        source: 'auto',
        totalViews: 90_000,
        videoCount: 69,
        averageViews: 1_304,
        topVideo: null,
        scannedAt: '2026-12-11T10:00:00.000Z',
      },
    ];

    const chart = computeGrowthChartGeometry(snapshots, {
      width: 500,
      height: 150,
      padLeft: 10,
      padRight: 10,
      padTop: 10,
      padBottom: 20,
    });

    expect(chart).not.toBeNull();
    expect(chart?.minViews).toBe(85_000);
    expect(chart?.maxViews).toBe(95_000);
    expect(chart?.netViewsDelta).toBe(10_000);
    expect(chart?.points.map((p) => p.snapshotId)).toEqual([1, 2, 3]);
    expect(chart?.points.map((p) => p.deltaFromPrevious)).toEqual([
      null,
      5_000,
      5_000,
    ]);
    // First point at bottom-left, last point at top-right
    expect(chart?.points[0]?.x).toBe(10);
    expect(chart?.points[0]?.y).toBe(130);
    expect(chart?.points[2]?.x).toBe(490);
    expect(chart?.points[2]?.y).toBe(10);
  });
});
