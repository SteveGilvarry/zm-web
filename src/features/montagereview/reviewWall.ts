import type { CSSProperties } from 'react';
import { displayDimensions } from '@/features/monitors/orientation';
import { maxFit } from '@/features/montage/maxfit';
import type { Monitor } from '@/types';
import { averageArea, normalizeScale, reviewCanvasWidth } from './reviewScale';

/**
 * Legacy `maxfit2` over the monitors on screen: one absolute-position style
 * per monitor, or null when the wall is unmeasured or nothing fits. The
 * tiles go in at `monitorNormalizeScale × monitorZoomScale`, as legacy packs
 * them, so a 720p camera beside two 4K ones takes a comparable share rather
 * than a third of their width.
 */
export function fitPlacements(
  monitors: readonly Monitor[],
  width: number,
  height: number,
  zoom: Record<number, number>,
): Map<number, CSSProperties> | null {
  const avgArea = averageArea(monitors.map((m) => displayDimensions(m)));
  const sizes = monitors.map((m) => {
    const dims = displayDimensions(m);
    const k = normalizeScale(dims, avgArea) * (zoom[m.id] ?? 1);
    return { width: dims.width * k, height: dims.height * k };
  });
  // 1px border each side, as the cell renders.
  const placed = maxFit(sizes, width, height, { width: 2, height: 2 });
  if (!placed) return null;
  const byId = new Map<number, CSSProperties>();
  monitors.forEach((m, i) => {
    const p = placed[i];
    byId.set(m.id, { position: 'absolute', insetInlineStart: p.left, top: p.top, width: p.width, height: p.height });
  });
  return byId;
}

/**
 * Cell styles outside fit mode: legacy's canvas width at the Scale slider and
 * the monitor's own zoom, against the mean area of the monitors on screen
 * (`montagereview.js.php:140-162`).
 */
export function scaledCells(
  monitors: readonly Monitor[],
  scale: number,
  zoom: Record<number, number>,
): Map<number, CSSProperties> {
  const avgArea = averageArea(monitors.map((m) => displayDimensions(m)));
  return new Map(monitors.map((m) => {
    const dims = displayDimensions(m);
    return [m.id, {
      width: reviewCanvasWidth(dims, avgArea, scale, zoom[m.id] ?? 1),
      maxWidth: '100%',
      aspectRatio: `${dims.width} / ${dims.height}`,
    }];
  }));
}
