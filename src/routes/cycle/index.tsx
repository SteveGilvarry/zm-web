import { createFileRoute } from '@tanstack/react-router';
import { SkinPage } from '@/skins/SkinPage';
import { parseGroupSearch } from '@/features/monitors/groupSearch';

/**
 * `?monitor_id=` — legacy `?view=cycle&mid=` — starts the rotation on that
 * monitor; `group` (legacy `GroupId[]=`) pre-applies a group filter.
 */
interface CycleSearchParams {
  monitor_id?: number;
  group?: number | string;
}

export const Route = createFileRoute('/cycle/')({
  component: () => <SkinPage page="cycle" />,
  validateSearch: (search: Record<string, unknown>): CycleSearchParams => ({
    monitor_id: toInt(search.monitor_id),
    group: parseGroupSearch(search.group),
  }),
});

function toInt(v: unknown): number | undefined {
  const n = Number(v);
  return v != null && v !== '' && Number.isInteger(n) && n > 0 ? n : undefined;
}
