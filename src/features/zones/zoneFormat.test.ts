import { describe, expect, it } from 'vitest';
import type { Point } from '@/api/zones';
import { coordsToPixels } from './zoneArea';
import {
  areaFromPercent, areaFromPixels, areaToPercent, areaToPixels, storedZoneUnit, zoneCoordsForSave,
} from './zoneFormat';

const frame = { width: 1920, height: 1080 };
const move = (points: Point[], i: number, to: Point) => points.map((p, j) => (i === j ? to : p));

/** Loads coords as the editor does, changes them, and saves. */
function roundTrip(coords: string, edit: (points: Point[]) => Point[] = (p) => p, f = frame) {
  return zoneCoordsForSave(edit(coordsToPixels(coords, f)), storedZoneUnit(coords), coords, f);
}

describe('storedZoneUnit', () => {
  it('goes by the decimal point, as the daemon does', () => {
    expect(storedZoneUnit('0,0 100,0 100,50')).toBe('Pixels');
    expect(storedZoneUnit('0.00,0.00 100.00,0.00 100.00,100.00')).toBe('Percent');
  });
});

describe('zoneCoordsForSave', () => {
  it.each([
    '0,0 1919,0 1919,1079 0,1079',
    '33.33,33.33 66.67,33.33 66.67,66.67 33.33,66.67',
    // Not two decimals each, so a trip through pixels and back would rewrite them.
    '33.333,33.3 66.667,33.3 66.667,66.7 33.333,66.7',
    '0.1,0.25 99.9,0.25 50,99.125',
    // Monitor 2's zone on the dev box: decimals above 100.
    '0.00,0.00 56.17,0.00 56.17,177.64 0.00,177.64',
    // Outside the frame; opening it must not clamp it.
    '0,0 4000,0 4000,4000 0,4000',
  ])('sends %s back as it is when nothing moved', (coords) => {
    expect(roundTrip(coords)).toBe(coords);
  });

  it('writes only the moved point of a pixel zone', () => {
    expect(roundTrip('0,0 1919,0 1919,1079 0,1079', (p) => move(p, 1, { x: 800.4, y: 12.6 })))
      .toBe('0,0 800,13 1919,1079 0,1079');
  });

  it('writes only the moved point of a percent zone', () => {
    expect(roundTrip('33.333,33.3 66.667,33.3 66.667,66.7 33.333,66.7', (p) => move(p, 0, { x: 480, y: 270 })))
      .toBe('25.00,25.00 66.667,33.3 66.667,66.7 33.333,66.7');
  });

  it('keeps the other points when one is added or removed', () => {
    const coords = '33.33,33.33 66.67,33.33 66.67,66.67 33.33,66.67';
    expect(roundTrip(coords, (p) => p.filter((_, i) => i !== 1))).toBe('33.33,33.33 66.67,66.67 33.33,66.67');
    expect(roundTrip(coords, (p) => [p[0], { x: 960, y: 270 }, ...p.slice(1)]))
      .toBe('33.33,33.33 50.00,25.00 66.67,33.33 66.67,66.67 33.33,66.67');
  });

  it('writes a zone with decimals above 100 all in percent once a point moves', () => {
    // Half of it as pixels and half as percent would be a different polygon.
    const coords = '0.00,0.00 144.00,0.00 144.00,128.00 0.00,128.00';
    expect(roundTrip(coords, (p) => move(p, 0, { x: 72, y: 64 }), { width: 720, height: 1280 }))
      .toBe('10.00,5.00 20.00,0.00 20.00,10.00 0.00,10.00');
  });

  it('always leaves a decimal point in a percent zone, or the daemon reads pixels', () => {
    // Removing the one point that had a decimal.
    expect(roundTrip('0,0 50.5,0 100,100 0,100', (p) => p.filter((_, i) => i !== 1)))
      .toBe('0.00,0.00 100.00,100.00 0.00,100.00');
  });

  it('writes a new zone to two decimals', () => {
    expect(zoneCoordsForSave([{ x: 0, y: 0 }, { x: 640, y: 0 }, { x: 640, y: 360 }], 'Percent', null, frame))
      .toBe('0.00,0.00 33.33,0.00 33.33,33.33');
  });
});

describe('area thresholds', () => {
  it('stay as they are in their own unit', () => {
    expect(areaFromPixels('Pixels', 400, 10_000)).toBe('400');
    expect(areaToPixels('Pixels', '400', 10_000)).toBe('400');
    expect(areaFromPercent('Percent', 3.5, 10_000)).toBe('3.5');
    expect(areaToPercent('Percent', '3.5', 10_000)).toBe('3.5');
  });

  it('convert through the zone\'s area', () => {
    expect(areaFromPixels('Percent', 400, 10_000)).toBe('4');
    expect(areaToPixels('Percent', '4', 10_000)).toBe('400');
    expect(areaFromPercent('Pixels', 4, 10_000)).toBe('400');
    expect(areaToPercent('Pixels', '400', 10_000)).toBe('4');
  });

  it('never round a minimum down to 0, which the daemon reads as no minimum', () => {
    expect(areaFromPixels('Percent', 1, 2_073_600)).toBe('0.01');
    expect(areaFromPixels('Percent', 0, 2_073_600)).toBe('0');
  });

  it('leave an empty box empty, and a zone with no area without a percentage', () => {
    expect(areaToPixels('Percent', '', 100)).toBe('');
    expect(areaToPercent('Pixels', ' ', 100)).toBe('');
    expect(areaToPercent('Pixels', '5', 0)).toBe('');
    expect(areaFromPixels('Percent', 5, 0)).toBe('');
    expect(areaFromPercent('Pixels', 5, 0)).toBe('');
  });
});
