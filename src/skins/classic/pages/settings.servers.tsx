import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import type { TFunction } from 'i18next';

import { AppShell } from '@/skins/AppShell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Modal } from '@/components/common/Modal';
import { QueryState } from '@/components/common/QueryState';
import { usePerms } from '@/features/auth/usePerms';
import type { Server } from '@/api/servers';
import { useServersPage, type ServerRow } from '@/features/servers/useServersPage';
import { useServerForm, type ServerTextField } from '@/features/servers/useServerForm';
import { SERVER_DAEMONS, type ServerDaemon } from '@/features/servers/serverFields';
import { CPU_LOAD_ERROR, serverStatusTone, type LoadTone, type ServerLoadSummary } from '@/features/servers/serverStats';
import { humanFilesize } from '@/lib/format';
import { useOptionsTabs } from '@/features/settings/useOptionsTabs';
import { useSiteTitle } from '@/features/settings/useSiteTitle';
import { OptionsRail } from '../components/settings/OptionsRail';
import { ClassicButton, ClassicTable, classicInput, classicLink, classicTd, classicTh } from '../components/settings/primitives';

const input = classicInput;

/** `RunStats` … `RunEventNotification` in `lang/en_gb.php`. */
function classicDaemonLabels(t: TFunction): Record<ServerDaemon, string> {
  return {
    zmstats: t('Run Stats Process'),
    zmaudit: t('Run Audit Process'),
    zmtrigger: t('Run Trigger Process'),
    zmeventnotification: t('Run Event Notification Process'),
  };
}

/** Mark, Id, Name, Url, three paths, Status, Monitors, load, memory, swap, four daemon flags. */
const COLUMN_COUNT = 16;

/**
 * Options → Servers — classic skin, legacy `_options_servers.php`: Add New
 * Server and Delete over the table, a Mark column, and every cell a link
 * that opens the server modal for an editor.
 */
