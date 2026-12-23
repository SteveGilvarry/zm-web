import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, RefreshCw } from 'lucide-react';

import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { usePerms } from '@/features/auth/usePerms';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { formatDurationHms } from '@/features/events/duration';
import { EventCauseCell } from '@/features/events/EventCauseCell';
import { EXPORT_MAX_EVENTS, EXPORT_PART_KEYS, saveBlob } from '@/features/events/eventMedia';
import { MediaStatus } from '@/features/events/mediaDialogParts';
import { useEventsExportPage, type ExportColumnKey } from '@/features/events/useEventsExportPage';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import { humanFilesize } from '@/lib/format';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import type { ZmEvent } from '@/types';
import {
  ClassicButton, ClassicPageTitle, ClassicTable, ClassicTbody, ClassicTd, ClassicTh, ClassicThead,
} from '../components/events/primitives';
import { classicLink } from '../components/events/styles';

/**
 * Legacy `?view=export`, classic skin (`views/export.php`): Back and Refresh
 * over "Export Options", the events that would go in, the five parts, the
 * format and compression, Export, then the result and a Download button.
 * zm-api only builds zips, so Tar and Use Compression show disabled.
 */
export default function ClassicEventsExportPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Export'));
  const s = useEventsExportPage();
  const { form } = s;
  const { status } = form;
  const { can } = usePerms();
  const canGoBack = useCanGoBack();
  const { formatDateTime } = useDateTimeFormat();

  if (!s.isAuthenticated) return null;

  const zipOnly = t('zm-api builds zip archives only');
  const cell = (key: ExportColumnKey, e: ZmEvent): ReactNode => {
    const params = { eventId: String(e.id) };
    const star = e.archived === 1 ? '*' : '';
    switch (key) {
      case 'id': return <Link to="/events/$eventId" params={params} className={classicLink}>{e.id}{star}</Link>;
      case 'name': return <Link to="/events/$eventId" params={params} className={classicLink}>{e.name}{star}</Link>;
      case 'monitor': return can('monitors', 'Edit')
        ? <Link to="/monitors/$monitorId" params={{ monitorId: String(e.monitor_id) }} search={{ edit: true }} className={classicLink}>{s.monitorName(e.monitor_id)}</Link>
        : s.monitorName(e.monitor_id);
      // Legacy's eDetailLink: the cause opens the event's details, its notes are the tooltip.
      case 'cause': return <span title={e.notes ?? undefined}><EventCauseCell event={e} showNotes={false} /></span>;
      case 'time': return e.start_date_time && (e.end_date_time
        ? t('{{start}} until {{end}}', { start: formatDateTime(e.start_date_time), end: formatDateTime(e.end_date_time) })
        : formatDateTime(e.start_date_time));
      case 'duration': return formatDurationHms(e.length);
      case 'frames': return <Link to="/events/$eventId/frames" params={params} className={classicLink}>{e.frames ?? 0}</Link>;
      case 'alarm_frames': return <Link to="/events/$eventId/frames" params={params} className={classicLink}>{e.alarm_frames ?? 0}</Link>;
      case 'tot_score': return e.tot_score;
      case 'avg_score': return e.avg_score;
      case 'max_score': return e.max_score ?? 0;
      case 'disk_space': return humanFilesize(e.disk_space ?? 0);
    }
  };
  const showDisk = s.columns.some((c) => c.key === 'disk_space');

  return (
    <AppShell title={t('Export')}>
      <main className="flex-1 overflow-auto bg-white text-zinc-900 px-4 py-2 space-y-3 text-sm">
        <div className="flex items-center gap-1.5">
          <ClassicButton onClick={() => window.history.back()} disabled={!canGoBack} title={t('Back')} aria-label={t('Back')}>
            <ArrowLeft size={14} className="rtl:-scale-x-100" />
          </ClassicButton>
          <ClassicButton onClick={s.refetch} title={t('Refresh')} aria-label={t('Refresh')}>
            <RefreshCw size={14} />
          </ClassicButton>
        </div>
        <ClassicPageTitle>{t('Export Options')}</ClassicPageTitle>

        <QueryState isLoading={s.isLoading} isError={!!s.error} error={s.error} onRetry={s.refetch}>
          <div className="space-y-3">
            <p>{t('Export the following {{count}} events:', { count: s.events.length })}</p>
            {s.matched > EXPORT_MAX_EVENTS && (
              <p role="note" className="text-warn" data-testid="export-cap-notice">
                {t('{{total}} events match; only the first {{max}} can be exported at once. Narrow the selection to export the rest.', {
                  total: s.matched, max: EXPORT_MAX_EVENTS,
                })}
              </p>
            )}
            {s.recentOnly && (
              <p role="note" className="text-warn">
                {t('The server cannot list these conditions, so only matches among the most recent events are here.')}
              </p>
            )}
            <ClassicTable testId="export-events">
              <ClassicThead>
                <tr>
                  {s.columns.map((c) => (
                    <ClassicTh key={c.key} sortable active={s.sortField === c.sort} dir={s.sortDir} onSort={() => s.onSort(c.sort)}>
                      {c.label}
                    </ClassicTh>
                  ))}
                </tr>
              </ClassicThead>
              <ClassicTbody>
                {s.events.map((e) => (
                  <tr key={e.id}>
                    {s.columns.map((c) => <ClassicTd key={c.key}>{cell(c.key, e)}</ClassicTd>)}
                  </tr>
                ))}
              </ClassicTbody>
              <tfoot>
                <tr className="font-semibold">
                  <ClassicTd colSpan={showDisk ? s.columns.length - 1 : s.columns.length}>
                    {t('{{count}} events', { count: s.events.length })}
                  </ClassicTd>
                  {showDisk && <ClassicTd>{humanFilesize(s.diskTotal)}</ClassicTd>}
                </tr>
              </tfoot>
            </ClassicTable>
          </div>
        </QueryState>

        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <fieldset className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-2" disabled={status.kind === 'running'}>
            <legend className="sr-only">{t('Export Options')}</legend>
            {EXPORT_PART_KEYS.map((p) => (
              <label key={p} className="flex items-center gap-2">
                {form.labels[p]}
                <input type="checkbox" checked={form.parts[p]} onChange={() => form.togglePart(p)} />
              </label>
            ))}
          </fieldset>
          <div className="space-y-2">
            <fieldset className="flex items-center gap-3">
              <legend className="float-start me-2">{t('Export File Format')}</legend>
              <label className="flex items-center gap-1" title={zipOnly}>
                <input type="radio" name="exportFormat" value="tar" disabled />{t('Tar')}
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="exportFormat" value="zip" checked readOnly />{t('Zip')}
              </label>
              <span className="text-xs text-zinc-600">{zipOnly}</span>
            </fieldset>
            <fieldset className="flex items-center gap-3">
              <legend className="float-start me-2">{t('Use Compression')}</legend>
              <label className="flex items-center gap-1" title={t('zm-api has no compression setting')}>
                <input type="radio" name="exportCompress" value="1" disabled />{t('Yes')}
              </label>
              <label className="flex items-center gap-1">
                <input type="radio" name="exportCompress" value="0" checked readOnly />{t('No')}
              </label>
              <span className="text-xs text-zinc-600">{t('zm-api has no compression setting')}</span>
            </fieldset>
          </div>
        </div>

        <ClassicButton tone="primary" onClick={() => void form.run()} disabled={!form.canExport || s.isLoading}>
          {t('Export')}
        </ClassicButton>
        {status.kind === 'running' && <MediaStatus tone="busy">{t('Exporting…')}</MediaStatus>}
        {status.kind === 'done' && (
          <>
            <MediaStatus tone="ok">{t('Export Succeeded')} ({status.filename})</MediaStatus>
            <ClassicButton onClick={() => saveBlob(status.blob, status.filename)}>{t('Download')}</ClassicButton>
          </>
        )}
        {status.kind === 'error' && (
          <MediaStatus tone="error">{t('Export Failed')}: {status.message}</MediaStatus>
        )}
      </main>
    </AppShell>
  );
}
