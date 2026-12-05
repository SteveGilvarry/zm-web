/**
 * The data behind the monitor editor's Manufacturer and Model fields, so
 * each skin can draw them its own way: modern's "Enter new…" select
 * (`RelationSelects.tsx`), classic's Chosen box with legacy's enter-new
 * text box.
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { listManufacturers, createManufacturer } from '@/api/manufacturers';
import { listModels, createModel } from '@/api/models';

/** A manufacturer or model list and how to add a row to it. */
export interface CreatableLookup {
  options: Array<{ id: number; label: string }>;
  isLoading: boolean;
  isError: boolean;
  /** Creates the row and resolves to its id. */
  create: (name: string) => Promise<number>;
}

const STALE = 5 * 60_000;
const manufacturersQuery = {
  queryKey: ['manufacturers'],
  queryFn: () => listManufacturers({ page: 1, page_size: 500 }),
  staleTime: STALE,
};
const modelsQuery = (manufacturerId: number | null) => ({
  queryKey: ['models', manufacturerId],
  queryFn: () => listModels({ page: 1, page_size: 500, manufacturer_id: manufacturerId ?? undefined }),
  staleTime: STALE,
});

/** MySQL's default collation compares names without case, so legacy's find_one does too. */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Legacy `actions/monitor.php` on Save: the manufacturer with this name,
 * created when there is none. Resolves to its id.
 */
export async function resolveManufacturer(qc: QueryClient, name: string): Promise<number> {
  const list = await qc.fetchQuery(manufacturersQuery);
  const found = list.items.find((m) => sameName(m.name, name));
  if (found) return found.id;
  const row = await createManufacturer(name);
  await qc.invalidateQueries({ queryKey: ['manufacturers'] });
  return row.id;
}

/**
 * The same for a model. Model names are unique only per manufacturer, so
 * the match and the new row are both under `manufacturerId`.
 */
export async function resolveModel(qc: QueryClient, name: string, manufacturerId: number | null): Promise<number> {
  const list = await qc.fetchQuery(modelsQuery(manufacturerId));
  const found = list.items.find((m) => sameName(m.name, name) && (m.manufacturer_id ?? null) === manufacturerId);
  if (found) return found.id;
  const row = await createModel({ name, manufacturer_id: manufacturerId });
  await qc.invalidateQueries({ queryKey: ['models'] });
  return row.id;
}

/** `/api/v3/manufacturers`, shared by every skin's Manufacturer field. */
export function useManufacturerLookup(): CreatableLookup {
  const qc = useQueryClient();
  const q = useQuery(manufacturersQuery);
  return {
    options: (q.data?.items ?? []).map((m) => ({ id: m.id, label: m.name })),
    isLoading: q.isLoading,
    isError: q.isError,
    create: async (name) => {
      const row = await createManufacturer(name);
      await qc.invalidateQueries({ queryKey: ['manufacturers'] });
      return row.id;
    },
  };
}

/** `/api/v3/models` for one manufacturer, as the legacy form scopes it. */
export function useModelLookup(manufacturerId: number | null): CreatableLookup {
  const qc = useQueryClient();
  const q = useQuery(modelsQuery(manufacturerId));
  return {
    options: (q.data?.items ?? []).map((m) => ({ id: m.id, label: m.name })),
    isLoading: q.isLoading,
    isError: q.isError,
    create: async (name) => {
      const row = await createModel({ name, manufacturer_id: manufacturerId });
      await qc.invalidateQueries({ queryKey: ['models'] });
      return row.id;
    },
  };
}
