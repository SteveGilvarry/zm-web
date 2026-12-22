import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { getAllMonitors } from '@/api/monitors';
import { useMonitorStatuses, type MonitorRuntime } from '@/features/monitors/useMonitorStatuses';
import { useAuthStore } from '@/stores/auth';
import type { Monitor } from '@/types';

export interface AllZonesPageState {
  /** Every monitor the user may view; zm-api leaves the others out. */
  monitors: Monitor[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  runtimeOf: (monitorId: number) => MonitorRuntime | undefined;
  /** Opens a zone, or a new one, on that monitor's own zones page. */
  openZone: (monitorId: number, zone: number | 'new') => void;
}

/** Legacy `?view=zones` with no monitor: every monitor's picture and zone table. */
export function useAllZonesPage(): AllZonesPageState {
  const { isAuthenticated } = useAuthStore();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
  });
  const { byId } = useMonitorStatuses();
  return {
    monitors: q.data ?? [],
    isLoading: q.isLoading,
    isError: q.isError,
    error: q.error,
    refetch: () => {
      void q.refetch();
      void qc.invalidateQueries({ queryKey: ['zones'] });
    },
    runtimeOf: (id) => byId[id],
    openZone: (monitorId, zone) => {
      void navigate({
        to: '/monitors/$monitorId/zones',
        params: { monitorId: String(monitorId) },
        search: { zid: zone },
      });
    },
  };
}
