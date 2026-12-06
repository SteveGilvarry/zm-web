import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useFilterAttrLabels, useFilterSortFieldLabels } from './labels';

describe('filter labels', () => {
  it('names the DiskSpace sort as legacy $sort_fields does (AttrDiskSpace)', () => {
    const { result } = renderHook(() => useFilterSortFieldLabels());
    expect(result.current.DiskSpace).toBe('File System Disk Space');
  });

  it('keeps the DiskSpace term as Filter::attrTypes names it (AttrEventDiskSpace)', () => {
    const { result } = renderHook(() => useFilterAttrLabels());
    expect(result.current.DiskSpace).toBe('Event Disk Space');
  });
});
