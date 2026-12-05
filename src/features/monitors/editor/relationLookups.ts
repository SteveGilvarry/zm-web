/**
 * The data behind the monitor editor's Manufacturer and Model fields, so
 * each skin can draw them its own way: modern's "Enter new…" select
 * (`RelationSelects.tsx`), classic's Chosen box with legacy's enter-new
 * text box.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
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

/** `/api/v3/manufacturers`, shared by every skin's Manufacturer field. */
export function useManufacturerLookup(): CreatableLookup {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['manufacturers'],
    queryFn: () => listManufacturers({ page: 1, page_size: 500 }),
    staleTime: 5 * 60_000,
  });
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
  const q = useQuery({
    queryKey: ['models', manufacturerId],
    queryFn: () => listModels({ page: 1, page_size: 500, manufacturer_id: manufacturerId ?? undefined }),
    staleTime: 5 * 60_000,
  });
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
