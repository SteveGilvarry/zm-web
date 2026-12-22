import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHiddenColumns } from './useHiddenColumns';

const KEYS = ['a', 'b', 'c'] as const;
afterEach(() => localStorage.clear());

describe('useHiddenColumns', () => {
  it('toggles, keeps the table order and never hides the last column', () => {
    const { result } = renderHook(() => useHiddenColumns('k', KEYS));
    act(() => result.current.toggle('a'));
    act(() => result.current.toggle('c'));
    expect(result.current.visible).toEqual(['b']);
    act(() => result.current.toggle('b'));
    expect(result.current.visible).toEqual(['b']);
    act(() => result.current.toggle('a'));
    expect(result.current.visible).toEqual(['a', 'b']);
  });

  it('ignores stored junk, and a stored set that would hide everything', () => {
    localStorage.setItem('k', '{oops');
    expect(renderHook(() => useHiddenColumns('k', KEYS)).result.current.visible).toEqual(KEYS);
    localStorage.setItem('k', JSON.stringify(['a', 'b', 'c']));
    expect(renderHook(() => useHiddenColumns('k', KEYS)).result.current.visible).toEqual(KEYS);
    localStorage.setItem('k', JSON.stringify(['b', 'gone']));
    expect(renderHook(() => useHiddenColumns('k', KEYS)).result.current.visible).toEqual(['a', 'c']);
  });
});
