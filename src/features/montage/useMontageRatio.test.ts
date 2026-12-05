/**
 * The modern wall's Ratio choices: one for every tile, legacy's
 * `zmMontageRatioForAll`, and a per-tile override, legacy `monitorRatio`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { makeMonitor } from '@/test/fixtures';
import { useMontageStore } from '@/stores/montage';
import { useMontageRatio } from './useMontageRatio';

const wide = makeMonitor({ id: 1, width: 1920, height: 1080 });
const square = makeMonitor({ id: 2, width: 640, height: 480 });
const portrait = makeMonitor({ id: 3, width: 1080, height: 1920 });

beforeEach(() => {
  useMontageStore.setState({ montageRatio: 'auto', montageRatioById: {} });
});

describe('useMontageRatio', () => {
  it('shapes every tile to the preset nearest the mean of those on screen', () => {
    const { result } = renderHook(() => useMontageRatio([wide, square]));
    // Mean of 1.778 and 1.333 is 1.556; the nearest preset is 25:16.
    expect(result.current.ratio).toBe('auto');
    expect(result.current.aspectFor(wide)).toBe(`${25 / 16} / 1`);
    expect(result.current.aspectFor(square)).toBe(`${25 / 16} / 1`);
  });

  it('applies one ratio to all, and a tile override on top of it', () => {
    const { result } = renderHook(() => useMontageRatio([wide, square, portrait]));
    act(() => result.current.setRatio('1:1'));
    expect(result.current.aspectFor(wide)).toBe('1 / 1');
    expect(result.current.ratioFor(2)).toBe('1:1');

    act(() => result.current.setRatioFor(2, 'real'));
    expect(result.current.ratioFor(2)).toBe('real');
    expect(result.current.aspectFor(square)).toBe('640 / 480');
    expect(result.current.aspectFor(wide)).toBe('1 / 1');

    // A portrait camera keeps its orientation.
    act(() => result.current.setRatioFor(3, '16:9'));
    expect(result.current.aspectFor(portrait)).toBe(`1 / ${16 / 9}`);
  });

  it('choosing a ratio for all clears the tile overrides, as legacy does', () => {
    const { result } = renderHook(() => useMontageRatio([wide, square]));
    act(() => result.current.setRatioFor(2, '4:3'));
    act(() => result.current.setRatio('16:9'));
    expect(result.current.ratioFor(2)).toBe('16:9');
  });

  it('shapes a rotated camera by its displayed, portrait, size', () => {
    const turned = makeMonitor({ id: 4, width: 1920, height: 1080, orientation: 'ROTATE_90' });
    const { result } = renderHook(() => useMontageRatio([turned]));
    act(() => result.current.setRatio('real'));
    expect(result.current.aspectFor(turned)).toBe('1080 / 1920');
  });
});
