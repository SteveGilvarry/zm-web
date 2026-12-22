import { useDateTimeFormat, useServerTimeZone } from '@/features/config/useDateTimeFormat';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { Eye, X, Loader2, Archive, ArchiveRestore, Trash2, ChevronLeft, ChevronRight, Download, LayoutGrid, List } from 'lucide-react';
import { Link } from '@tanstack/react-router';

import { updateEvent, deleteEvent } from '@/api/events';
import type { FilterQuery } from '@/api/filters';
import { useToast } from '@/components/common/toastStore';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { usePerms } from '@/features/auth/usePerms';
import { cannotEditReason } from '@/features/auth/cannotEdit';
import { ExportEventsModal } from '@/features/events/ExportEventsModal';
import type { Monitor, ZmEvent } from '@/types';
import { fetchExportMatches } from './exportMatches';
import type { ReviewSearch } from './reviewLink';
import { eventsSearchFromQuery, exportSearchFromQuery } from './eventsLink';
import { useFilterPreview, CLIENT_PREVIEW_WINDOW } from './useFilterPreview';

interface MatchesPreviewProps {
  query: FilterQuery;
  monitors: Monitor[];
  /** Which of the draft's actions "Execute now" should apply. */
  actions: { archive: boolean; unarchive: boolean; delete: boolean };
  /** Legacy "View Matches" target (Montage Review framed by the terms). */
  reviewSearch?: ReviewSearch;
  /** Flat classic buttons instead of the modern skin's toggles. */
  variant?: 'modern' | 'classic';
}

/**
 * The legacy filter page's match buttons: List Matches (the events list on
 * these terms), View Matches (Montage Review), Export Matches and Execute.
 * "Preview matches" lists them inline as well, which is what Execute and
 * Export act on until the backend can run a filter (zm-api#30, #31). Matching is delegated to `useFilterPreview`, which uses the
 * backend preview endpoint when it can and says so when it cannot.
 *
 * Execute applies delete / archive / unarchive to the events currently
 * listed (one page in server mode), mirroring what the daemon would do for
 * them. The counts in the confirm prompt are for exactly that set.
 */
