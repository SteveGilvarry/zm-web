import { useQuery } from '@tanstack/react-query';
import { listMonitorPresets, type MonitorPreset } from '@/api/monitorPresets';
import { useMemo } from 'react';
import { useAuthStore } from '@/stores/auth';

/** Every monitor preset by name, as legacy orders them, for the preset pickers. Cached; the table is seed data. */
export function usePresets(enabled = true): { presets: MonitorPreset[]; isLoading: boolean; isError: boolean } {
  const { isAuthenticated } = useAuthStore();
  const q = useQuery({
    queryKey: ['monitor_presets'],
    queryFn: () => listMonitorPresets({ page: 1, page_size: 500 }),
    enabled: enabled && isAuthenticated,
    staleTime: 10 * 60_000,
  });
  const presets = useMemo(() => [...(q.data?.items ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [q.data]);
  return { presets, isLoading: q.isLoading, isError: q.isError };
}
