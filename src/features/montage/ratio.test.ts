/**
 * Montage Ratio select, ported from legacy `montage.js` (`presetRatio`,
 * `setRatioForMonitor`, `calculateAverageMonitorsRatio`).
 */
import { describe, expect, it } from 'vitest';
import {
  MONTAGE_RATIOS, aspectRatioFor, averageRatio, fitBoxStyle, longSideRatio, ratioOptionLabel, ratioValue,
} from './ratio';

describe('MONTAGE_RATIOS', () => {
  it('opens with legacy\'s two computed choices, then the presets in order', () => {
    expect(MONTAGE_RATIOS.slice(0, 5)).toEqual(['auto', 'real', '1:1', '5:4', '4:3']);
    expect(MONTAGE_RATIOS.at(-1)).toBe('11:4');
  });
});

describe('ratioValue', () => {
  it('parses `w:h`', () => {
    expect(ratioValue('16:9')).toBeCloseTo(1.778, 3);
    expect(ratioValue('1:1')).toBe(1);
  });

  it('rejects the computed names and junk', () => {
    expect(ratioValue('auto')).toBeNull();
    expect(ratioValue('real')).toBeNull();
    expect(ratioValue('16:0')).toBeNull();
  });
});

describe('longSideRatio', () => {
  it('reads the same for a camera and its portrait twin', () => {
    expect(longSideRatio({ width: 1920, height: 1080 })).toBeCloseTo(16 / 9, 5);
    expect(longSideRatio({ width: 1080, height: 1920 })).toBeCloseTo(16 / 9, 5);
  });

  it('falls back to square on a degenerate size', () => {
    expect(longSideRatio({ width: 0, height: 0 })).toBe(1);
  });
});

describe('averageRatio', () => {
  it('snaps the mean onto the nearest preset', () => {
    // 16:9 and 16:10 average to ~1.69, whose nearest preset is 5:3 (1.667).
    expect(averageRatio([
      { width: 1920, height: 1080 },
      { width: 1920, height: 1200 },
    ])).toBeCloseTo(5 / 3, 3);
  });

  it('defaults to 16:9 with nothing on screen', () => {
    expect(averageRatio([])).toBeCloseTo(16 / 9, 5);
  });
});

describe('aspectRatioFor', () => {
  const landscape = { width: 1920, height: 1080 };
  const portrait = { width: 1080, height: 1920 };

  it('gives a camera its own shape for `real`', () => {
    expect(aspectRatioFor('real', landscape, 16 / 9)).toBe('1920 / 1080');
  });

  it('uses the averaged ratio for `auto`', () => {
    expect(aspectRatioFor('auto', landscape, 1.5)).toBe('1.5 / 1');
  });

  it('keeps a portrait camera portrait', () => {
    expect(aspectRatioFor('16:9', portrait, 16 / 9)).toBe(`1 / ${16 / 9}`);
  });

  it('leaves the tile alone when the choice cannot be resolved', () => {
    expect(aspectRatioFor('nonsense', landscape, 16 / 9)).toBeUndefined();
    expect(aspectRatioFor('16:9', { width: 0, height: 0 }, 16 / 9)).toBeUndefined();
  });
});

describe('ratioOptionLabel', () => {
  it('prints legacy presetRatio values to three places', () => {
    expect(ratioOptionLabel('16:9')).toBe('16:9 (1.778)');
    expect(ratioOptionLabel('43:32')).toBe('43:32 (1.344)');
    expect(ratioOptionLabel('25:16')).toBe('25:16 (1.563)');
    expect(ratioOptionLabel('64:27')).toBe('64:27 (2.370)');
    expect(ratioOptionLabel('1:1')).toBe('1:1 (1.000)');
  });

  it('leaves the computed choices to the caller', () => {
    expect(ratioOptionLabel('auto')).toBeNull();
    expect(ratioOptionLabel('real')).toBeNull();
  });
});

describe('fitBoxStyle', () => {
  it('sizes a box of that shape to the largest that fits its container', () => {
    expect(fitBoxStyle('1 / 1')).toEqual({ aspectRatio: '1 / 1', width: 'min(100cqw, 100cqh * 1)' });
    expect(fitBoxStyle('1920 / 1080')).toEqual({
      aspectRatio: '1920 / 1080',
      width: `min(100cqw, 100cqh * ${1920 / 1080})`,
    });
    expect(fitBoxStyle(`1 / ${16 / 9}`)?.width).toBe(`min(100cqw, 100cqh * ${9 / 16})`);
  });

  it('gives nothing when there is no shape to apply', () => {
    expect(fitBoxStyle(undefined)).toBeUndefined();
    expect(fitBoxStyle('wide')).toBeUndefined();
    expect(fitBoxStyle('1 / 0')).toBeUndefined();
  });
});
