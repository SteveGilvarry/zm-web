import { useEffect, useRef } from 'react';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { useRouteSearch, searchInt } from './useRouteSearch';

/**
 * Apply the URL's `?group=` (legacy `GroupId=`) once to the shared monitor
 * filter. Applied once per value so the operator can still change the chip
 * afterwards. Montage and Montage Review both read it.
 */
export function useGroupSearchParam(): void {
  const search = useRouteSearch();
  const group = searchInt(search, 'group');
  const setGroupIds = useMonitorFilterStore((s) => s.setGroupIds);
  const applied = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (group == null || applied.current === group) return;
    applied.current = group;
    setGroupIds([group]);
  }, [group, setGroupIds]);
}
