import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';
import { isLogMinLevel, isLogSortField } from '@/api/logs';
import { levelCodesParam, parseLevelCodes } from '@/features/logs/levels';
import type { LogsSearchParams } from '@/features/logs/useLogsPage';

export const Route = createFileRoute('/logs/')({
  component: () => <SkinPage page="logs" />,
  validateSearch: (search: Record<string, unknown>): LogsSearchParams => ({
    component: typeof search.component === 'string' ? search.component : undefined,
    // Legacy's Monitor filter (#8230); a positive integer or nothing.
    monitor_id: monitorIdOf(search.monitor_id),
    // Severity threshold by name ("this level or worse"); anything else is
    // dropped rather than sent on to a 400.
    min_level: isLogMinLevel(search.min_level) ? search.min_level : undefined,
    // Exact levels as codes (`ERR,WAR`); unknown codes are dropped.
    level: levelCodesParam(parseLevelCodes(search.level)),
    server_id: typeof search.server_id === 'number' ? search.server_id
      : typeof search.server_id === 'string' && search.server_id !== '' ? Number(search.server_id)
      : undefined,
    q: typeof search.q === 'string' ? search.q : undefined,
    start: typeof search.start === 'string' ? search.start : undefined,
    end: typeof search.end === 'string' ? search.end : undefined,
    sort: search.sort === 'asc' ? 'asc' : undefined,
    sort_by: isLogSortField(search.sort_by) && search.sort_by !== 'time' ? search.sort_by : undefined,
    page: typeof search.page === 'number' ? search.page
      : typeof search.page === 'string' && search.page !== '' ? Number(search.page)
      : undefined,
  }),
});

function monitorIdOf(raw: unknown): number | undefined {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw !== '' ? Number(raw) : NaN;
  return Number.isInteger(n) && n > 0 ? n : undefined;
}
