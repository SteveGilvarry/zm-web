import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown, ChevronLeft, ChevronRight, Columns3, Download, List, Maximize2, Plus, RefreshCw, Trash2,
} from 'lucide-react';
import { useRef, useState } from 'react';

import { AppShell } from '@/skins/AppShell';
import { ColumnMenu } from '@/components/common/ColumnMenu';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { ExportMenu } from '@/components/common/ExportMenu';
import { QueryState } from '@/components/common/QueryState';
import { iconButtonClasses } from '@/components/common/styles';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { useDateRangeFormat } from '@/features/reports/datetime';
import { formatInterval } from '@/features/reports/interval';
import { useDocumentTitle } from '../layouts/useDocumentTitle';
import {
  REPORTS_ALL_PAGE_SIZE,
  REPORTS_PAGE_SIZES,
  useCreateReportForm,
  useReportsListPage,
  type ReportColumn,
  type ReportsListPageState,
} from '@/features/reports/useReportsListPage';
import { useHiddenColumns } from '@/hooks/useHiddenColumns';
import { useIsFullscreen } from '@/hooks/useIsFullscreen';

const COLUMNS = ['name', 'filter', 'range', 'interval'] as const satisfies readonly ReportColumn[];

const field = clsx(
  'bg-surface border border-border-subtle rounded px-2 py-1 text-sm',
  'text-fg placeholder:text-fg-faint',
  'focus:outline-none focus:border-accent transition-colors',
);

/**
 * Reports list — the modern skin.
 *
 * One action line, then the saved-reports table owning the rest of the
 * height, then a status bar (docs/DESIGN.md). The create form drops in
 * under the line rather than pushing the table off screen. The table shows
 * every report until the pagination switch is on.
 */
