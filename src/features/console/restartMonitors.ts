import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getDaemons, restartDaemon } from '@/api/system';
import { useToast } from '@/components/common/toastStore';
import type { DaemonStatus, Monitor } from '@/types';

export type RestartTarget = Pick<Monitor, 'id' | 'name' | 'type'>;

export interface RestartPlan {
  /** zm-api daemon ids to restart, e.g. `zmc -m 1`. */
  daemonIds: string[];
  /** Names of monitors zm-api lists no capture daemon for. */
  missing: string[];
}

/**
 * Which daemons a console RESTART touches. actions/console.php
 * `restartMonitors` calls `zmcControl('restart')` per monitor and skips a
 * WebSite monitor, which has no capture process. zm-api lists every daemon
 * with the monitor it serves; the capture one is `zmc`.
 */
export function restartPlan(daemons: DaemonStatus[], monitors: RestartTarget[]): RestartPlan {
  const plan: RestartPlan = { daemonIds: [], missing: [] };
  for (const m of monitors) {
    if (m.type === 'WebSite') continue;
    const zmc = daemons.find((d) => d.monitor_id === m.id && /^zmc\b/.test(d.name || d.id));
    if (zmc) plan.daemonIds.push(zmc.id);
    else plan.missing.push(m.name);
  }
  return plan;
}

/**
 * Console RESTART (console.js `restartMonitor`), shared by both skins.
 * `restart` posts at once, as legacy does (the classic skin). `requestRestart`
 * confirms first, because a restart drops every live view of those cameras
 * for a few seconds (the modern skin).
 */
export function useRestartMonitors() {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: async (monitors: RestartTarget[]) => {
      const { daemons } = await getDaemons();
      const plan = restartPlan(daemons, monitors);
      const results = await Promise.allSettled(plan.daemonIds.map((id) => restartDaemon(id)));
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failed) throw failed.reason;
      return plan;
    },
    onSuccess: (plan) => {
      if (plan.daemonIds.length > 0) toast.success(t('Restarting {{count}} monitor', { count: plan.daemonIds.length }));
      if (plan.missing.length > 0) toast.error(t('No capture daemon for {{names}}', { names: plan.missing.join(', ') }));
    },
    onError: toast.apiError,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['daemons'] });
      qc.invalidateQueries({ queryKey: ['monitorStatuses'] });
    },
  });

  const restart = (monitors: RestartTarget[]) => {
    if (monitors.length > 0) mutation.mutate(monitors);
  };
  const requestRestart = (monitors: RestartTarget[]) => {
    if (monitors.length === 0) return;
    const names = monitors.map((m) => m.name).join(', ');
    if (window.confirm(t('Restart capture on {{names}}?', { names }))) mutation.mutate(monitors);
  };

  return { restart, requestRestart, isPending: mutation.isPending };
}
