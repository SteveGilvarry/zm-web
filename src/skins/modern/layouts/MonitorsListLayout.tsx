import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import {
  Search,
  Grid3X3,
  Table2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Plus,
  Filter,
  Columns3,
  ArrowDownUp,
  Download,
  GripVertical,
  RotateCw,
  Wifi,
  X,
} from 'lucide-react';
import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { Checkbox } from '@/components/common/Checkbox';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { MonitorEditor } from '@/features/monitors/editor/MonitorEditor';
import { MonitorFilterBar } from '@/features/monitors/MonitorFilterBar';
import { consoleColumnLabel } from '@/features/console/consoleColumns';
import { ScanNetworkButton } from '@/features/console/ScanNetworkButton';
import { useRestartMonitors } from '@/features/console/restartMonitors';
import { MONITORS_TABLE_COLUMNS } from '@/features/monitors/monitorsTable';
import {
  MONITORS_STATUS_FILTERS,
  useMonitorsListPage,
  type MonitorsListPageState,
  type MonitorsStatusFilter,
} from '@/features/monitors/useMonitorsListPage';
import { ToolbarDisclosure } from '../components/ToolbarDisclosure';
import { useDocumentTitle } from './useDocumentTitle';

const field = clsx(
  'bg-surface border border-border-subtle rounded',
  'text-fg placeholder:text-fg-faint',
  'focus:outline-none focus:border-accent transition-colors',
);
const toolBtn = 'p-1.5 rounded text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
const noop = () => {};

/**
 * Monitors list — the modern frame.
 *
 * One query line at the top (search, status, filters, view, columns, sort
 * reset, refresh, add), the selection line while rows are checked, the
 * table or the camera grid filling everything below, and a status bar
 * carrying the count, the page size and the pager (docs/DESIGN.md).
 */
