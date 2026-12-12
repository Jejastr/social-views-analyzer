import type { SnapshotRecord } from '../types.js';

export interface GrowthChartPoint {
  snapshotId: number;
  scannedAt: string;
  totalViews: number;
  videoCount: number;
  deltaFromPrevious: number | null;
  x: number;
  y: number;
}

export interface GrowthChartGeometry {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  baselineY: number;
  midlineY: number;
  points: GrowthChartPoint[];
  linePointsAttr: string;
  areaPointsAttr: string;
  minViews: number;
  maxViews: number;
  firstScannedAt: string;
  lastScannedAt: string;
  netViewsDelta: number;
}

export interface ComputeGrowthChartOptions {
  width?: number;
  height?: number;
  padLeft?: number;
  padRight?: number;
  padTop?: number;
  padBottom?: number;
}

/**
 * Computes 100% real chronological SVG line/area coordinates from saved account snapshots.
 * Returns `null` when fewer than 2 snapshots exist (zero fabricated points).
 */
export function computeGrowthChartGeometry(
  snapshots: readonly SnapshotRecord[],
  options: ComputeGrowthChartOptions = {},
): GrowthChartGeometry | null {
  if (snapshots.length < 2) {
    return null;
  }

  const chronological = [...snapshots].sort((a, b) => {
    const timeCmp = a.scannedAt.localeCompare(b.scannedAt);
    if (timeCmp !== 0) {
      return timeCmp;
    }
    return a.id - b.id;
  });

  const width = options.width ?? 560;
  const height = options.height ?? 148;
  const padLeft = options.padLeft ?? 14;
  const padRight = options.padRight ?? 14;
  const padTop = options.padTop ?? 16;
  const padBottom = options.padBottom ?? 22;

  const plotWidth = Math.max(width - padLeft - padRight, 1);
  const plotHeight = Math.max(height - padTop - padBottom, 1);
  const baselineY = padTop + plotHeight;
  const midlineY = Number((padTop + plotHeight / 2).toFixed(1));

  let minViews = Number.POSITIVE_INFINITY;
  let maxViews = Number.NEGATIVE_INFINITY;
  for (const snap of chronological) {
    if (snap.totalViews < minViews) {
      minViews = snap.totalViews;
    }
    if (snap.totalViews > maxViews) {
      maxViews = snap.totalViews;
    }
  }

  const range = maxViews - minViews;
  const count = chronological.length;

  const points: GrowthChartPoint[] = chronological.map((snap, index) => {
    const prev = index > 0 ? chronological[index - 1] : undefined;
    const xRatio = count === 1 ? 0.5 : index / (count - 1);
    const yRatio = range === 0 ? 0.5 : (snap.totalViews - minViews) / range;

    const x = Number((padLeft + xRatio * plotWidth).toFixed(1));
    const y = Number((baselineY - yRatio * plotHeight).toFixed(1));

    return {
      snapshotId: snap.id,
      scannedAt: snap.scannedAt,
      totalViews: snap.totalViews,
      videoCount: snap.videoCount,
      deltaFromPrevious: prev !== undefined ? snap.totalViews - prev.totalViews : null,
      x,
      y,
    };
  });

  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  if (!firstPoint || !lastPoint) {
    return null;
  }

  const linePointsAttr = points.map((p) => `${String(p.x)},${String(p.y)}`).join(' ');
  const areaPointsAttr = `${String(firstPoint.x)},${String(baselineY)} ${linePointsAttr} ${String(lastPoint.x)},${String(baselineY)}`;

  return {
    width,
    height,
    padLeft,
    padRight,
    padTop,
    padBottom,
    baselineY,
    midlineY,
    points,
    linePointsAttr,
    areaPointsAttr,
    minViews,
    maxViews,
    firstScannedAt: firstPoint.scannedAt,
    lastScannedAt: lastPoint.scannedAt,
    netViewsDelta: lastPoint.totalViews - firstPoint.totalViews,
  };
}
