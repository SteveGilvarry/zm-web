import { describe, expect, it } from 'vitest';
import { columnStageStyle, heightOptions, stageStyle, widthOptions } from './watchStage';

const cam = { width: 2688, height: 1520, orientation: 'ROTATE_0' };
const portrait = { width: 1920, height: 1080, orientation: 'ROTATE_90' };

describe('width / height options', () => {
  it('appends each camera\'s native size once, after the legacy list', () => {
    const w = widthOptions([cam, cam, portrait]);
    expect(w.slice(0, 2)).toEqual(['auto', '100%']);
    expect(w.filter((v) => v === '2688px')).toHaveLength(1);
    // A rotated camera adds its stored columns, as legacy does.
    expect(widthOptions([portrait])).not.toContain('1080px');
    expect(heightOptions([{ width: 1080, height: 1944 }])).toContain('1944px');
  });
  it('keeps a remembered size that no camera adds any more', () => {
    expect(widthOptions([cam], '1080px').at(-1)).toBe('1080px');
    expect(heightOptions([cam], '1920px').at(-1)).toBe('1920px');
    expect(widthOptions([cam], 'auto').filter((v) => v === 'auto')).toHaveLength(1);
  });
});

describe('columnStageStyle', () => {
  const auto = { width: 'auto', height: 'auto', scale: '0' };
  it('on all-auto fills the column for a portrait camera too', () => {
    const style = columnStageStyle(auto, { width: 1080, height: 1920 });
    expect(style).toEqual({ aspectRatio: '1080 / 1920', width: '100%', maxWidth: '100%' });
  });
  it('leaves an explicit choice to stageStyle', () => {
    const dims = { width: 1920, height: 1080 };
    for (const size of [{ ...auto, width: '640px' }, { ...auto, scale: '100' }]) {
      expect(columnStageStyle(size, dims)).toEqual(stageStyle(size, dims));
    }
  });
});

describe('stageStyle', () => {
  const dims = { width: 1920, height: 1080 };
  /** Rotate90: displayed portrait. */
  const portraitDims = { width: 1080, height: 1920 };
  it('auto fills the column and keeps the camera aspect', () => {
    expect(stageStyle({ width: 'auto', height: 'auto', scale: '0' }, dims))
      .toMatchObject({ width: '100%', aspectRatio: '1920 / 1080', maxWidth: '100%' });
  });
  it('auto sizes a portrait camera to the height the page measured', () => {
    // The measurement is what keeps the picture on screen: the fallback
    // below subtracts a constant for the chrome above the stage, and adding
    // one control to that chrome once pushed a portrait camera's bottom off
    // the viewport with nothing to scroll.
    expect(stageStyle({ width: 'auto', height: 'auto', scale: '0' }, portraitDims, 640))
      .toMatchObject({ height: '640px', width: 'auto', aspectRatio: '1080 / 1920' });
  });

  it('falls back to the viewport guess only when nothing measured it', () => {
    for (const unmeasured of [undefined, 0]) {
      expect(stageStyle({ width: 'auto', height: 'auto', scale: '0' }, portraitDims, unmeasured))
        .toMatchObject({ height: 'calc(100vh - 14rem)' });
    }
  });

  it('auto sizes a portrait camera by viewport height instead of column width', () => {
    expect(stageStyle({ width: 'auto', height: 'auto', scale: '0' }, { width: 1080, height: 1920 }))
      .toMatchObject({ height: 'calc(100vh - 14rem)', width: 'auto', aspectRatio: '1080 / 1920' });
  });
  it('Actual uses the displayed pixel width; Max Npx caps the width', () => {
    expect(stageStyle({ width: 'auto', height: 'auto', scale: '100' }, dims)).toMatchObject({ width: '1920px' });
    expect(stageStyle({ width: 'auto', height: 'auto', scale: '640px' }, dims)).toMatchObject({ width: '100%', maxWidth: '640px' });
  });
  it('explicit Width / Height win over Scale; both together drop the aspect ratio', () => {
    expect(stageStyle({ width: '320px', height: 'auto', scale: '100' }, dims)).toMatchObject({ width: '320px', aspectRatio: '1920 / 1080' });
    const both = stageStyle({ width: '320px', height: '240px', scale: '0' }, dims);
    expect(both).toMatchObject({ width: '320px', height: '240px' });
    expect(both.aspectRatio).toBeUndefined();
  });
});
