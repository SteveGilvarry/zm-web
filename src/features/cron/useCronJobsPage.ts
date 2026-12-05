import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  createCronJob,
  deleteCronJob,
  listCronJobs,
  updateCronJob,
  type CronJob,
  type CronJobPayload,
  type CrontabStatus,
} from '@/api/cronJobs';
import { listServers } from '@/api/servers';
import { apiErrorMessage } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToast } from '@/components/common/toastStore';
import { usePerms } from '@/features/auth/usePerms';
import {
  cronFromPickers,
  cronToParts,
  describeSchedule,
  isValidCronCommand,
  isValidCronSpec,
  partsTime,
  type CronFrequency,
} from './schedule';

export const CRON_JOBS_KEY = ['cron-jobs'] as const;

/** Name, Command, When (pickers plus the cron field), Server, Enabled. */
export interface CronDraft {
  name: string;
  command: string;
  /** `''` is legacy's "(as the cron field below)": the pickers cannot draw the spec. */
  frequency: CronFrequency | '';
  time: string;
  /** What is saved. The pickers write into it; typing in it leaves them alone. */
  spec: string;
  /** "Enter as cron" disclosure. Opens itself for a spec the pickers cannot draw. */
  advancedOpen: boolean;
  /** `''` is Every server. */
  serverId: string;
  enabled: boolean;
}

export interface CronEditor {
  /** The task being edited; absent when adding. */
  job?: CronJob;
  draft: CronDraft;
}

/** Legacy's add defaults: every day at 03:00, enabled (`CronJob::$defaults`). */
const NEW_DRAFT: CronDraft = {
  name: '', command: '', frequency: 'daily', time: '03:00', spec: '0 3 * * *',
  advancedOpen: false, serverId: '', enabled: true,
};

function toDraft(job: CronJob): CronDraft {
  const parts = cronToParts(job.schedule);
  return {
    name: job.name,
    command: job.command,
    frequency: parts?.frequency ?? '',
    time: parts ? partsTime(parts) : '',
    spec: job.schedule,
    advancedOpen: !parts,
    serverId: job.server_id == null ? '' : String(job.server_id),
    enabled: job.enabled,
  };
}

function toPayload(d: CronDraft): CronJobPayload {
  const command = d.command.trim();
  return {
    // Legacy names an unnamed task after its command, cut to 64.
    name: (d.name.trim() || command).slice(0, 64),
    command,
    schedule: d.spec.trim(),
    server_id: d.serverId === '' ? null : Number(d.serverId),
    enabled: d.enabled,
  };
}

/**
 * Options → Scheduled Tasks (legacy `views/cron.php`, `ajax/modals/cronjob.php`,
 * `includes/actions/cron.php`): the task list with its Mark column, one modal
 * to add or edit, and Delete for the marked rows. Writes need System Edit.
 */
