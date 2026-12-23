import { useQueries } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth';
import type { Monitor, ZmEvent } from '@/types';
import { fetchReviewEvents, findEventAt, reviewFilterQueries, type ReviewEventFilters } from './useReviewEvents';

/** One query per monitor, on the keys the cells and the timeline use, so this reads their cache. */
function useWindowQueries(
  monitors: readonly Monitor[],
  rangeStart: Date,
  rangeEnd: Date,
  filters: ReviewEventFilters,
  enabled: boolean,
) {
  const { isAuthenticated } = useAuthStore();
  const startISO = rangeStart.toISOString();
  const endISO = rangeEnd.toISOString();
  return useQueries({
    queries: monitors.map((m) => ({
      queryKey: ['reviewEvents', m.id, startISO, endISO, reviewFilterQueries(filters)],
      queryFn: () => fetchReviewEvents(m.id, startISO, endISO, filters),
      enabled: enabled && isAuthenticated,
      staleTime: 30_000,
    })),
  });
}

/** Every event the review window shows, across the monitors on screen, oldest first. */
export function useWindowEvents(
  monitors: readonly Monitor[],
  rangeStart: Date,
  rangeEnd: Date,
  filters: ReviewEventFilters,
  enabled: boolean,
): { events: ZmEvent[]; isLoading: boolean } {
  const results = useWindowQueries(monitors, rangeStart, rangeEnd, filters, enabled);
  const events = results
    .flatMap((r) => r.data ?? [])
    .sort((a, b) => Date.parse(a.start_date_time ?? '') - Date.parse(b.start_date_time ?? '') || a.id - b.id);
  return { events, isLoading: results.some((r) => r.isLoading) };
}

/** Whether every monitor on screen was recording at `at`, so no cell is empty. */
export function useEveryCellRecording(
  monitors: readonly Monitor[],
  rangeStart: Date,
  rangeEnd: Date,
  filters: ReviewEventFilters,
  at: Date,
  enabled: boolean,
): boolean {
  const results = useWindowQueries(monitors, rangeStart, rangeEnd, filters, enabled);
  return enabled && results.length > 0 && results.every((r) => findEventAt(r.data ?? [], at) !== null);
}
