import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { CirclePlus, Trash2 } from 'lucide-react';

import { AppShell } from '@/skins/AppShell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Modal } from '@/components/common/Modal';
import { QueryState } from '@/components/common/QueryState';
import type { CronJob } from '@/api/cronJobs';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { CRON_FREQUENCIES, frequencyLabel, type CronFrequency } from '@/features/cron/schedule';
import { useCronJobsPage } from '@/features/cron/useCronJobsPage';
import { useSiteTitle } from '@/features/settings/useSiteTitle';
import { ClassicButton, ClassicTable, classicInput, classicLink, classicTd, classicTh } from '../components/settings/primitives';

/** Legacy centres this table's headings. */
const th = classicTh.replace('text-start', 'text-center');

/**
 * Options → Scheduled Tasks, classic skin: legacy `views/cron.php`. A page of
 * its own (the Options tab redirects to it), so no options rail, as legacy.
 * Name and When open the task modal for an editor; Delete takes the marked rows.
 */
export default function ClassicSettingsCronPage() {
  const { t } = useTranslation();
  const p = useCronJobsPage();
  useSiteTitle(t('Scheduled Tasks'));

  if (!p.isAuthenticated) return null;

  const cell = (job: CronJob, text: string) => (p.canEdit
    ? <button type="button" onClick={() => p.openEdit(job)} className={clsx(classicLink, 'text-start')}>{text}</button>
    : text);

  return (
    <AppShell title={t('Scheduled Tasks')}>
      <main className="flex-1 p-4 overflow-auto bg-white">
        <RequirePerm feature="system" level="View" fallback="message">
          <div className="space-y-3">
            <h2 className="text-center text-base font-semibold text-zinc-900">{t('Scheduled Tasks')}</h2>
            <p className="text-center text-sm text-zinc-800">
              {t("Commands run on a schedule by cron, from the web user's own crontab. ZoneMinder rewrites only its own block there and leaves any other entries alone. These run as the web user, so adding one is the same level of trust as a filter that runs a command.")}
            </p>
            <div className="flex justify-end gap-2">
              <ClassicButton tone="primary" onClick={p.openNew} disabled={!p.canEdit}>
                <CirclePlus size={16} aria-hidden />
                {t('Add a scheduled task')}
              </ClassicButton>
              <ClassicButton tone="danger" onClick={p.requestDelete} disabled={!p.canEdit || p.selectedIds.size === 0}>
                <Trash2 size={16} aria-hidden />
                {t('Delete')}
              </ClassicButton>
            </div>
            <QueryState isLoading={p.isLoading} isError={p.isError} error={p.error} onRetry={p.refetch}>
              <ClassicTable>
                <thead>
                  <tr>
                    <th className={th}>{t('Mark')}</th>
                    <th className={th}>{t('Name')}</th>
                    <th className={th}>{t('When')}</th>
                    <th className={th}>{t('Command')}</th>
                    <th className={th}>{t('Server')}</th>
                    <th className={th}>{t('Enabled')}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.jobs.length === 0 && (
                    <tr>
                      <td colSpan={6} className={clsx(classicTd, 'text-zinc-500')}>{t('No scheduled tasks yet.')}</td>
                    </tr>
                  )}
                  {p.jobs.map((job) => (
                    <tr key={job.id} className="even:bg-zinc-50">
                      <td className={classicTd}>
                        <input
                          type="checkbox"
                          aria-label={t('Mark {{name}}', { name: job.name })}
                          checked={p.selectedIds.has(job.id)}
                          disabled={!p.canEdit}
                          onChange={() => p.toggleMarked(job.id)}
                        />
                      </td>
                      <td className={classicTd}>{cell(job, job.name)}</td>
                      <td className={classicTd} title={job.schedule}>{cell(job, p.when(job))}</td>
                      <td className={classicTd}><code className="text-xs text-[#c7254e]">{job.command}</code></td>
                      <td className={classicTd}>{p.serverName(job.server_id)}</td>
                      <td className={classicTd}>{job.enabled ? t('Yes') : t('No')}</td>
                    </tr>
                  ))}
                </tbody>
              </ClassicTable>
            </QueryState>
          </div>
        </RequirePerm>
      </main>

      {p.editor && p.canEdit && (
        <Modal
          isOpen
          onClose={p.closeEditor}
          title={p.editor.job
            ? t('Edit scheduled task - {{name}}', { name: p.editor.job.name })
            : t('Add a scheduled task')}
        >
          <CronJobForm p={p} />
        </Modal>
      )}

      <ConfirmDialog
        isOpen={p.confirmingDelete}
        onClose={p.cancelDelete}
        onConfirm={p.confirmDelete}
        title={t('Delete Confirmation')}
        message={t('Delete the selected scheduled tasks?')}
        confirmText={t('Delete')}
        variant="danger"
        isLoading={p.isDeleting}
      />
    </AppShell>
  );
}

