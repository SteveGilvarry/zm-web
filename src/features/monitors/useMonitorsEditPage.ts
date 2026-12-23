import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { apiErrorMessage } from '@/api/client';
import { canonicalEnum, getAllMonitors, MONITOR_ENUMS } from '@/api/monitors';
import { patchMonitor } from '@/api/monitors-crud';
import { listServers } from '@/api/servers';
import { getStorageList } from '@/api/storage';
import { useToast } from '@/components/common/toastStore';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import { useAuthStore } from '@/stores/auth';
import type { Monitor } from '@/types';

/** The six settings legacy's `views/monitors.php` offers, in its order. */
export const BULK_KEYS = ['server_id', 'storage_id', 'capturing', 'analysing', 'recording', 'importance'] as const;
export type BulkKey = (typeof BULK_KEYS)[number];

/** Select value for "leave each monitor as it is", offered only where the monitors differ. */
export const UNCHANGED = 'unchanged';

type BulkMonitor = Pick<Monitor, 'id' | 'name' | BulkKey>;
type Draft = Partial<Record<BulkKey, string>>;

/** A monitor's setting as a select value; `''` is no server / no storage area. */
export function bulkValue(monitor: BulkMonitor, key: BulkKey): string {
  if (key === 'server_id' || key === 'storage_id') return monitor[key] ? String(monitor[key]) : '';
  return canonicalEnum(monitor[key], MONITOR_ENUMS[key]);
}

/** What every monitor agrees on, or `unchanged` when they differ. */
export function commonValue(monitors: BulkMonitor[], key: BulkKey): string {
  const [first, ...rest] = monitors;
  if (!first) return UNCHANGED;
  const value = bulkValue(first, key);
  return rest.every((m) => bulkValue(m, key) === value) ? value : UNCHANGED;
}

/**
 * The PATCH for one monitor: only the settings that differ from its own.
 * zm-api reads a null id as "not sent", so no server / no storage area is 0,
 * which ZoneMinder treats as unset.
 */
export function bulkChanges(monitor: BulkMonitor, draft: Draft): Record<string, string | number> {
  const changes: Record<string, string | number> = {};
  for (const key of BULK_KEYS) {
    const value = draft[key];
    if (value == null || value === UNCHANGED || value === bulkValue(monitor, key)) continue;
    changes[key] = key === 'server_id' || key === 'storage_id' ? Number(value) : value;
  }
  return changes;
}

export interface BulkField {
  key: BulkKey;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  help?: string;
}

export interface BulkFailure {
  id: number;
  name: string;
  reason: string;
}

export interface MonitorsEditPageState {
  isAuthenticated: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  /** The live monitors among the ids asked for; deleted and unknown ids are dropped, as legacy does. */
  monitors: Monitor[];
  fields: BulkField[];
  setField: (key: BulkKey, value: string) => void;
  save: () => void;
  isSaving: boolean;
  /** Monitors the last Save could not update. The others are saved. */
  failures: BulkFailure[];
  cancel: () => void;
}

/**
 * Edit with several monitors ticked: legacy's `views/monitors.php` and its
 * save action. Each monitor gets one PATCH with the settings that differ
 * from its own, one after the other; a monitor with nothing to change is
 * skipped. When some fail the page stays open and names them, and another
 * Save retries only those, since the saved ones no longer differ.
 */