export default function ReportsListPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Reports'));
  const s = useReportsListPage({ paginated: false });
  const formatDateRange = useDateRangeFormat();
  const cols = useHiddenColumns('zm-web.reports.hiddenColumns', COLUMNS);
  const tableRef = useRef<HTMLDivElement>(null);
  const isFullscreen = useIsFullscreen(tableRef);
  const [confirming, setConfirming] = useState(false);
  const { reports, filters, filterLookup, showCreate, selectedIds } = s;

  if (!s.isAuthenticated) return null;

  const colLabel = { name: t('Name'), filter: t('Filter'), range: t('Range'), interval: t('Interval') };
  const filterName = (id: number) => filterLookup.get(id) ?? `#${id}`;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void tableRef.current?.requestFullscreen?.();
  };

  return (
    <AppShell title={t('Reports')}>
      <main className="flex-1 min-h-0 flex flex-col">
        <div className="flex items-center gap-2 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface">
          <span className="text-sm text-fg-muted">{t('Saved reports')}</span>
          <input
            type="search"
            value={s.search}
            onChange={(e) => s.setSearch(e.target.value)}
            placeholder={t('Search')}
            aria-label={t('Search')}
            className={clsx(field, 'ms-3 w-48')}
          />
          <span className="ms-auto" />
          <button
            onClick={s.refetch}
            aria-label={t('Refresh')}
            title={t('Refresh')}
            className="inline-flex p-1 rounded text-fg-dim hover:text-fg transition-colors"
          >
            <RefreshCw size={12} aria-hidden />
          </button>
          <button
            type="button"
            onClick={s.togglePagination}
            aria-pressed={s.paginated}
            aria-label={t('Pagination')}
            title={t('Pagination')}
            className={iconButtonClasses('ghost', 'sm')}
          >
            <List size={14} aria-hidden />
          </button>
          <ColumnMenu
            label={t('Columns')}
            columns={COLUMNS.map((key) => ({ key, label: colLabel[key] }))}
            visible={cols.visible}
            onToggle={cols.toggle}
            triggerClassName={iconButtonClasses('ghost', 'sm')}
          >
            <Columns3 size={14} aria-hidden />
          </ColumnMenu>
          <ExportMenu
            label={t('Export data')}
            disabled={s.pageRows.length === 0}
            onExport={(format) => s.exportTable(format, cols.visible, {
              name: (r) => r.name ?? '',
              filter: (r) => (r.filter_id != null ? filterName(r.filter_id) : ''),
              range: (r) => (r.start_date_time || r.end_date_time ? formatDateRange(r.start_date_time, r.end_date_time) : ''),
              interval: (r) => formatInterval(t, r.interval),
            })}
            triggerClassName={iconButtonClasses('ghost', 'sm')}
          >
            <Download size={14} aria-hidden />
            <ChevronDown size={12} aria-hidden />
          </ExportMenu>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-pressed={isFullscreen}
            aria-label={t('Fullscreen')}
            title={t('Fullscreen')}
            className={iconButtonClasses('ghost', 'sm')}
          >
            <Maximize2 size={14} aria-hidden />
          </button>
          <RequirePerm feature="events" level="Edit">
            {selectedIds.size > 0 && (
              <button
                onClick={() => setConfirming(true)}
                disabled={s.isDeleting}
                className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-danger hover:bg-surface-2 transition-colors disabled:opacity-50"
              >
                <Trash2 size={12} aria-hidden />
                {t('Delete {{count}} selected', { count: selectedIds.size })}
              </button>
            )}
            <button
              onClick={s.toggleCreate}
              aria-expanded={showCreate}
              className={clsx(
                'flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors',
                showCreate ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
              )}
            >
              <Plus size={12} aria-hidden />
              {t('New report')}
            </button>
          </RequirePerm>
        </div>

        {showCreate && (
          <div className="shrink-0 border-b border-border-subtle bg-surface px-3 py-3">
            <CreateReportForm filters={filters} onCreated={s.onCreated} />
          </div>
        )}

        {/* The table is the page: it scrolls under its own pinned header. */}
        <div ref={tableRef} className="flex-1 min-h-0 overflow-auto p-3 bg-bg">
          <QueryState
            isLoading={s.isLoading}
            isError={s.isError}
            error={s.error}
            onRetry={s.refetch}
            empty={s.filteredReports.length === 0}
            emptyMessage={s.search ? t('No reports match your search') : t('No reports yet. Create one to start.')}
          >
            <div className="overflow-x-auto rounded border border-border-subtle bg-surface">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-surface border-b border-border-subtle">
                  <tr>
                    <th scope="col" className="w-8 px-3 py-2 text-start">
                      <input
                        type="checkbox"
                        aria-label={t('Select all')}
                        checked={reports.length > 0 && selectedIds.size === reports.length}
                        onChange={s.toggleAll}
                        className="accent-accent"
                      />
                    </th>
                    {cols.visible.map((key) => (
                      <th key={key} scope="col" className="px-3 py-2 text-start text-xs font-medium text-fg-dim">{colLabel[key]}</th>
                    ))}
                    <th scope="col" className="w-10 px-3 py-2 text-end"></th>
                  </tr>
                </thead>
                <tbody>
                  {s.pageRows.map((r) => (
                    <tr key={r.id} className="border-b border-border-subtle last:border-0 hover:bg-surface-2 transition-colors">
                      <td className="px-3 py-1">
                        <input
                          type="checkbox"
                          aria-label={t('Mark {{name}}', { name: r.name || `#${r.id}` })}
                          checked={selectedIds.has(r.id)}
                          onChange={() => s.toggleSelected(r.id)}
                          className="accent-accent"
                        />
                      </td>
                      {cols.isVisible('name') && (
                        <td className="px-3 py-1">
                          <Link
                            to="/reports/$reportId"
                            params={{ reportId: String(r.id) }}
                            className="text-fg hover:text-accent transition-colors"
                          >
                            {r.name || <span className="text-fg-dim italic">{t('untitled')}</span>}
                          </Link>
                        </td>
                      )}
                      {cols.isVisible('filter') && (
                        <td className="px-3 py-1 text-fg-muted">
                          {r.filter_id != null
                            ? filterName(r.filter_id)
                            : <span className="text-fg-dim">—</span>}
                        </td>
                      )}
                      {cols.isVisible('range') && (
                        <td className="px-3 py-1 font-mono tabular-nums text-fg-muted whitespace-nowrap">
                          {formatDateRange(r.start_date_time, r.end_date_time)}
                        </td>
                      )}
                      {cols.isVisible('interval') && (
                        <td className="px-3 py-1 font-mono tabular-nums text-fg-muted">
                          {formatInterval(t, r.interval)}
                        </td>
                      )}
                      <td className="px-3 py-1 text-end">
                        <RequirePerm feature="events" level="Edit">
                          <button
                            onClick={() => {
                              if (confirm(t('Delete report "{{name}}"?', { name: r.name ?? `#${r.id}` }))) {
                                s.remove(r.id);
                              }
                            }}
                            aria-label={t('Delete report')}
                            className="inline-flex p-1 rounded text-fg-dim hover:text-danger hover:bg-surface-3 transition-colors"
                          >
                            <Trash2 size={14} />
                          </button>
                        </RequirePerm>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </QueryState>
        </div>

        <div className="flex items-center gap-3 px-3 py-2 shrink-0 border-t border-border-subtle bg-surface text-xs text-fg-dim">
          <span>{t('{{count}} report', { count: reports.length })}</span>
          {s.paginated && <Pager s={s} />}
        </div>
      </main>

      <ConfirmDialog
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => {
          s.removeSelected();
          setConfirming(false);
        }}
        title={t('Delete reports')}
        message={t('Are you sure you wish to delete the selected reports?')}
        confirmText={t('Delete')}
        variant="danger"
        isLoading={s.isDeleting}
      />
    </AppShell>
  );
}

function Pager({ s }: { s: ReportsListPageState }) {
  const { t } = useTranslation();
  const [jump, setJump] = useState('');
  const step = iconButtonClasses('ghost', 'sm');
  return (
    <div className="ms-auto flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1.5">
        {t('Rows per page')}
        <select
          value={s.pageSize}
          onChange={(e) => s.setPageSize(Number(e.target.value))}
          className={field}
        >
          {REPORTS_PAGE_SIZES.map((n) => (
            <option key={n} value={n}>{n === REPORTS_ALL_PAGE_SIZE ? t('All') : n}</option>
          ))}
        </select>
      </label>
      <button type="button" onClick={() => s.setPage(s.page - 1)} disabled={s.page <= 1} aria-label={t('Previous page')} className={step}>
        <ChevronLeft size={14} className="rtl:-scale-x-100" aria-hidden />
      </button>
      <span className="tabular-nums">{t('Page {{page}} of {{total}}', { page: s.page, total: s.totalPages })}</span>
      <button type="button" onClick={() => s.setPage(s.page + 1)} disabled={s.page >= s.totalPages} aria-label={t('Next page')} className={step}>
        <ChevronRight size={14} className="rtl:-scale-x-100" aria-hidden />
      </button>
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const n = Math.round(Number(jump));
          if (n >= 1) s.setPage(Math.min(n, s.totalPages));
          setJump('');
        }}
      >
        <input
          inputMode="numeric"
          value={jump}
          onChange={(e) => setJump(e.target.value)}
          aria-label={t('Jump to page')}
          className={clsx(field, 'w-14')}
        />
        <button type="submit" className="px-2 py-1 rounded text-xs text-fg-muted hover:text-fg hover:bg-surface-2 transition-colors">
          {t('Go')}
        </button>
      </form>
    </div>
  );
}

