import { describe, expect, it } from 'vitest';
import { labelPlacement } from './labelPlacement';

// A box near the sensor's top left: 0.1 to 0.3 across, 0.2 to 0.6 down.
const box = { x: 0.1, y: 0.2, w: 0.2, h: 0.4 };

/**
 * Where a point of the sensor's frame shows on screen, worked out apart from
 * the code under test.
 */
const shown: Record<string, (x: number, y: number) => [number, number]> = {
  ROTATE_0: (x, y) => [x, y],
  ROTATE_90: (x, y) => [1 - y, x],
  ROTATE_180: (x, y) => [1 - x, 1 - y],
  ROTATE_270: (x, y) => [y, 1 - x],
  FLIP_HORI: (x, y) => [1 - x, y],
  FLIP_VERT: (x, y) => [x, 1 - y],
};

describe('labelPlacement', () => {
  it.each(Object.keys(shown))('%s: the label starts at the corner shown top left', (orientation) => {
    const place = labelPlacement(box, orientation);
    const corners = [[0.1, 0.2], [0.3, 0.2], [0.1, 0.6], [0.3, 0.6]].map(([x, y]) => shown[orientation](x, y));
    const [left, top] = shown[orientation](place.x, place.y);
    expect(left).toBeCloseTo(Math.min(...corners.map((c) => c[0])));
    expect(top).toBeCloseTo(Math.min(...corners.map((c) => c[1])));
    expect(place.top).toBeCloseTo(top);
  });

  it.each([
    [undefined, ''],
    ['ROTATE_90', 'rotate(-90)'],
    ['ROTATE_270', 'rotate(90)'],
    ['FLIP_HORI', 'scale(-1 1)'],
  ])('%s: turns the text back with "%s"', (orientation, upright) => {
    expect(labelPlacement(box, orientation).upright).toBe(upright);
  });
});