export function useCronJobsPage() {
  const { t } = useTranslation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { can } = usePerms();
  const canEdit = can('system', 'Edit');
  const toast = useToast();
  const queryClient = useQueryClient();

  const listQ = useQuery({ queryKey: CRON_JOBS_KEY, queryFn: listCronJobs, enabled: isAuthenticated });
  const serversQ = useQuery({
    queryKey: ['servers'],
    queryFn: () => listServers({ page: 1, page_size: 200 }),
    enabled: isAuthenticated,
  });

  /** Legacy orders by Id. */
  const jobs = useMemo(() => [...(listQ.data ?? [])].sort((a, b) => a.id - b.id), [listQ.data]);
  const servers = useMemo(() => serversQ.data?.items ?? [], [serversQ.data]);

  /** The Server column: a name, the bare id for a server since removed, or Every server. */
  const serverName = (id: number | null | undefined) => {
    if (id == null) return t('Every server');
    return servers.find((s) => s.id === id)?.name ?? String(id);
  };
  const when = (job: CronJob) => describeSchedule(t, job.schedule);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: CRON_JOBS_KEY });

  /** The row is saved even when the crontab is not, so say it will not run. */
  const reportCrontab = (crontab: CrontabStatus | null) => {
    if (crontab?.state !== 'failed') return false;
    const base = t('Saved, but the crontab could not be written, so this will not run. See the log for why.');
    toast.error(crontab.message ? `${base} ${crontab.message}` : base);
    return true;
  };

  /* ----- Add / edit modal ------------------------------------------------- */

  const [editor, setEditor] = useState<CronEditor | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const open = (next: CronEditor) => {
    setEditorError(null);
    setEditor(next);
  };
  const patch = (fn: (d: CronDraft) => Partial<CronDraft>) =>
    setEditor((e) => (e ? { ...e, draft: { ...e.draft, ...fn(e.draft) } } : e));

  /** Pickers write the cron field only when they describe a time, as legacy's `sync()`. */
  const fromPickers = (frequency: string, time: string): Partial<CronDraft> => {
    const built = cronFromPickers(frequency, time);
    return built === null ? {} : { spec: built };
  };

  const saveMutation = useMutation({
    mutationFn: (e: CronEditor) =>
      e.job ? updateCronJob(e.job.id, toPayload(e.draft)) : createCronJob(toPayload(e.draft)),
    onSuccess: (saved) => {
      if (!reportCrontab(saved.crontab)) toast.success(t('Scheduled task saved'));
      setEditor(null);
      invalidate();
    },
    onError: (err) => setEditorError(apiErrorMessage(err)),
  });

  const save = () => {
    if (!editor) return;
    const { draft } = editor;
    if (!isValidCronSpec(draft.spec)) {
      setEditorError(t('That is not a schedule this can run. Five cron fields are expected, for example "0 3 * * *".'));
      return;
    }
    if (!isValidCronCommand(draft.command)) {
      setEditorError(t('That is not a command this can run. It must not be empty, must stay on one line, and any percent sign must be written \\%.'));
      return;
    }
    setEditorError(null);
    saveMutation.mutate(editor);
  };

  /* ----- Mark and delete -------------------------------------------------- */

  const [marked, setMarked] = useState<Set<number>>(() => new Set());
  /** Rows that went away drop out of the selection. */
  const selectedIds = new Set(jobs.filter((j) => marked.has(j.id)).map((j) => j.id));
  const toggleMarked = (id: number) => setMarked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const toggleAll = () =>
    setMarked(selectedIds.size === jobs.length ? new Set() : new Set(jobs.map((j) => j.id)));

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const deleteMutation = useMutation({
    mutationFn: async (ids: number[]) => {
      let last: CrontabStatus | null = null;
      for (const id of ids) last = await deleteCronJob(id);
      return last;
    },
    onSuccess: (crontab, ids) => {
      if (!reportCrontab(crontab)) toast.success(t('Scheduled tasks deleted'));
      setMarked((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    },
    onError: (err) => toast.apiError(err),
    onSettled: () => {
      setConfirmingDelete(false);
      invalidate();
    },
  });

  return {
    isAuthenticated,
    canEdit,
    isLoading: listQ.isLoading,
    isError: listQ.isError,
    error: listQ.error,
    refetch: () => void listQ.refetch(),
    jobs,
    servers,
    serverName,
    when,

    editor,
    editorError,
    openNew: () => open({ draft: NEW_DRAFT }),
    openEdit: (job: CronJob) => open({ job, draft: toDraft(job) }),
    closeEditor: () => setEditor(null),
    setName: (name: string) => patch(() => ({ name })),
    setCommand: (command: string) => patch(() => ({ command })),
    setFrequency: (frequency: CronFrequency | '') =>
      patch((d) => ({ frequency, ...fromPickers(frequency, d.time) })),
    setTime: (time: string) => patch((d) => ({ time, ...fromPickers(d.frequency, time) })),
    setSpec: (spec: string) => patch(() => ({ spec })),
    setAdvancedOpen: (advancedOpen: boolean) => patch(() => ({ advancedOpen })),
    setServerId: (serverId: string) => patch(() => ({ serverId })),
    setEnabled: (enabled: boolean) => patch(() => ({ enabled })),
    save,
    isSaving: saveMutation.isPending,

    selectedIds,
    toggleMarked,
    toggleAll,
    confirmingDelete,
    requestDelete: () => setConfirmingDelete(true),
    cancelDelete: () => setConfirmingDelete(false),
    confirmDelete: () => {
      if (selectedIds.size > 0) deleteMutation.mutate([...selectedIds]);
    },
    isDeleting: deleteMutation.isPending,
  };
}