function CreateReportForm({
  filters,
  onCreated,
}: {
  filters: Array<{ id: number; name: string }>;
  onCreated: () => void;
}) {
  const { t } = useTranslation();
  const f = useCreateReportForm(onCreated);

  return (
    <form onSubmit={f.submit} className="flex flex-wrap items-end gap-3">
      <Field label={t('Name')}>
        <input
          value={f.name}
          onChange={(e) => f.setName(e.target.value)}
          placeholder={t('Weekly motion report')}
          // ZoneMinder's Reports.Name is varchar(30); the API turns anything
          // longer into a 500 rather than a validation error (zm-api #52).
          maxLength={30}
          className={clsx(field, 'w-56')}
        />
      </Field>
      <Field label={t('Filter')}>
        <select
          value={f.filterId}
          onChange={(e) => f.setFilterId(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
          className={clsx(field, 'w-48 cursor-pointer')}
        >
          <option value="">{t('— none —')}</option>
          {filters.map((fl) => (
            <option key={fl.id} value={fl.id}>{fl.name}</option>
          ))}
        </select>
      </Field>
      <Field label={t('Start')}>
        <input
          type="datetime-local"
          value={f.start}
          onChange={(e) => f.setStart(e.target.value)}
          className={field}
        />
      </Field>
      <Field label={t('End')}>
        <input
          type="datetime-local"
          value={f.end}
          onChange={(e) => f.setEnd(e.target.value)}
          className={field}
        />
      </Field>
      <Field label={t('Interval (seconds)')}>
        <input
          type="number"
          min={0}
          value={f.interval}
          onChange={(e) => f.setInterval(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
          placeholder={t('seconds (blank = one-off)')}
          className={clsx(field, 'w-48')}
        />
      </Field>

      <button
        type="submit"
        disabled={f.pending}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-accent text-accent-fg text-xs font-medium hover:bg-accent-dim transition-colors disabled:opacity-50"
      >
        <Plus size={12} aria-hidden />
        {t('Create report')}
      </button>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-fg-dim">
      {label}
      {children}
    </label>
  );
}