/** Legacy `ajax/modals/cronjob.php`, row for row. */
function CronJobForm({ p }: { p: ReturnType<typeof useCronJobsPage> }) {
  const { t } = useTranslation();
  const d = p.editor!.draft;
  const rowTh = 'py-1.5 pe-3 text-start align-top font-semibold text-zinc-800 whitespace-nowrap';
  const help = 'mt-1 text-xs text-zinc-500';

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        p.save();
      }}
      className="space-y-3"
    >
      <table className="text-sm">
        <tbody>
          <tr>
            <th scope="row" className={rowTh}><label htmlFor="cron-name">{t('Name')}</label></th>
            <td className="py-1.5">
              <input id="cron-name" maxLength={64} size={40} value={d.name}
                onChange={(e) => p.setName(e.target.value)} className={classicInput} />
            </td>
          </tr>
          <tr>
            <th scope="row" className={rowTh}><label htmlFor="cron-command">{t('Command')}</label></th>
            <td className="py-1.5">
              <input id="cron-command" size={60} required value={d.command} placeholder="/usr/local/bin/my-script.sh"
                aria-describedby="cron-command-help"
                onChange={(e) => p.setCommand(e.target.value)} className={clsx(classicInput, 'w-full font-mono')} />
              <div id="cron-command-help" className={help}>
                {t('Run as the web user. A literal percent sign must be written \\%, because cron treats an unescaped one as the end of the command.')}
              </div>
            </td>
          </tr>
          <tr>
            <th scope="row" className={rowTh}>{t('When')}</th>
            <td className="py-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span>{t('Every')}</span>
                <select aria-label={t('Frequency')} value={d.frequency} className={classicInput}
                  onChange={(e) => p.setFrequency(e.target.value as CronFrequency | '')}>
                  {d.frequency === '' && <option value="">{t('(as the cron field below)')}</option>}
                  {CRON_FREQUENCIES.map((f) => <option key={f} value={f}>{frequencyLabel(t, f)}</option>)}
                </select>
                <span>{t('at')}</span>
                <input type="time" aria-label={t('Time')} value={d.time} className={classicInput}
                  onChange={(e) => p.setTime(e.target.value)} />
              </div>
              <details open={d.advancedOpen} className="mt-2"
                onToggle={(e) => p.setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}>
                <summary className="cursor-pointer text-zinc-500">{t('Enter as cron')}</summary>
                <input aria-label={t('Cron schedule')} size={18} required value={d.spec}
                  aria-describedby="cron-spec-help"
                  onChange={(e) => p.setSpec(e.target.value)} className={clsx(classicInput, 'mt-1 font-mono')} />
                <div id="cron-spec-help" className={help}>
                  {t('Set by the pickers, or type five cron fields directly for anything they cannot express.')}
                </div>
              </details>
            </td>
          </tr>
          <tr>
            <th scope="row" className={rowTh}><label htmlFor="cron-server">{t('Server')}</label></th>
            <td className="py-1.5">
              <select id="cron-server" value={d.serverId} onChange={(e) => p.setServerId(e.target.value)} className={classicInput}>
                <option value="">{t('Every server')}</option>
                {p.servers.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
              </select>
            </td>
          </tr>
          <tr>
            <th scope="row" className={rowTh}><label htmlFor="cron-enabled">{t('Enabled')}</label></th>
            <td className="py-1.5">
              <input id="cron-enabled" type="checkbox" checked={d.enabled} onChange={(e) => p.setEnabled(e.target.checked)} />
            </td>
          </tr>
        </tbody>
      </table>
      {p.editorError && <p role="alert" className="text-sm text-red-700">{p.editorError}</p>}
      <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200">
        <ClassicButton type="submit" tone="primary" disabled={p.isSaving}>{t('Save')}</ClassicButton>
        <ClassicButton onClick={p.closeEditor}>{t('Cancel')}</ClassicButton>
      </div>
    </form>
  );
}
