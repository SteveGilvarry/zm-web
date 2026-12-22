import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, RefreshCw } from 'lucide-react';

import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { formatDurationHms } from '@/features/events/duration';
import { EXPORT_MAX_EVENTS, EXPORT_PART_KEYS, saveBlob } from '@/features/events/eventMedia';
import { MediaButton, MediaStatus } from '@/features/events/mediaDialogParts';
import { useEventsExportPage, type ExportColumnKey } from '@/features/events/useEventsExportPage';
import { formatBytes } from '@/lib/format';
import type { ZmEvent } from '@/types';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

const TEXT_COLUMNS: ReadonlySet<ExportColumnKey> = new Set(['name', 'monitor', 'cause', 'time']);

/**
 * `/events/export`, modern skin. The events list and the filter page export
 * through a dialog here; this page serves the same URL classic links to.
 */
export default function EventsExportPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Export'));
  const s = useEventsExportPage();
  const { form } = s;
  const { status } = form;
  const { formatDateTime } = useDateTimeFormat();

  if (!s.isAuthenticated) return null;

  const cell = (key: ExportColumnKey, e: ZmEvent): ReactNode => {
    switch (key) {
      case 'id': return (
        <Link to="/events/$eventId" params={{ eventId: String(e.id) }} className="text-accent hover:underline">{e.id}</Link>
      );
      case 'name': return e.archived === 1 ? t('{{name}} (archived)', { name: e.name }) : e.name;
      case 'monitor': return s.monitorName(e.monitor_id);
      case 'cause': return <span title={e.notes ?? undefined}>{e.cause}</span>;
      case 'time': return e.start_date_time ? formatDateTime(e.start_date_time) : '';
      case 'duration': return formatDurationHms(e.length);
      case 'frames': return e.frames ?? 0;
      case 'alarm_frames': return e.alarm_frames ?? 0;
      case 'tot_score': return e.tot_score;
      case 'avg_score': return e.avg_score;
      case 'max_score': return e.max_score ?? 0;
      case 'disk_space': return formatBytes(e.disk_space ?? 0);
    }
  };

  return (
    <AppShell title={t('Export')}>
      <main className="flex-1 min-h-0 flex flex-col">
        <div className="flex items-center gap-3 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface">
          <Link to="/events" className="inline-flex items-center gap-1.5 text-xs text-fg-dim hover:text-fg transition-colors">
            <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
            {t('Events')}
          </Link>
          <span className="text-sm text-fg">{t('{{count}} events', { count: s.events.length })}</span>
          <span className="text-xs text-fg-dim font-mono tabular-nums">{formatBytes(s.diskTotal)}</span>
          <button
            type="button"
            onClick={s.refetch}
            aria-label={t('Refresh')}
            title={t('Refresh')}
            className="ms-auto p-1.5 rounded text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors"
          >
            <RefreshCw className="w-4 h-4" aria-hidden />
          </button>
        </div>

        {(s.matched > EXPORT_MAX_EVENTS || s.recentOnly) && (
          <p role="note" data-testid="export-cap-notice" className="shrink-0 px-3 py-1.5 border-b border-border-subtle bg-warn/10 text-warn text-sm">
            {s.recentOnly
              ? t('The server cannot list these conditions, so only matches among the most recent events are here.')
              : t('{{total}} events match; only the first {{max}} can be exported at once. Narrow the selection to export the rest.', {
                total: s.matched, max: EXPORT_MAX_EVENTS,
              })}
          </p>
        )}

        <div className="flex-1 min-h-0 overflow-auto p-3">
          <QueryState
            isLoading={s.isLoading}
            isError={!!s.error}
            error={s.error}
            onRetry={s.refetch}
            empty={s.events.length === 0}
            emptyMessage={t('No events selected for export.')}
          >
            <table data-testid="export-events" className="w-full text-sm text-fg">
              <thead>
                <tr className="border-b border-border-subtle text-xs text-fg-dim">
                  {s.columns.map((c) => {
                    const active = s.sortField === c.sort;
                    return (
                      <th
                        key={c.key}
                        scope="col"
                        aria-sort={active ? (s.sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                        className={clsx('px-2 py-1.5 font-medium whitespace-nowrap', TEXT_COLUMNS.has(c.key) ? 'text-start' : 'text-end')}
                      >
                        <button type="button" onClick={() => s.onSort(c.sort)} className={clsx('hover:text-fg transition-colors', active && 'text-fg')}>
                          {c.label}
                          <span aria-hidden>{active ? (s.sortDir === 'asc' ? ' ▲' : ' ▼') : ''}</span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {s.events.map((e) => (
                  <tr key={e.id} className="border-b border-border-subtle hover:bg-surface-2">
                    {s.columns.map((c) => (
                      <td
                        key={c.key}
                        className={clsx('px-2 py-1', TEXT_COLUMNS.has(c.key) ? 'text-start' : 'text-end font-mono tabular-nums')}
                      >
                        {cell(c.key, e)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </QueryState>
        </div>

        <div className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 border-t border-border-subtle bg-surface text-sm text-fg">
          <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1" disabled={status.kind === 'running'}>
            <legend className="sr-only">{t('Export Options')}</legend>
            {EXPORT_PART_KEYS.map((p) => (
              <label key={p} className="flex items-center gap-1.5">
                <input type="checkbox" checked={form.parts[p]} onChange={() => form.togglePart(p)} />
                {form.labels[p]}
              </label>
            ))}
          </fieldset>
          <span className="text-xs text-fg-dim">{t('One zip archive. zm-api has no tar or compression setting.')}</span>
          <span className="ms-auto flex items-center gap-2">
            {status.kind === 'running' && <MediaStatus tone="busy">{t('Exporting…')}</MediaStatus>}
            {status.kind === 'done' && (
              <>
                <MediaStatus tone="ok">{t('Export Succeeded')}</MediaStatus>
                <MediaButton variant="modern" onClick={() => saveBlob(status.blob, status.filename)}>{t('Download')}</MediaButton>
              </>
            )}
            {status.kind === 'error' && <MediaStatus tone="error">{t('Export Failed')}: {status.message}</MediaStatus>}
            <MediaButton variant="modern" primary onClick={() => void form.run()} disabled={!form.canExport || s.isLoading}>
              {t('Export')}
            </MediaButton>
          </span>
        </div>
      </main>
    </AppShell>
  );
}
