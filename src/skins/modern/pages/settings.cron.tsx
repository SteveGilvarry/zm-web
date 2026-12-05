import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Loader2, Plus, Trash2 } from 'lucide-react';

import { AppShell } from '@/skins/AppShell';
import { Button } from '@/components/common/Button';
import { Checkbox } from '@/components/common/Checkbox';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Modal } from '@/components/common/Modal';
import { QueryState } from '@/components/common/QueryState';
import { Select } from '@/components/common/Select';
import { TextField } from '@/components/common/TextField';
import { fieldClasses, LABEL } from '@/components/common/styles';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { CRON_FREQUENCIES, frequencyLabel, type CronFrequency } from '@/features/cron/schedule';
import { useCronJobsPage } from '@/features/cron/useCronJobsPage';
import { useSiteTitle } from '@/features/settings/useSiteTitle';

const th = 'px-3 py-2 text-start text-xs font-medium text-fg-dim whitespace-nowrap';
const td = 'px-3 py-2';
/** The pickers sit in a sentence, "Every <day> at <time>", so they size to their content. */
const inlineField = fieldClasses('md').replace('w-full', 'w-auto');

/**
 * Settings → Scheduled Tasks, modern skin: commands cron runs from the web
 * user's crontab. One table with a select column for Delete, one dialog to
 * add or edit. Disabled tasks read dim; nothing else here is coloured.
 */
export default function SettingsCronPage() {
  const { t } = useTranslation();
  const p = useCronJobsPage();
  useSiteTitle(t('Scheduled Tasks'));

  if (!p.isAuthenticated) return null;

  const allMarked = p.jobs.length > 0 && p.selectedIds.size === p.jobs.length;

  return (
    <AppShell title={t('Scheduled Tasks')}>
      <main className="flex-1 p-6 overflow-auto">
        <RequirePerm feature="system" level="View" fallback="message">
          <div className="mx-auto w-full max-w-[1400px] space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="max-w-3xl">
                <h2 className="text-sm font-medium text-fg">{t('Scheduled Tasks')}</h2>
                <p className="text-xs text-fg-dim">
                  {t("Commands run on a schedule by cron, from the web user's own crontab. ZoneMinder rewrites only its own block there and leaves any other entries alone. These run as the web user, so adding one is the same level of trust as a filter that runs a command.")}
                </p>
              </div>
              {p.canEdit && (
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="danger" onClick={p.requestDelete} disabled={p.selectedIds.size === 0}>
                    <Trash2 size={14} aria-hidden />
                    {p.selectedIds.size > 0
                      ? t('Delete {{count}} selected', { count: p.selectedIds.size })
                      : t('Delete')}
                  </Button>
                  <Button size="sm" variant="primary" onClick={p.openNew}>
                    <Plus size={14} aria-hidden />
                    {t('Add a scheduled task')}
                  </Button>
                </div>
              )}
            </div>

            <div className="rounded border border-border-subtle overflow-hidden">
              <QueryState
                isLoading={p.isLoading}
                isError={p.isError}
                error={p.error}
                onRetry={p.refetch}
                empty={p.jobs.length === 0}
                emptyMessage={t('No scheduled tasks yet.')}
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border-subtle">
                        {p.canEdit && (
                          <th className={clsx(th, 'w-8')}>
                            <Checkbox aria-label={t('Select all')} checked={allMarked} onChange={p.toggleAll} />
                          </th>
                        )}
                        <th className={th}>{t('Name')}</th>
                        <th className={th}>{t('When')}</th>
                        <th className={th}>{t('Command')}</th>
                        <th className={th}>{t('Server')}</th>
                        <th className={th}>{t('Enabled')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {p.jobs.map((job) => (
                        <tr key={job.id} className={clsx('hover:bg-surface-2 transition-colors', !job.enabled && 'text-fg-dim')}>
                          {p.canEdit && (
                            <td className={td}>
                              <Checkbox
                                aria-label={t('Select {{name}}', { name: job.name })}
                                checked={p.selectedIds.has(job.id)}
                                onChange={() => p.toggleMarked(job.id)}
                              />
                            </td>
                          )}
                          <td className={clsx(td, 'font-medium', job.enabled && 'text-fg')}>
                            {p.canEdit ? (
                              <button type="button" onClick={() => p.openEdit(job)}
                                aria-label={t('Edit {{name}}', { name: job.name })}
                                className="text-start hover:text-accent hover:underline">
                                {job.name}
                              </button>
                            ) : job.name}
                          </td>
                          <td className={td} title={job.schedule}>{p.when(job)}</td>
                          <td className={clsx(td, 'font-mono text-xs')}>{job.command}</td>
                          <td className={td}>{p.serverName(job.server_id)}</td>
                          <td className={td}>{job.enabled ? t('Yes') : t('No')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </QueryState>
            </div>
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

function CronJobForm({ p }: { p: ReturnType<typeof useCronJobsPage> }) {
  const { t } = useTranslation();
  const d = p.editor!.draft;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        p.save();
      }}
    >
      <TextField label={t('Name')} maxLength={64} value={d.name} onChange={(e) => p.setName(e.target.value)} />
      <TextField
        label={t('Command')}
        required
        className="[&_input]:font-mono"
        placeholder="/usr/local/bin/my-script.sh"
        value={d.command}
        onChange={(e) => p.setCommand(e.target.value)}
        hint={t('Run as the web user. A literal percent sign must be written \\%, because cron treats an unescaped one as the end of the command.')}
      />

      <fieldset className="space-y-2">
        <legend className={LABEL}>{t('When')}</legend>
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          <span>{t('Every')}</span>
          <select aria-label={t('Frequency')} value={d.frequency} className={inlineField}
            onChange={(e) => p.setFrequency(e.target.value as CronFrequency | '')}>
            {d.frequency === '' && <option value="">{t('(as the cron field below)')}</option>}
            {CRON_FREQUENCIES.map((f) => <option key={f} value={f}>{frequencyLabel(t, f)}</option>)}
          </select>
          <span>{t('at')}</span>
          <input type="time" aria-label={t('Time')} value={d.time} className={inlineField}
            onChange={(e) => p.setTime(e.target.value)} />
        </div>
        <details open={d.advancedOpen}
          onToggle={(e) => p.setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer text-xs text-fg-dim">{t('Enter as cron')}</summary>
          <TextField
            aria-label={t('Cron schedule')}
            className="mt-2 max-w-xs [&_input]:font-mono"
            required
            value={d.spec}
            onChange={(e) => p.setSpec(e.target.value)}
            hint={t('Set by the pickers, or type five cron fields directly for anything they cannot express.')}
          />
        </details>
      </fieldset>

      <Select label={t('Server')} value={d.serverId} onChange={(e) => p.setServerId(e.target.value)}>
        <option value="">{t('Every server')}</option>
        {p.servers.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
      </Select>
      <Checkbox label={t('Enabled')} checked={d.enabled} onChange={(e) => p.setEnabled(e.target.checked)} />

      {p.editorError && (
        <div role="alert" className="rounded border border-danger/30 bg-danger/10 p-2 text-xs text-danger">
          {p.editorError}
        </div>
      )}
      <div className="flex items-center justify-end gap-3">
        <Button onClick={p.closeEditor}>{t('Cancel')}</Button>
        <Button type="submit" variant="primary" disabled={p.isSaving}>
          {p.isSaving && <Loader2 size={14} className="animate-spin" aria-hidden />}
          {t('Save')}
        </Button>
      </div>
    </form>
  );
}
