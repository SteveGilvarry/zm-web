import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { DISPLAY_RATE_ROUNDS, useDisplayRate } from './useDisplayRate';

describe('useDisplayRate (legacy evaluateLoadTimes)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function run() {
    const hook = renderHook(
      ({ at, measuring }) => useDisplayRate(at, measuring),
      { initialProps: { at: new Date(0), measuring: false } },
    );
    let n = 0;
    const move = (times: number, measuring: boolean) => {
      for (let i = 0; i < times; i++) {
        act(() => { vi.advanceTimersByTime(100); });
        n += 1;
        hook.rerender({ at: new Date(n), measuring });
      }
    };
    return { ...hook, move };
  }

  it('says nothing while a cell has no picture, however long the wall plays', () => {
    const { result, move } = run();
    move(60, false);
    expect(result.current).toBeNull();
  });

  it('needs 15 rounds with a picture in every cell, then gives moves per second', () => {
    const { result, move } = run();
    move(DISPLAY_RATE_ROUNDS, true); // the first one only starts the count
    expect(result.current).toBeNull();
    move(1, true);
    expect(result.current).toBeCloseTo(10, 0);
  });

  it('keeps the last rate when measuring stops, as legacy leaves its line in place', () => {
    const { result, move } = run();
    move(DISPLAY_RATE_ROUNDS + 1, true);
    const rate = result.current;
    move(30, false);
    expect(result.current).toBe(rate);
  });
});