export function MatchesPreview({ query, monitors, actions, reviewSearch, variant = 'modern' }: MatchesPreviewProps) {
  const { t } = useTranslation();
  const { formatDateTime } = useDateTimeFormat();
  const timeZone = useServerTimeZone();
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const classic = variant === 'classic';

  const preview = useFilterPreview(query, { monitors, enabled: open });
  const listed = preview.items;

  const executeMutation = useMutation({
    mutationFn: async () => {
      for (const e of listed) {
        if (actions.delete) await deleteEvent(e.id);
        else if (actions.archive) await updateEvent(e.id, { archived: true });
        else if (actions.unarchive) await updateEvent(e.id, { archived: false });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['events'] });
      qc.invalidateQueries({ queryKey: ['filters', 'preview'] });
      toast.success(t('Applied to {{count}} event', { count: listed.length }));
    },
    onError: toast.apiError,
  });

  const hasAction = actions.archive || actions.unarchive || actions.delete;
  const { can } = usePerms();
  const canEditEvents = can('events', 'Edit');

  const runExecute = () => {
    if (listed.length === 0) {
      alert(t('No matches to act on.'));
      return;
    }
    const prompt = actions.delete
      ? t("Delete {{count}} listed events? This can't be undone.", { count: listed.length })
      : actions.archive
        ? t('Archive {{count}} listed events?', { count: listed.length })
        : t('Unarchive {{count}} listed events?', { count: listed.length });
    if (confirm(prompt)) executeMutation.mutate();
  };

  // Execute pressed before the matches were listed: list them, then ask.
  const executeWhenListed = useRef(false);
  useEffect(() => {
    if (!executeWhenListed.current || !open || preview.isLoading || preview.isFetching) return;
    executeWhenListed.current = false;
    runExecute();
  });

  const monitorName = (id: number) => monitors.find((m) => m.id === id)?.name ?? String(id);
  // Export Matches: the whole match set (first 500) into the Export dialog.
  const [exportSet, setExportSet] = useState<{ events: ZmEvent[]; total: number } | null>(null);
  const exportMutation = useMutation({
    mutationFn: () => fetchExportMatches(query, monitors, timeZone),
    onSuccess: setExportSet,
    onError: toast.apiError,
  });

  const btn = (active: boolean, tone: 'accent' | 'warn' | 'danger' = 'accent') => classic
    ? clsx(
      'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase border rounded-sm',
      tone === 'danger'
        ? 'bg-[#d9534f] border-[#d43f3a] text-white hover:bg-[#c9302c]'
        : active ? 'bg-[#286090] border-[#204d74] text-white' : 'bg-[#337ab7] border-[#2e6da4] text-white hover:bg-[#286090]',
      'disabled:opacity-50 disabled:cursor-not-allowed',
    )
    : clsx(
      'flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded border transition-colors',
      tone === 'danger'
        ? 'border-danger/40 text-danger hover:bg-danger/10'
        : tone === 'warn'
          ? 'border-warn/40 text-warn hover:bg-warn/10'
          : active
            ? 'border-accent/50 bg-accent/12 text-accent'
            : 'border-border-subtle bg-surface text-fg-muted hover:text-fg hover:border-border',
      'disabled:opacity-40 disabled:cursor-not-allowed',
    );

  const counter = () => {
    if (preview.isFetching && !preview.items.length) return t('loading…');
    if (preview.mode === 'server') {
      return t('{{count}} match (server preview)', { count: preview.total });
    }
    return t('{{matched}} of the last {{window}} match (client preview)', {
      matched: preview.total,
      window: preview.windowSize || CLIENT_PREVIEW_WINDOW,
    });
  };

  const executeButton = (disabledReason: string | undefined) => (
    <button
      type="button"
      onClick={() => {
        // Legacy enables Execute on the ticked actions alone
        // (filter.js:74-105); the matches it acts on are listed first.
        if (!open || preview.isFetching) {
          executeWhenListed.current = true;
          setOpen(true);
          return;
        }
        runExecute();
      }}
      disabled={disabledReason !== undefined || executeMutation.isPending}
      title={disabledReason}
      className={btn(false, actions.delete ? 'danger' : 'warn')}
    >
      {executeMutation.isPending
        ? <Loader2 size={11} className="animate-spin" />
        : actions.delete ? <Trash2 size={11} />
          : actions.unarchive && !actions.archive ? <ArchiveRestore size={11} /> : <Archive size={11} />}
      {t('Execute')}
    </button>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        {/* Legacy's List Matches (filter.js:161) opens the events list on
            the form's terms, unsaved edits included. */}
        <Link to="/events" search={eventsSearchFromQuery(query)} className={btn(false)} title={t('Open the events list on these conditions')}>
          <List size={11} />
          {t('List matches')}
        </Link>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={btn(open)}
        >
          {open ? <X size={11} /> : <Eye size={11} />}
          {open ? t('Hide matches') : t('Preview matches')}
        </button>

        {reviewSearch && (
          <Link to="/montagereview" search={reviewSearch} className={btn(false)} title={t('Open Montage Review framed by these conditions')}>
            <LayoutGrid size={11} />
            {t('View matches')}
          </Link>
        )}

        {/* Legacy's Export Matches (filter.js:178): the export view on these terms. */}
        {classic ? (
          <Link
            to="/events/export"
            search={exportSearchFromQuery(query)}
            title={t('Export the events these conditions match')}
            className={btn(false)}
          >
            <Download size={11} />
            {t('Export matches')}
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => exportMutation.mutate()}
            disabled={exportMutation.isPending}
            title={t('Export the events these conditions match')}
            className={btn(false)}
          >
            {exportMutation.isPending ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
            {t('Export matches')}
          </button>
        )}

        {classic ? (
          // Legacy draws Execute on every form, disabled until an action is
          // ticked and for anyone who cannot edit events (filter.js:79-111).
          executeButton(!canEditEvents
            ? cannotEditReason(t, t('Execute'), t('Events'))
            : !hasAction
              ? t('{{label}}: disabled because Archive, Unarchive or Delete is not ticked', { label: t('Execute') })
              : undefined)
        ) : hasAction && (
          <RequirePerm feature="events" level="Edit">
            {executeButton(undefined)}
          </RequirePerm>
        )}

        {open && (
          <span className="ms-1 text-xs text-fg-dim">
            {counter()}
          </span>
        )}
      </div>

      <ExportEventsModal
        isOpen={exportSet !== null}
        onClose={() => setExportSet(null)}
        ids={exportSet?.events.map((e) => e.id) ?? []}
        events={exportSet?.events}
        totalMatches={exportSet?.total}
        monitorName={monitorName}
        variant={variant}
      />

      {open && preview.mode === 'client' && (
        <p className="text-xs text-warn">
          {t('Server preview cannot run this filter ({{reasons}}); showing a best-effort match over the most recent events. The background daemon evaluates the full rule set.', {
            reasons: preview.reasons.join('; '),
          })}
          {preview.unevaluable.length > 0 && (
            <>
              {' '}
              {t('Treated as matching: {{attrs}}.', { attrs: preview.unevaluable.join(', ') })}
            </>
          )}
        </p>
      )}
      {open && preview.mode === 'server' && preview.notes.length > 0 && (
        <p className="text-xs text-fg-dim">{preview.notes.join('; ')}</p>
      )}
      {open && preview.error && (
        <p className="text-xs text-danger" role="alert">
          {t('Preview failed: {{message}}', { message: preview.error.message })}
        </p>
      )}

      {open && (
        <div className="border border-border-subtle rounded bg-surface overflow-hidden">
          {preview.isLoading ? (
            <div className="p-6 flex items-center justify-center gap-2 text-fg-dim text-xs">
              <Loader2 size={12} className="animate-spin" />
              {t('Loading candidate events…')}
            </div>
          ) : listed.length === 0 ? (
            <div className="p-6 text-center text-fg-dim text-xs">
              {t('No events match these conditions yet.')}
            </div>
          ) : (
            <ul className="divide-y divide-border-subtle max-h-60 overflow-y-auto">
              {listed.map((e) => (
                <li key={e.id} className="px-3 py-1 flex items-center gap-3 text-xs hover:bg-surface-2">
                  <Link
                    to="/events/$eventId"
                    params={{ eventId: String(e.id) }}
                    className="font-mono tabular-nums text-fg-muted hover:text-accent transition-colors"
                  >
                    #{e.id}
                  </Link>
                  <span className="text-fg truncate flex-1">{e.name}</span>
                  <span className="text-fg-dim">{e.cause}</span>
                  <span className="font-mono tabular-nums text-fg-muted whitespace-nowrap">
                    {e.start_date_time ? formatDateTime(e.start_date_time) : ''}
                  </span>
                  {e.archived === 1 && (
                    <span className="text-xs text-fg-dim">{t('archived')}</span>
                  )}
                </li>
              ))}
            </ul>
          )}

          {preview.mode === 'server' && preview.lastPage > 1 && (
            <div className="flex items-center justify-between px-3 py-1 border-t border-border-subtle text-xs text-fg-dim">
              <button
                type="button"
                onClick={() => preview.setPage(preview.page - 1)}
                disabled={preview.page <= 1}
                aria-label={t('Previous page')}
                className="p-1 rounded hover:text-fg disabled:opacity-40 transition-colors"
              >
                <ChevronLeft size={12} className="rtl:-scale-x-100" />
              </button>
              <span className="font-mono tabular-nums">
                {t('Page {{page}} of {{last}}', { page: preview.page, last: preview.lastPage })}
              </span>
              <button
                type="button"
                onClick={() => preview.setPage(preview.page + 1)}
                disabled={preview.page >= preview.lastPage}
                aria-label={t('Next page')}
                className="p-1 rounded hover:text-fg disabled:opacity-40 transition-colors"
              >
                <ChevronRight size={12} className="rtl:-scale-x-100" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
