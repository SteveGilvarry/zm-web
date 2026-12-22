import { parseCoords, type Point } from '@/api/zones';
import { coordsArePercent, coordsToPixels } from './zoneArea';

/**
 * How a zone's `Coords` and area thresholds are stored. ZoneMinder decides by
 * the decimal point (`zm_zone.cpp:1033-1076`): with one, the points are
 * percent of the frame and the thresholds percent of the zone; without, both
 * are pixels.
 */
export type ZoneUnit = 'Percent' | 'Pixels';

export function storedZoneUnit(coords: string): ZoneUnit {
  return coords.includes('.') ? 'Percent' : 'Pixels';
}

interface Frame { width: number; height: number }

/** Legacy's `getCoordString`: percent of the frame, always two decimals. */
function percentToken(p: Point, frame: Frame): string {
  const pct = (v: number, size: number) =>
    (size > 0 ? Math.min(100, Math.max(0, (v / size) * 100)) : 0).toFixed(2);
  return `${pct(p.x, frame.width)},${pct(p.y, frame.height)}`;
}

const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;

/**
 * The polygon as a save sends it, in the unit the zone is stored in.
 *
 * A point nobody moved goes back as the exact text it was loaded from, so
 * renaming a zone never shifts it. `points` are frame pixels and `stored` is
 * the zone's `Coords` as loaded, null for a new zone.
 */
export function zoneCoordsForSave(points: Point[], unit: ZoneUnit, stored: string | null, frame: Frame): string {
  const loaded = stored ? coordsToPixels(stored, frame) : [];
  if (stored && points.length === loaded.length && points.every((p, i) => samePoint(p, loaded[i]))) return stored;

  // The text each loaded point came from; `parseCoords` drops malformed pairs.
  const tokens = (stored ?? '').trim().split(/\s+/).filter((pair) => parseCoords(pair).length === 1);
  const original = (p: Point) => tokens[loaded.findIndex((q) => samePoint(p, q))];

  if (unit === 'Pixels') {
    return points.map((p) => original(p) ?? `${Math.round(p.x)},${Math.round(p.y)}`).join(' ');
  }
  // Decimal coords above 100 are drawn as pixels (`coordsArePercent`). Moving
  // one point of those means writing every point in percent, as legacy does:
  // one string cannot hold both units.
  const keep = !stored || coordsArePercent(stored);
  const out = points.map((p) => (keep && original(p)) || percentToken(p, frame)).join(' ');
  // Without a decimal point the daemon would read these percentages as pixels.
  return out.includes('.') ? out : points.map((p) => percentToken(p, frame)).join(' ');
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * A pixel count as the threshold is stored: itself, or a percentage of the
 * zone to the two decimals `Zones` holds. Never down to 0, which the daemon
 * reads as "no minimum" (legacy floors at 0.01 for the same reason).
 */
export function areaFromPixels(unit: ZoneUnit, px: number, zonePx: number): string {
  if (unit === 'Pixels') return String(Math.round(px));
  if (!(zonePx > 0)) return '';
  const pct = round2(Math.min(100, (px / zonePx) * 100));
  return String(px > 0 ? Math.max(0.01, pct) : pct);
}

/** A percentage of the zone as the threshold is stored. */
export function areaFromPercent(unit: ZoneUnit, pct: number, zonePx: number): string {
  if (unit === 'Percent') return String(round2(pct));
  return zonePx > 0 ? String(Math.round((pct * zonePx) / 100)) : '';
}

/** A stored threshold in pixels, for the px box; '' when there is none. */
export function areaToPixels(unit: ZoneUnit, value: string, zonePx: number): string {
  const n = parseFloat(value);
  if (value.trim() === '' || !Number.isFinite(n)) return '';
  return unit === 'Pixels' ? value : String(Math.round((n * zonePx) / 100));
}

/** A stored threshold as a percentage of the zone, to legacy's two decimals. */
export function areaToPercent(unit: ZoneUnit, value: string, zonePx: number): string {
  const n = parseFloat(value);
  if (value.trim() === '' || !Number.isFinite(n)) return '';
  if (unit === 'Percent') return String(round2(n));
  return zonePx > 0 ? String(round2((n / zonePx) * 100)) : '';
}
