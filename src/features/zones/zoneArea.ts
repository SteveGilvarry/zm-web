import { parseCoords, type Point, type Zone } from '@/api/zones';

/**
 * Does a stored `Coords` string hold percentages of the frame rather than
 * pixels?
 *
 * ZoneMinder 1.39.41 writes zones as percentages from its own editor
 * (`zone.php:97-100`, two decimals per value) while older zones are integer
 * pixels. `Units` does not say which: the
 * capture daemon ignores it and decides from the string itself — a decimal
 * point means percent (`zm_zone.cpp:1033-1041`). Legacy's PHP instead treats
 * any value over 100 as pixels (`convertPixelPointsToPercent`). Both agree on
 * every sane zone; for decimal pixel coords like `56.17,177.64` the daemon
 * reads 177% and clamps, while legacy's editor and overlay draw it as pixels.
 * This is the drawing rule; `zoneArea()` and `zoneOutOfBounds()` follow the
 * daemon.
 */
export function coordsArePercent(coords: string): boolean {
  if (!coords || !coords.includes('.')) return false;
  return parseCoords(coords).every((p) => p.x <= 100 && p.y <= 100);
}

/**
 * The polygon in frame pixels, whichever form it is stored in. Percent
 * coords are scaled to the view frame; pixel coords pass through untouched
 * (never rescaled — that is the F-3 corruption).
 */
export function coordsToPixels(coords: string, frame: { width: number; height: number }): Point[] {
  const points = parseCoords(coords);
  if (!coordsArePercent(coords)) return points;
  return points.map((p) => ({ x: (p.x / 100) * frame.width, y: (p.y / 100) * frame.height }));
}

/** Shoelace area of a polygon given as x,y pairs (absolute value). */
export function polygonArea(points: Array<{ x: number; y: number }>): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/**
 * The polygon in percent of the frame, read the way the capture daemon and
 * legacy's zones list read it (`zm_zone.cpp:1033-1041`, `zones.php`): a
 * decimal point anywhere in `Coords` means percent, whatever the values are.
 * Not clamped, so a vertex outside 0-100 is outside the frame.
 */
function daemonPercentPoints(coords: string, frame: { width: number; height: number }): Point[] {
  const points = parseCoords(coords);
  if (coords.includes('.')) return points;
  if (!(frame.width > 0) || !(frame.height > 0)) return [];
  return points.map((p) => ({ x: (p.x / frame.width) * 100, y: (p.y / frame.height) * 100 }));
}

/**
 * Area of a zone, in pixels and as a share of the view frame, as legacy's
 * zones list works it out (`zones.php`): the points are clamped to the frame
 * first, because that is the region the daemon ends up watching.
 *
 * It is deliberately *not* `ZoneResponse.area`. That column is the polygon's
 * area in whatever unit `Coords` is stored in, so it is square pixels for one
 * zone and hundredths of a percent for the next, and rows written before
 * zm-api recomputed it are stale. Legacy does not print it either; it only
 * orders by it.
 */
export function zoneArea(
  zone: Pick<Zone, 'coords' | 'units'>,
  frame: { width: number; height: number },
): { px: number; pct: number } {
  const limit = (v: number) => Math.min(100, Math.max(0, v));
  const points = daemonPercentPoints(zone.coords, frame).map((p) => ({ x: limit(p.x), y: limit(p.y) }));
  const pct = polygonArea(points) / 100;
  // `intval()` as legacy does; the epsilon keeps 1250 from printing as 1249.
  return { px: Math.floor((pct / 100) * frame.width * frame.height + 1e-6), pct };
}

/** Polygon points in frame pixels (for the SVG overlay). */
export function zonePixelPoints(
  zone: Pick<Zone, 'coords' | 'units'>,
  frame: { width: number; height: number },
): Array<{ x: number; y: number }> {
  return coordsToPixels(zone.coords, frame);
}

/**
 * True when a vertex falls outside the frame, so the daemon clamps it and
 * legacy shows its warning icon. Decimal coords are percentages here even
 * above 100, unlike `coordsArePercent()`: that is what makes a zone stored as
 * `56.17,177.64` show the icon.
 */
export function zoneOutOfBounds(
  zone: Pick<Zone, 'coords' | 'units'>,
  frame: { width: number; height: number },
): boolean {
  return daemonPercentPoints(zone.coords, frame).some((p) => p.x < 0 || p.y < 0 || p.x > 100 || p.y > 100);
}

/** Legacy zone colours by type (`zone.php` / `zones.js`). */
export function zoneColour(type: string): string {
  switch (type) {
    case 'Active': return '#ff0000';
    case 'Inclusive': return '#ffa500';
    case 'Exclusive': return '#800080';
    case 'Preclusive': return '#0000ff';
    case 'Privacy': return '#000000';
    case 'Inactive':
    default: return '#ffffff';
  }
}
