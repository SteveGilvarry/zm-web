import { useEffect, useRef } from 'react';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { groupIdsFromSearchValue } from './groupSearch';
import { useRouteSearch } from './useRouteSearch';

/**
 * Apply the URL's `?group=` (legacy `GroupId[]=`) once to the shared monitor
 * filter. Applied once per value so the operator can still change the chip
 * afterwards. Montage, Montage Review and Cycle read it.
 */
export function useGroupSearchParam(): void {
  const search = useRouteSearch();
  const groups = groupIdsFromSearchValue(search.group).join(',');
  const setGroupIds = useMonitorFilterStore((s) => s.setGroupIds);
  const applied = useRef('');
  useEffect(() => {
    if (!groups || applied.current === groups) return;
    applied.current = groups;
    setGroupIds(groupIdsFromSearchValue(groups));
  }, [groups, setGroupIds]);
}