export function useMonitorsEditPage(ids: number[], { returnTo }: { returnTo: '/' | '/monitors' }): MonitorsEditPageState {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuthStore();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();

  const monitorsQ = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
  });
  const serversQ = useQuery({
    queryKey: ['servers', { page_size: 200 }],
    queryFn: () => listServers({ page: 1, page_size: 200 }),
    enabled: isAuthenticated,
    staleTime: 5 * 60_000,
  });
  const storageQ = useQuery({
    queryKey: ['storage', { page_size: 200 }],
    queryFn: () => getStorageList({ page: 1, page_size: 200 }),
    enabled: isAuthenticated,
    staleTime: 5 * 60_000,
  });

  const all = monitorsQ.data;
  const monitors = useMemo(() => (all ?? []).filter((m) => !m.deleted && ids.includes(m.id)), [all, ids]);
  const servers = serversQ.data?.items ?? [];
  const storage = storageQ.data?.items ?? [];

  const [draft, setDraft] = useState<Draft>({});
  const [failures, setFailures] = useState<BulkFailure[]>([]);

  const field = (
    key: BulkKey,
    label: string,
    options: Array<{ value: string; label: string }>,
    help?: string,
  ): BulkField => {
    const common = commonValue(monitors, key);
    const offered = common === UNCHANGED ? [{ value: UNCHANGED, label: t('Unchanged') }, ...options] : options;
    const picked = draft[key];
    const value = picked != null && offered.some((o) => o.value === picked) ? picked : common;
    // A stored id whose row is gone (or not loaded) still has to show as itself.
    const shown = offered.some((o) => o.value === value) ? offered : [...offered, { value, label: value }];
    return { key, label, value, options: shown, help };
  };
  const rows = (items: Array<{ id: number; name: string }>) => items.map((x) => ({ value: String(x.id), label: x.name }));

  const fields: BulkField[] = [
    ...(servers.length > 0 ? [field('server_id', t('Server'), [{ value: '', label: t('None') }, ...rows(servers)])] : []),
    ...(storage.length > 0 ? [field('storage_id', t('Storage'), [{ value: '', label: t('All') }, ...rows(storage)])] : []),
    field('capturing', t('Capturing'), [
      { value: 'None', label: t('None') }, { value: 'Ondemand', label: t('On Demand') }, { value: 'Always', label: t('Always') },
    ]),
    field('analysing', t('Analysing'), [{ value: 'None', label: t('None') }, { value: 'Always', label: t('Always') }]),
    field('recording', t('Recording'), [
      { value: 'None', label: t('None') }, { value: 'OnMotion', label: t('On Motion / Trigger / etc') }, { value: 'Always', label: t('Always') },
    ]),
    field('importance', t('Importance'), [
      { value: 'Normal', label: t('Normal') }, { value: 'Less', label: t('Less important') }, { value: 'Not', label: t('Not important') },
    ], t('How much this monitor being available matters. Less important and Not important log its connection problems at a lower severity, so a camera that is often off does not fill the log with errors.')),
  ];

  const saveMutation = useMutation({
    mutationFn: async () => {
      const failed: BulkFailure[] = [];
      let saved = 0;
      for (const m of monitors) {
        const changes = bulkChanges(m, draft);
        if (Object.keys(changes).length === 0) continue;
        try {
          await patchMonitor(m.id, changes);
          saved += 1;
        } catch (err) {
          failed.push({ id: m.id, name: m.name, reason: apiErrorMessage(err) });
        }
      }
      // Awaited: a retry must see the monitors that were saved.
      if (saved > 0) await qc.invalidateQueries({ queryKey: ['monitors'] });
      return { failed, saved };
    },
    onSuccess: ({ failed, saved }) => {
      setFailures(failed);
      if (failed.length > 0) return;
      if (saved > 0) toast.success(t('{{count}} monitor updated', { count: saved }));
      void navigate({ to: returnTo });
    },
    onError: toast.apiError,
  });

  return {
    isAuthenticated,
    isLoading: monitorsQ.isLoading || serversQ.isLoading || storageQ.isLoading,
    isError: monitorsQ.isError,
    error: monitorsQ.error,
    refetch: () => { void monitorsQ.refetch(); },
    monitors,
    fields,
    setField: (key, value) => setDraft((d) => ({ ...d, [key]: value })),
    save: () => { if (!saveMutation.isPending) saveMutation.mutate(); },
    isSaving: saveMutation.isPending,
    failures,
    cancel: () => {
      if (canGoBack) router.history.back();
      else void navigate({ to: returnTo });
    },
  };
}
