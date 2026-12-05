import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useWebSiteReload } from './useWebSiteReload';

afterEach(() => { vi.useRealTimers(); });

describe('useWebSiteReload', () => {
  it('bumps the key every Refresh seconds', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useWebSiteReload(30));
    expect(result.current).toBe(0);
    act(() => { vi.advanceTimersByTime(29_999); });
    expect(result.current).toBe(0);
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toBe(1);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(result.current).toBe(3);
  });

  it('never reloads with Refresh 0, empty or invalid', () => {
    vi.useFakeTimers();
    for (const refresh of [0, null, undefined, Number.NaN, -5]) {
      const { result, unmount } = renderHook(() => useWebSiteReload(refresh));
      act(() => { vi.advanceTimersByTime(600_000); });
      expect(result.current).toBe(0);
      unmount();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it('holds while paused and resumes after', () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ paused }) => useWebSiteReload(10, paused), {
      initialProps: { paused: true },
    });
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(result.current).toBe(0);
    rerender({ paused: false });
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(result.current).toBe(1);
  });

  it('cancels its timer on unmount', () => {
    vi.useFakeTimers();
    const { unmount } = renderHook(() => useWebSiteReload(5));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
