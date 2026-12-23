import { createFileRoute } from '@tanstack/react-router';
import { MonitorsEditRoute } from '@/features/nav/routeComponents';
import { monitorIdsParam, parseMonitorIds } from '@/features/monitors/monitorIds';

/** `?ids=1,2` — legacy `?view=monitors&mids[]=1&mids[]=2`: the monitors one save updates. */
interface MonitorsEditSearchParams {
  ids?: string | number;
}

export const Route = createFileRoute('/monitors/edit')({
  component: MonitorsEditRoute,
  validateSearch: (search: Record<string, unknown>): MonitorsEditSearchParams => {
    const ids = monitorIdsParam(parseMonitorIds(search.ids));
    return ids === undefined ? {} : { ids };
  },
});
