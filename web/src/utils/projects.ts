import type { AccountOverview, Platform } from '../types.js';

export type AccountSortBy = 'views' | 'name' | 'updated';

export interface ProjectGroupItem {
  kind: 'project';
  projectKey: string;
  projectName: string;
  members: AccountOverview[];
  platforms: Platform[];
  totalViews: number;
  videoCount: number;
  averageViews: number;
  totalViewsDelta: number;
  hasAnySnapshot: boolean;
  latestScannedAt: string | null;
  latestActivityIso: string;
}

export interface StandaloneAccountItem {
  kind: 'account';
  overview: AccountOverview;
}

export type DisplayListItem = ProjectGroupItem | StandaloneAccountItem;

const ukCollator = new Intl.Collator('uk-UA', {
  numeric: true,
  sensitivity: 'base',
});

export function normalizeProjectKey(projectName: string | null | undefined): string | null {
  if (!projectName) {
    return null;
  }
  const trimmed = projectName.trim();
  return trimmed.length > 0 ? trimmed.toLocaleLowerCase('uk-UA') : null;
}

export function collectDistinctProjectNames(
  accounts: readonly AccountOverview[],
): string[] {
  const byKey = new Map<string, string>();
  for (const item of accounts) {
    const raw = item.account.projectName?.trim();
    if (!raw) {
      continue;
    }
    const key = raw.toLocaleLowerCase('uk-UA');
    if (!byKey.has(key)) {
      byKey.set(key, raw);
    }
  }
  return [...byKey.values()].sort((a, b) => ukCollator.compare(a, b));
}

function getOverviewViews(overview: AccountOverview): number {
  return overview.latestSnapshot?.totalViews ?? 0;
}

function getOverviewActivityIso(overview: AccountOverview): string {
  return overview.latestSnapshot?.scannedAt ?? overview.account.updatedAt;
}

function getItemViews(item: DisplayListItem): number {
  return item.kind === 'project'
    ? item.totalViews
    : getOverviewViews(item.overview);
}

function getItemName(item: DisplayListItem): string {
  return item.kind === 'project' ? item.projectName : item.overview.account.name;
}

function getItemActivityIso(item: DisplayListItem): string {
  return item.kind === 'project'
    ? item.latestActivityIso
    : getOverviewActivityIso(item.overview);
}

/**
 * Groups accounts that share the same non-empty `projectName` (when 2+ accounts match)
 * into a unified `ProjectGroupItem` with 100% real summed metrics, leaving standalone
 * accounts untouched, and sorts all resulting items according to `sortBy`.
 */
export function groupAndSortAccounts(
  accounts: readonly AccountOverview[],
  sortBy: AccountSortBy = 'views',
): DisplayListItem[] {
  const buckets = new Map<string, AccountOverview[]>();

  for (const item of accounts) {
    const key = normalizeProjectKey(item.account.projectName);
    if (key === null) {
      continue;
    }
    const existing = buckets.get(key);
    if (existing) {
      existing.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }

  const emittedProjectKeys = new Set<string>();
  const items: DisplayListItem[] = [];

  for (const item of accounts) {
    const key = normalizeProjectKey(item.account.projectName);
    const groupMembers = key !== null ? buckets.get(key) : undefined;

    if (key !== null && groupMembers && groupMembers.length >= 2) {
      if (emittedProjectKeys.has(key)) {
        continue;
      }
      emittedProjectKeys.add(key);

      const sortedMembers = [...groupMembers].sort((a, b) => {
        const diffViews = getOverviewViews(b) - getOverviewViews(a);
        if (diffViews !== 0) {
          return diffViews;
        }
        return ukCollator.compare(a.account.name, b.account.name);
      });

      const canonicalName =
        groupMembers[0]?.account.projectName?.trim() ?? 'Спільний проєкт';
      let totalViews = 0;
      let videoCount = 0;
      let totalViewsDelta = 0;
      let hasAnySnapshot = false;
      let latestScannedAt: string | null = null;
      let latestActivityIso = '';
      const platformSet = new Set<Platform>();

      for (const member of sortedMembers) {
        platformSet.add(member.account.platform);
        const activity = getOverviewActivityIso(member);
        if (activity > latestActivityIso) {
          latestActivityIso = activity;
        }
        if (member.latestSnapshot) {
          hasAnySnapshot = true;
          totalViews += member.latestSnapshot.totalViews;
          videoCount += member.latestSnapshot.videoCount;
          if (
            latestScannedAt === null ||
            member.latestSnapshot.scannedAt > latestScannedAt
          ) {
            latestScannedAt = member.latestSnapshot.scannedAt;
          }
        }
        if (member.diff) {
          totalViewsDelta += member.diff.totalViewsDelta;
        }
      }

      const averageViews =
        videoCount > 0 ? Math.round(totalViews / videoCount) : 0;

      items.push({
        kind: 'project',
        projectKey: key,
        projectName: canonicalName,
        members: sortedMembers,
        platforms: [...platformSet],
        totalViews,
        videoCount,
        averageViews,
        totalViewsDelta,
        hasAnySnapshot,
        latestScannedAt,
        latestActivityIso,
      });
    } else {
      items.push({
        kind: 'account',
        overview: item,
      });
    }
  }

  return items.sort((a, b) => {
    if (sortBy === 'name') {
      return ukCollator.compare(getItemName(a), getItemName(b));
    }
    if (sortBy === 'updated') {
      const timeCmp = getItemActivityIso(b).localeCompare(getItemActivityIso(a));
      if (timeCmp !== 0) {
        return timeCmp;
      }
      return ukCollator.compare(getItemName(a), getItemName(b));
    }
    const viewsCmp = getItemViews(b) - getItemViews(a);
    if (viewsCmp !== 0) {
      return viewsCmp;
    }
    return ukCollator.compare(getItemName(a), getItemName(b));
  });
}
