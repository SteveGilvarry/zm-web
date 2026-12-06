import { useMutation, useQueryClient } from '@tanstack/react-query';
import { updateMonitor } from '@/api/monitors';
import { useToast } from '@/components/common/toastStore';
import type { Monitor } from '@/types';

export interface SequenceUpdate {
  id: number;
  sequence: number;
}

/** `ids` with `moved` taken out and put where `target` stood. */
export function moveId(ids: number[], moved: number, target: number): number[] {
  const from = ids.indexOf(moved);
  const to = ids.indexOf(target);
  if (from < 0 || to < 0 || from === to) return ids;
  const next = ids.slice();
  next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * The sequences a drop saves (ajax/console.php `saveMonitorSequence`). The
 * posted rows take the Sequence values they already held, lowest first, so
 * rows on other pages keep theirs; when two of them share a value they are
 * numbered up from the lowest instead. A table showing the sequence
 * descending posts its rows reversed (console.js `applySort`). A missing
 * sequence reads as 0, as the console's sort reads it. Only rows whose
 * sequence changes are returned.
 */
export function sequenceUpdates(
  shownIds: number[],
  monitors: Pick<Monitor, 'id' | 'sequence'>[],
  opts: { descending?: boolean } = {},
): SequenceUpdate[] {
  const current = new Map(monitors.map((m) => [m.id, m.sequence ?? 0]));
  const ids = shownIds.filter((id) => current.has(id));
  if (opts.descending) ids.reverse();
  let values = ids.map((id) => current.get(id)!).sort((a, b) => a - b);
  if (new Set(values).size !== values.length) {
    const first = values[0] ?? 0;
    values = ids.map((_, i) => first + i);
  }
  return ids
    .map((id, i) => ({ id, sequence: values[i] }))
    .filter((u) => current.get(u.id) !== u.sequence);
}

/**
 * Console SORT, shared by both skins: save a new monitor order. The rows
 * move at once (the `['monitors', 'all']` cache takes the new sequences),
 * each changed monitor is patched, and the list is refetched either way so
 * a refused save puts the real order back.
 */
export function useSaveMonitorOrder(monitors: Monitor[]) {
  const qc = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: async (updates: SequenceUpdate[]) => {
      const results = await Promise.allSettled(
        updates.map((u) => updateMonitor(u.id, { sequence: u.sequence } as Partial<Monitor>)),
      );
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed) throw failed.reason;
    },
    onMutate: (updates) => {
      const next = new Map(updates.map((u) => [u.id, u.sequence]));
      qc.setQueryData<Monitor[]>(['monitors', 'all'], (old) =>
        old?.map((m) => (next.has(m.id) ? { ...m, sequence: next.get(m.id)! } : m)));
    },
    onError: toast.apiError,
    onSettled: () => qc.invalidateQueries({ queryKey: ['monitors'] }),
  });
  return {
    /** Save `shownIds` (the rows in the order now shown) as the new order. */
    save: (shownIds: number[], opts?: { descending?: boolean }) => {
      const updates = sequenceUpdates(shownIds, monitors, opts);
      if (updates.length > 0) mutation.mutate(updates);
    },
    isPending: mutation.isPending,
  };
}