export function MonitorsListLayout({
  renderMonitors,
}: {
  renderMonitors: (state: MonitorsListPageState) => ReactNode;
}) {
  const { t } = useTranslation();
  const state = useMonitorsListPage();
  useDocumentTitle(t('Monitors'));
  const restart = useRestartMonitors();
  const {
    isAuthenticated, isLoading, isError, error, monitors, matching, rows, totalPages, page, setPage,
    viewMode, setViewMode, searchQuery, setSearchQuery, statusFilter, setStatusFilter, filterCount,
    isVisible, toggleColumn, resetColumns, isDefaultSort, resetSort, pageSize, setPageSize, pageSizeOptions,
    selectedIds, clearSelection, editChecked, selectChecked, canSelect, sortMode, toggleSortMode, exportMonitors, exporting,
    addSeed, openAdd, closeAdd, refetch,
  } = state;

  const statusLabel = (status: MonitorsStatusFilter): string => {
    switch (status) {
      case 'all': return t('All');
      case 'active': return t('Active');
      case 'inactive': return t('Inactive');
      case 'streaming': return t('Streaming');
    }
  };

  if (!isAuthenticated) return null;

  const first = rows.length === 0 ? 0 : pageSize > 0 ? (page - 1) * pageSize + 1 : 1;
  const last = first === 0 ? 0 : first + rows.length - 1;

  return (
    <AppShell title={t('Monitors')}>
      <main className="flex-1 min-h-0 min-w-0 flex flex-col">
        {/* The query line: everything you change often, in one row. On a
            phone it wraps to a second line rather than pushing Columns and
            Add monitor off screen; the disclosures' panels hang below it, so
            it cannot scroll sideways instead. */}
        <div className="relative flex flex-wrap items-center gap-2 px-3 py-1.5 min-h-11 shrink-0 border-b border-border-subtle bg-surface">
          <div className="relative shrink-0">
            <Search className="absolute start-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-fg-faint" aria-hidden />
            <input
              type="search"
              placeholder={t('Search monitors...')}
              aria-label={t('Search monitors')}
              title={t('Name, source or path')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className={clsx(field, 'ps-7 pe-2 py-1 w-44 text-sm')}
            />
          </div>

          <div
            role="group"
            aria-label={t('Status filter')}
            className="shrink-0 flex items-center gap-0.5 rounded border border-border-subtle p-0.5"
          >
            {MONITORS_STATUS_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
                className={clsx(
                  'px-2 py-0.5 rounded text-xs transition-colors',
                  statusFilter === status ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
                )}
              >
                {statusLabel(status)}
              </button>
            ))}
          </div>

          <ToolbarDisclosure label={t('Filters')} icon={Filter} count={filterCount}>
            <MonitorFilterBar monitors={monitors} onChange={noop} />
          </ToolbarDisclosure>

          {/* Wraps inside itself on a phone, so a new button cannot push the
              page sideways. */}
          <div className="ms-auto flex flex-wrap items-center justify-end gap-2 min-w-0">
            <div
              role="group"
              aria-label={t('View')}
              className="flex items-center gap-0.5 rounded border border-border-subtle p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label={t('Table view')}
                aria-pressed={viewMode === 'table'}
                className={clsx(
                  'p-1 rounded transition-colors',
                  viewMode === 'table' ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
                )}
              >
                <Table2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label={t('Grid view')}
                aria-pressed={viewMode === 'grid'}
                className={clsx(
                  'p-1 rounded transition-colors',
                  viewMode === 'grid' ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
                )}
              >
                <Grid3X3 className="w-4 h-4" />
              </button>
            </div>

            {viewMode === 'table' && (
              // On a phone the panel hangs from the query line's end, not the
              // button's, so its 22rem stay on screen.
              <ToolbarDisclosure label={t('Columns')} icon={Columns3} align="end" className="max-sm:static">
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="sr-only">{t('Columns')}</legend>
                  {MONITORS_TABLE_COLUMNS.map((key) => (
                    <Checkbox
                      key={key}
                      label={consoleColumnLabel(t, key)}
                      checked={isVisible(key)}
                      onChange={() => toggleColumn(key)}
                    />
                  ))}
                </fieldset>
                <button
                  type="button"
                  onClick={resetColumns}
                  className="mt-3 text-xs text-fg-dim hover:text-fg hover:underline"
                >
                  {t('Reset columns')}
                </button>
              </ToolbarDisclosure>
            )}

            <button
              type="button"
              onClick={resetSort}
              disabled={isDefaultSort}
              aria-label={t('Reset to default sort order')}
              title={t('Reset to default sort order')}
              className={toolBtn}
            >
              <ArrowDownUp className="w-4 h-4" />
            </button>

            {/* Legacy console SORT: drag rows to change the sequence. Editors only. */}
            {viewMode === 'table' && canSelect && (
              <button
                type="button"
                onClick={toggleSortMode}
                aria-pressed={sortMode}
                aria-label={t('Sort')}
                title={t('Drag rows to change the sequence')}
                className={clsx(
                  'flex items-center gap-1.5 px-2 py-1 rounded text-xs border transition-colors',
                  sortMode ? 'border-accent bg-accent/15 text-accent' : 'border-border-subtle text-fg hover:border-accent',
                )}
              >
                <GripVertical size={12} aria-hidden />
                <span className="max-sm:hidden">{t('Sort')}</span>
              </button>
            )}

            {/* Legacy console EXPORT: every monitor's config as JSON. */}
            <button
              type="button"
              onClick={exportMonitors}
              disabled={exporting}
              aria-label={t('Export monitors as JSON')}
              title={t('Export monitors as JSON')}
              className={toolBtn}
            >
              <Download className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={refetch}
              aria-label={t('Refresh')}
              title={t('Refresh')}
              className={toolBtn}
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            <RequirePerm feature="monitors" level="Edit">
              {/* Legacy console SCAN NETWORK: find ONVIF cameras on the LAN. */}
              <ScanNetworkButton
                trigger={(open) => (
                  <button
                    type="button"
                    onClick={open}
                    aria-label={t('Scan Network')}
                    title={t('Find ONVIF cameras on the network')}
                    className="flex items-center gap-1.5 px-2 py-1 rounded text-xs border border-border-subtle text-fg hover:border-accent transition-colors"
                  >
                    <Wifi size={12} aria-hidden />
                    <span className="max-sm:hidden">{t('Scan Network')}</span>
                  </button>
                )}
              />
              <button
                type="button"
                onClick={openAdd}
                className="flex items-center gap-1.5 px-2 py-1 rounded text-xs bg-accent text-accent-fg hover:bg-accent-dim transition-colors"
              >
                <Plus size={12} aria-hidden />
                {t('Add monitor')}
              </button>
            </RequirePerm>
          </div>
        </div>

        {/* The selection line: what the checked rows can do. */}
        {selectedIds.size > 0 && (
          <div
            role="toolbar"
            aria-label={t('Selected monitors')}
            className="flex items-center gap-2 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface-2 text-xs"
          >
            <span className="text-fg">
              {t('{{count}} selected', { count: selectedIds.size })}
            </span>
            {/* Legacy console EDIT: one row's editor, or the page that sets several at once. */}
            <button
              type="button"
              onClick={editChecked}
              className="px-2 py-1 rounded border border-border-subtle text-fg hover:border-accent transition-colors"
            >
              {t('Edit')}
            </button>
            <button
              type="button"
              onClick={selectChecked}
              title={t('Show only the checked monitors')}
              className="px-2 py-1 rounded border border-border-subtle text-fg hover:border-accent transition-colors"
            >
              {t('Select')}
            </button>
            {/* Legacy console RESTART: restart each checked monitor's capture daemon. */}
            <button
              type="button"
              onClick={() => restart.requestRestart(monitors.filter((m) => selectedIds.has(m.id)))}
              disabled={restart.isPending}
              title={t('Restart the capture daemon of each checked monitor')}
              className="flex items-center gap-1 px-2 py-1 rounded border border-border-subtle text-fg hover:border-accent transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RotateCw size={12} aria-hidden />
              {t('Restart')}
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="ms-auto flex items-center gap-1 px-2 py-1 rounded text-fg-dim hover:text-fg transition-colors"
            >
              <X size={12} aria-hidden />
              {t('Clear selection')}
            </button>
          </div>
        )}

        {/* The rows own the remaining height and scroll inside it, so the
            query line and the pager stay put. */}
        <div className={clsx('flex-1 min-h-0 overflow-auto', viewMode === 'grid' && 'p-3')}>
          <QueryState
            isLoading={isLoading}
            isError={isError}
            error={error}
            onRetry={refetch}
            empty={rows.length === 0}
            emptyMessage={monitors.length === 0 ? t('No monitors found') : t('Try adjusting your filters')}
          >
            {renderMonitors(state)}
          </QueryState>
        </div>

        {/* Status bar: what this page is showing, and how to leave it. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 shrink-0 border-t border-border-subtle bg-surface text-xs text-fg-dim">
          <span>
            {t('Showing {{first}} to {{last}} of {{count}} monitor', { first, last, count: matching.length })}
          </span>
          {matching.length < monitors.length && (
            <span>{t('({{total}} total)', { total: monitors.length })}</span>
          )}

          <div className="ms-auto flex items-center gap-3">
            <label className="flex items-center gap-1">
              {t('Per page')}
              <select
                aria-label={t('Monitors per page')}
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className={clsx(field, 'px-1 py-0.5 text-xs cursor-pointer')}
              >
                {pageSizeOptions.map((n) => (
                  <option key={n} value={n}>{n === 0 ? t('All') : n}</option>
                ))}
              </select>
            </label>

            {totalPages > 1 && (
              <nav aria-label={t('Pagination')} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPage(page - 1)}
                  disabled={page === 1}
                  aria-label={t('Previous page')}
                  className={clsx(
                    'p-1 rounded border border-border-subtle transition-colors',
                    page === 1 ? 'text-fg-faint cursor-not-allowed' : 'text-fg hover:border-accent',
                  )}
                >
                  <ChevronLeft className="w-4 h-4 rtl:-scale-x-100" />
                </button>

                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                  let pageNum: number;
                  if (totalPages <= 5 || page <= 3) {
                    pageNum = i + 1;
                  } else if (page >= totalPages - 2) {
                    pageNum = totalPages - 4 + i;
                  } else {
                    pageNum = page - 2 + i;
                  }

                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setPage(pageNum)}
                      aria-label={t('Page {{n}}', { n: pageNum })}
                      aria-current={page === pageNum ? 'page' : undefined}
                      className={clsx(
                        'w-7 h-7 rounded text-xs tabular-nums transition-colors',
                        page === pageNum
                          ? 'bg-accent text-accent-fg'
                          : 'border border-border-subtle text-fg-muted hover:text-fg hover:border-accent',
                      )}
                    >
                      {pageNum}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setPage(page + 1)}
                  disabled={page === totalPages}
                  aria-label={t('Next page')}
                  className={clsx(
                    'p-1 rounded border border-border-subtle transition-colors',
                    page === totalPages ? 'text-fg-faint cursor-not-allowed' : 'text-fg hover:border-accent',
                  )}
                >
                  <ChevronRight className="w-4 h-4 rtl:-scale-x-100" />
                </button>
              </nav>
            )}
          </div>
        </div>
      </main>

      {addSeed && <MonitorEditor seed={addSeed} onClose={closeAdd} />}
    </AppShell>
  );
}