export default function ClassicSettingsServersPage() {
  const { t, i18n } = useTranslation();
  const s = useServersPage();
  const tabs = useOptionsTabs();
  const { can } = usePerms();
  useSiteTitle(t('Servers'));
  const canEdit = can('system', 'Edit');
  const daemonLabels = classicDaemonLabels(t);

  if (!s.isAuthenticated) return null;

  const num = (v: number | null) =>
    v == null ? '—' : v.toLocaleString(i18n.language, { maximumFractionDigits: 2 });

  return (
    <AppShell title={t('Servers')}>
      <main className="flex-1 p-4 overflow-auto bg-zinc-50">
        <div className="max-w-screen-2xl mx-auto space-y-4">
          <h1 className="text-xl text-zinc-800 font-semibold">{t('Options')}</h1>
          <div className="flex items-start gap-4">
            <OptionsRail tabs={tabs} active="servers" />
            <div className="flex-1 min-w-0 space-y-3">
              <div className="flex items-center gap-2">
                <ClassicButton onClick={s.openCreate} disabled={!canEdit}>{t('Add New Server')}</ClassicButton>
                <ClassicButton tone="danger" onClick={s.requestDeleteMarked} disabled={!canEdit || s.selectedIds.size === 0}>
                  {t('Delete')}
                </ClassicButton>
              </div>
              {s.statsError && (
                <p role="alert" className="text-xs text-amber-700">
                  {t('Load columns unavailable: {{message}}', { message: s.statsError })}
                </p>
              )}
              <QueryState
                isLoading={s.isLoading}
                isError={s.isError}
                error={s.error}
                onRetry={s.refetch}
                empty={s.rows.length === 0 && !s.localLoad}
                emptyMessage={t('No servers registered. The default install is single-node.')}
              >
                <ClassicTable>
                  <thead>
                    <tr>
                      <th className={clsx(classicTh, 'w-8')}>
                        <input
                          type="checkbox"
                          aria-label={t('Select all')}
                          disabled={!canEdit || s.rows.length === 0}
                          checked={s.rows.length > 0 && s.selectedIds.size === s.rows.length}
                          onChange={s.toggleAll}
                        />
                      </th>
                      <th className={clsx(classicTh, 'text-end')}>{t('Id')}</th>
                      <th className={classicTh}>{t('Name')}</th>
                      <th className={classicTh}>{t('Url')}</th>
                      <th className={classicTh}>{t('Path To Index')}</th>
                      <th className={classicTh}>{t('Path To ZMS')}</th>
                      <th className={classicTh}>{t('Path To Api')}</th>
                      <th className={classicTh}>{t('Status')}</th>
                      <th className={clsx(classicTh, 'text-end')}>{t('Monitors')}</th>
                      <th className={clsx(classicTh, 'text-end')}>{t('CPU Load')}</th>
                      <th className={clsx(classicTh, 'text-end')}>{t('Free/Total Memory')}</th>
                      <th className={clsx(classicTh, 'text-end')}>{t('Free/Total Swap')}</th>
                      {SERVER_DAEMONS.map((d) => (
                        <th key={d} className={classicTh}>{daemonLabels[d]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {s.rows.length === 0 && (
                      <tr>
                        <td colSpan={COLUMN_COUNT} className={clsx(classicTd, 'py-6 text-center text-zinc-500')}>
                          {t('No servers registered. The default install is single-node.')}
                        </td>
                      </tr>
                    )}
                    {s.rows.map((row) => (
                      <ServerTableRow
                        key={row.server.id}
                        row={row}
                        num={num}
                        canEdit={canEdit}
                        marked={s.selectedIds.has(row.server.id)}
                        onMark={() => s.toggleSelected(row.server.id)}
                        onEdit={() => s.startEdit(row.server)}
                      />
                    ))}
                    {s.localLoad && (
                      <tr className="text-zinc-600">
                        <td className={classicTd} />
                        <td className={clsx(classicTd, 'italic')} colSpan={7}>
                          {t('This host')}
                          <span className="ms-1 text-[10px] not-italic text-zinc-400">
                            ({t('stats recorded without a server id')})
                          </span>
                        </td>
                        <td className={clsx(classicTd, 'text-end')}>—</td>
                        <LoadTds load={s.localLoad} num={num} />
                        {SERVER_DAEMONS.map((d) => <td key={d} className={classicTd}>—</td>)}
                      </tr>
                    )}
                  </tbody>
                </ClassicTable>
              </QueryState>
            </div>
          </div>
        </div>
      </main>

      <Modal
        isOpen={s.formOpen && canEdit}
        onClose={s.cancelEdit}
        title={s.editing ? t('Server - {{name}}', { name: s.editing.name }) : t('New Server')}
      >
        <ServerForm key={s.editing?.id ?? 'new'} editing={s.editing} onSaved={s.onSaved} onCancel={s.cancelEdit} />
      </Modal>

      <ConfirmDialog
        isOpen={!!s.deleteTarget || s.deleteMarked}
        onClose={s.cancelDelete}
        onConfirm={s.confirmDelete}
        title={t('Delete server')}
        message={s.deleteTarget
          ? t('Delete server "{{name}}"?', { name: s.deleteTarget.name })
          : t('Delete {{count}} marked server?', { count: s.selectedIds.size })}
        confirmText={t('Delete')}
        variant="danger"
        isLoading={s.isDeleting}
      />
    </AppShell>
  );
}

type Num = (v: number | null) => string;

/** One legacy server row: every cell opens the server modal for an editor. */
function ServerTableRow({ row, num, canEdit, marked, onMark, onEdit }: {
  row: ServerRow;
  num: Num;
  canEdit: boolean;
  marked: boolean;
  onMark: () => void;
  onEdit: () => void;
}) {
  const { t } = useTranslation();
  const { server, monitorCount, load, url } = row;
  const mono = clsx(classicTd, 'font-mono text-xs');
  const cell = (content: ReactNode) =>
    canEdit ? <button type="button" onClick={onEdit} className={clsx(classicLink, 'text-start')}>{content}</button> : content;

  return (
    <tr>
      <td className={classicTd}>
        <input
          type="checkbox"
          aria-label={t('Mark {{name}}', { name: server.name })}
          checked={marked}
          disabled={!canEdit}
          onChange={onMark}
        />
      </td>
      <td className={clsx(mono, 'text-end tabular-nums')}>{cell(server.id)}</td>
      <td className={classicTd}>{cell(server.name)}</td>
      <td className={mono}>{cell(url ?? '')}</td>
      <td className={mono}>{cell(server.path_to_index || '')}</td>
      <td className={mono}>{cell(server.path_to_zms || '')}</td>
      <td className={mono}>{cell(server.path_to_api || '')}</td>
      <td className={clsx(classicTd, 'text-xs')}>{cell(<StatusText status={server.status} />)}</td>
      <td className={clsx(classicTd, 'text-end font-mono tabular-nums')}>{cell(monitorCount)}</td>
      <LoadTds load={load} num={num} />
      {row.daemons.map(({ daemon, enabled }) => (
        <td key={daemon} className={clsx(classicTd, 'text-xs')}>{cell(enabled ? t('yes') : t('no'))}</td>
      ))}
    </tr>
  );
}

/** Legacy paints CpuLoad > 5 and free mem/swap under 10 % (or no total) red. */
const TONE_CLS: Record<LoadTone, string> = {
  ok: '',
  warn: 'text-amber-700',
  error: 'text-red-700 font-semibold',
  none: 'text-zinc-400',
};

/** `human_filesize(free) / human_filesize(total)`; red when the total is unknown or free is under 10 %. */
function freeTotal(free: number | null, total: number | null): { text: string; tone: LoadTone } {
  if (free == null && total == null) return { text: '—', tone: 'none' };
  const tone: LoadTone = !total || (free ?? 0) / total < 0.1 ? 'error' : 'ok';
  return { text: `${humanFilesize(free ?? 0)} / ${humanFilesize(total ?? 0)}`, tone };
}

function LoadTds({ load, num }: { load: ServerLoadSummary | null; num: Num }) {
  const cell = clsx(classicTd, 'text-end font-mono tabular-nums whitespace-nowrap');
  const cpuLoad = load?.cpuLoad ?? null;
  const cpuTone: LoadTone = cpuLoad == null ? 'none' : cpuLoad > CPU_LOAD_ERROR ? 'error' : 'ok';
  const mem = freeTotal(load?.freeMem ?? null, load?.totalMem ?? null);
  const swap = freeTotal(load?.freeSwap ?? null, load?.totalSwap ?? null);
  return (
    <>
      <td className={clsx(cell, TONE_CLS[cpuTone])} data-tone={cpuTone}>{num(cpuLoad)}</td>
      <td className={clsx(cell, TONE_CLS[mem.tone])} data-tone={mem.tone}>{mem.text}</td>
      <td className={clsx(cell, TONE_CLS[swap.tone])} data-tone={swap.tone}>{swap.text}</td>
    </>
  );
}

function StatusText({ status }: { status: string }) {
  const { t } = useTranslation();
  const tone = serverStatusTone(status);
  return (
    <span className={clsx('font-semibold', tone === 'ok' ? 'text-green-700' : tone === 'down' ? 'text-red-700' : 'text-zinc-500')}>
      {tone === 'ok' ? t('Running') : tone === 'down' ? t('Not running') : t('Unknown')}
    </span>
  );
}

function ServerForm({ editing, onSaved, onCancel }: { editing: Server | null; onSaved: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const f = useServerForm(editing, onSaved);
  const daemonLabels = classicDaemonLabels(t);

  /* Legacy's Servers modal, row for row (`web/ajax/modals/server.php`). It
     has no Status and no coordinates: zmstats owns the first, and an edit
     leaves both as they are. */
  const textRow = (field: ServerTextField, label: string) => (
    <>
      <label htmlFor={`srv-${field}`} className="font-semibold">{label}</label>
      <input id={`srv-${field}`} type="text" value={f.text[field]} onChange={(e) => f.setTextField(field, e.target.value)} className={input} />
    </>
  );
  return (
    <form onSubmit={f.submit} className="space-y-2">
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 items-center text-sm text-zinc-800 max-w-xl">
        <label htmlFor="srv-name" className="font-semibold">{t('Name')}</label>
        <input id="srv-name" type="text" maxLength={64} value={f.name} onChange={(e) => f.setName(e.target.value)} className={input} />

        <label htmlFor="srv-protocol" className="font-semibold">{t('Protocol')}</label>
        <input id="srv-protocol" type="text" value={f.protocol} onChange={(e) => f.setProtocol(e.target.value)} className={input} />

        {textRow('hostname', t('Hostname'))}

        <label htmlFor="srv-port" className="font-semibold">{t('Port')}</label>
        <input id="srv-port" type="number" step={1} min={1} max={65535} value={f.port} onChange={(e) => f.setPort(e.target.value)} className={input} />

        {textRow('path_to_index', t('Path To Index'))}
        {textRow('path_to_zms', t('Path To ZMS'))}
        {textRow('path_to_api', t('Path To Api'))}

        {SERVER_DAEMONS.map((daemon) => (
          <Fragment key={daemon}>
            <span id={`srv-${daemon}`} className="font-semibold">{daemonLabels[daemon]}</span>
            <span role="radiogroup" aria-labelledby={`srv-${daemon}`} className="inline-flex items-center gap-3">
              {([[true, t('Yes')], [false, t('No')]] as const).map(([on, label]) => (
                <label key={label} className="inline-flex items-center gap-1">
                  <input
                    type="radio"
                    name={`newServer[${daemon}]`}
                    checked={f.daemons[daemon] === on}
                    onChange={() => f.setDaemon(daemon, on)}
                  />
                  {label}
                </label>
              ))}
            </span>
          </Fragment>
        ))}
      </div>
      {f.error && <p role="alert" className="text-xs text-red-700">{t('Save failed: {{message}}', { message: f.error })}</p>}
      <div className="flex justify-end gap-2 pt-2">
        <ClassicButton type="submit" tone="primary" disabled={f.submitDisabled}>{t('Save')}</ClassicButton>
        <ClassicButton onClick={onCancel}>{t('Cancel')}</ClassicButton>
      </div>
    </form>
  );
}
