import { useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, RefreshCw, RotateCcw, Filter, FilterX, Maximize2, List, History, Tags,
} from 'lucide-react';
import { ClassicExportMenu } from '@/skins/classic/components/ExportMenu';
import { timelineLink } from '@/features/events/timelineLink';
import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import { BulkActionBar } from '@/features/events/BulkActionBar';
import { ClassicEventsTable } from '@/features/events/ClassicEventsTable';
import { ColumnChooser } from '@/features/events/ColumnChooser';
import {
  useEventsListPage, EVENTS_ALL_PAGE_SIZE, type ArchivedFilter,
} from '@/features/events/useEventsListPage';
import { useNoteTypeOptions } from '@/features/events/noteTypes';
import { tagPickFromOption } from '@/features/events/tagFilter';
import { EventsTermsBanner } from '@/features/events/EventsTermsBanner';
import { useCanGoBack } from '@/features/nav/useCanGoBack';
import { useUiStore } from '@/stores/ui';
import { useLegacyDateTimeFormat } from '@/features/config/useLegacyDateTimeFormat';
import { humanFilesize } from '@/lib/format';
import { ClassicButton, ClassicClearableInput, ClassicFilterField, ClassicPager } from '@/skins/classic/components/events/primitives';
import { ClassicChosen } from '@/skins/classic/components/Chosen';

/**
 * Events list — classic skin, laid out like legacy `?view=events`: the
 * filter form row (Group / Monitor / Start ≥ / Start ≤ / Cause / Notes /
 * Tags / Archive Status) with the action buttons on the end side, the
 * bootstrap-table toolbar (name search, refresh, columns, export), the
 * legacy table and its footer pager. Every filter is a query param on
 * `/events`; all state is in the URL.
 */
export default function ClassicEventsListPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Events'));
  const s = useEventsListPage();
  const noteTypes = useNoteTypeOptions();
  // `fbflip`: the filter strip's own show/hide, remembered like the cookie
  // legacy keeps it in.
  const filterBarOpen = useUiStore((st) => st.classicEventsFilterBarOpen);
  const toggleFilterBar = useUiStore((st) => st.toggleClassicEventsFilterBar);
  // bootstrap-table's fullscreen and pagination-switch toolbar buttons.
  const tableRef = useRef<HTMLDivElement>(null);
  const { paginated } = s;
  /** Terms the strip has no boxes for: the banner takes its place. */
  const termsBanner = s.termsMode && !s.termsMode.inStrip ? s.termsMode : null;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void tableRef.current?.requestFullscreen?.();
  };
  // Legacy disables Back when there is no page to go back to.
  const canGoBack = useCanGoBack();
  const { formatDateTime } = useLegacyDateTimeFormat();
  const exportCells = { formatTime: formatDateTime, formatSize: humanFilesize };

  if (!s.isAuthenticated) return null;

  const archivedOptions: Array<{ value: ArchivedFilter; label: string }> = [
    { value: 'all', label: t('All') },
    { value: 'unarchived', label: t('Unarchived Only') },
    { value: 'archived', label: t('Archived Only') },
  ];

  return (
    <AppShell title={t('Events')}>
      <main className="flex-1 overflow-auto bg-white text-zinc-900">
        {/* Filter form row */}
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-2 border-b border-[#dee2e6]">
          {/* Legacy #leftButtons (events.php:115-120): Back, Refresh, Show
              Timeline, Filter, Manage Tags, fbflip. */}
          <div data-testid="events-left-buttons" className="flex flex-wrap items-center gap-1.5 pt-4">
            <ClassicButton
              onClick={() => window.history.back()}
              disabled={!canGoBack}
              title={t('Back')}
              aria-label={t('Back')}
            >
              <ArrowLeft size={14} className="rtl:-scale-x-100" />
            </ClassicButton>
            <ClassicButton tone="primary" onClick={() => s.refetch()} title={t('Refresh')} aria-label={t('Refresh')}>
              <RefreshCw size={14} />
            </ClassicButton>
            {/* Legacy's tlineBtn (events.php:117): the timeline over the same filter. */}
            <Link
              {...timelineLink(s.timelineSearch)}
              title={t('Show Timeline')}
              aria-label={t('Show Timeline')}
              className="inline-flex items-center px-2.5 py-1.5 rounded-sm bg-[#337ab7] border border-[#2e6da4] text-white hover:bg-[#286090]"
            >
              <History size={14} />
            </Link>
            <Link
              to="/filters"
              search={s.filterLinkSearch}
              title={t('Filter')}
              aria-label={t('Filter')}
              className="inline-flex items-center px-2.5 py-1.5 rounded-sm bg-[#337ab7] border border-[#2e6da4] text-white hover:bg-[#286090]"
            >
              <Filter size={14} />
            </Link>
            <Link
              to="/events/tags"
              title={t('Manage Tags')}
              aria-label={t('Manage Tags')}
              className="inline-flex items-center px-2.5 py-1.5 rounded-sm bg-[#337ab7] border border-[#2e6da4] text-white hover:bg-[#286090]"
            >
              <Tags size={14} />
            </Link>
            <ClassicButton
              onClick={toggleFilterBar}
              aria-pressed={filterBarOpen}
              title={filterBarOpen ? t('Hide filter bar') : t('Show filter bar')}
              aria-label={filterBarOpen ? t('Hide filter bar') : t('Show filter bar')}
            >
              {filterBarOpen ? <FilterX size={14} /> : <Filter size={14} />}
            </ClassicButton>
          </div>

          {termsBanner && (
            <div className={clsx('flex-1 pt-4', !filterBarOpen && 'hidden')}>
              <EventsTermsBanner variant="classic" mode={termsBanner} editSearch={s.filterLinkSearch} onClear={s.clearTerms} />
            </div>
          )}
          <div
            data-testid="events-filter-bar"
            className={clsx('flex-wrap items-end justify-center gap-3 flex-1', filterBarOpen && !termsBanner ? 'flex' : 'hidden')}
          >
            {s.groups.length > 0 && (
              <ClassicFilterField label={<>{t('Group')} <span className="text-zinc-500">=</span></>} htmlFor="ev-group">
                {/* Legacy: a chosen multi-select, placeholder "All Groups" (Filter.php:1307),
                    with its btn-term-remove-all (Filter.php:1516). */}
                <ClassicChosen
                  id="ev-group"
                  label={t('Group')}
                  placeholder={t('All Groups')}
                  options={s.groups.map((g) => ({ value: String(g.id), label: g.name }))}
                  value={s.groupFilter.map(String)}
                  onChange={(next) => s.setGroupFilter(next.map(Number))}
                  className="w-36"
                />
              </ClassicFilterField>
            )}
            <ClassicFilterField label={<>{t('Monitor')} <span className="text-zinc-500">=</span></>} htmlFor="ev-monitor">
              {/* Legacy: a chosen multi-select whose placeholder reads "All Monitors"; nothing selected means every monitor.
                  Options are `Id Name`, sorted by lower(Name) (Filter.php:1332-1334). */}
              <ClassicChosen
                id="ev-monitor"
                label={t('Monitor')}
                placeholder={t('All Monitors')}
                options={[...s.monitors]
                  .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()))
                  .map((m) => ({ value: String(m.id), label: `${m.id} ${m.name}` }))}
                value={s.monitorFilter.map(String)}
                onChange={(next) => s.setMonitorFilter(next.map(Number))}
                className="w-40"
              />
            </ClassicFilterField>
            <ClassicFilterField label={<>{t('Start Date/Time')} <span className="text-zinc-500">&gt;=</span></>} htmlFor="ev-start">
              <ClassicClearableInput id="ev-start" type="datetime-local" value={s.dateInputValue} onChange={s.setDateInput} ariaLabel={t('Events starting after')} className="w-48" />
            </ClassicFilterField>
            <ClassicFilterField label={<>{t('Start Date/Time')} <span className="text-zinc-500">&lt;=</span></>} htmlFor="ev-end">
              <div>
                <ClassicClearableInput id="ev-end" type="datetime-local" value={s.endInputValue} onChange={s.setEndInput} ariaLabel={t('Events starting before')} className="w-48" />
              </div>
            </ClassicFilterField>
            <ClassicFilterField label={<>{t('Cause')} <span className="text-zinc-500">LIKE</span></>} htmlFor="ev-cause">
              <ClassicClearableInput id="ev-cause" value={s.causeFilter} onChange={s.setCauseFilter} ariaLabel={t('Cause')} list="ev-cause-suggestions" className="w-36" />
              <datalist id="ev-cause-suggestions">
                {s.causes.map((cause) => <option key={cause} value={cause} />)}
              </datalist>
            </ClassicFilterField>
            <ClassicFilterField label={<>{t('Notes')} <span className="text-zinc-500">LIKE</span></>} htmlFor="ev-notes">
              {/* Legacy's Notes box is a fixed chosen multi-select of event types,
                  each ORed as `Notes LIKE %type%` (Filter.php:1380-1400). */}
              <ClassicChosen
                id="ev-notes"
                label={t('Notes')}
                placeholder={t('Event Type')}
                options={noteTypes.map((o) => ({ value: o.value, label: o.label }))}
                value={s.notesFilter}
                onChange={s.setNotesFilter}
                className="w-36"
              />
            </ClassicFilterField>
            <ClassicFilterField label={<>{t('Tags')} <span className="text-zinc-500">=</span></>} htmlFor="ev-tag">
              {/* Legacy: a chosen multi-select, placeholder "All Tags", with
                  No Tag and Any Tag ahead of the tags (Filter.php:1211-1252). */}
              <ClassicChosen
                id="ev-tag"
                label={t('Tags')}
                placeholder={t('All Tags')}
                options={[
                  { value: 'none', label: t('No Tag') },
                  { value: 'any', label: t('Any Tag') },
                  ...s.tags.map((tag) => ({ value: String(tag.id), label: tag.name })),
                ]}
                value={s.tagFilter.map(String)}
                onChange={(next) => s.setTagFilter(next.map(tagPickFromOption).filter((p) => p !== undefined))}
                className="w-36"
              />
            </ClassicFilterField>
            <ClassicFilterField label={<>{t('Archive Status')} <span className="text-zinc-500">=</span></>} htmlFor="ev-archived">
              {/* Legacy: `chosen chosen-auto-width` (Filter.php:1448). */}
              <ClassicChosen
                mode="single"
                id="ev-archived"
                label={t('Archive Status')}
                value={s.archivedFilter}
                onChange={(v) => s.setArchivedFilter((v ?? 'all') as ArchivedFilter)}
                options={archivedOptions}
                className="w-36"
              />
            </ClassicFilterField>
            {/* Not a legacy control: kept, but out of the legacy button group. */}
            <ClassicButton tone="primary" onClick={s.resetFilters} title={t('Reset filters')} aria-label={t('Reset filters')}>
              <RotateCcw size={14} />
            </ClassicButton>
          </div>

          <div className="pt-4">
            <BulkActionBar variant="classic" withoutEdit="disable" selectedIds={s.selectedIds} events={s.events} onClear={s.clearSelection} monitorName={(id) => s.monitorLookup[id] ?? String(id)} />
          </div>
        </div>

        {s.showDefaultHourHint && (
          <p role="status" data-testid="default-hour-hint" className="px-4 py-1 text-xs text-[#856404] bg-[#fff3cd] border-b border-[#ffeeba]">
            {t('Showing events from the last hour only')}{' '}
            <button type="button" onClick={s.clearDefaultDateFilter} className="underline">{t('Clear')}</button>
          </p>
        )}

        {/* bootstrap-table toolbar: its search box (events.php:157) is
            free text over every column, run server-side as zm-api's `q`. */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 px-4 py-2">
          <input
            type="search"
            value={s.searchQuery}
            onChange={(e) => s.setSearchQuery(e.target.value)}
            placeholder={t('Search')}
            aria-label={t('Search events')}
            className="px-2 py-1 text-sm border border-[#ced4da] rounded-sm w-48 focus:outline-none focus:border-[#80bdff]"
          />
          <ClassicButton tone="primary" onClick={() => s.refetch()} aria-label={t('Refresh events')} title={t('Refresh')}>
            <RefreshCw size={14} className={s.isFetching ? 'animate-spin' : undefined} />
          </ClassicButton>
          <ColumnChooser variant="classic" />
          {/* Legacy exports what the table shows: wall time and sizes like 568.40MB. */}
          <ClassicExportMenu onExport={(format) => s.exportTable(format, exportCells)} disabled={s.events.length === 0} />
          {/* bootstrap-table's pagination switch: off shows the whole
              result in one go. */}
          <ClassicButton
            tone="primary"
            onClick={s.togglePagination}
            aria-pressed={!paginated}
            aria-label={paginated ? t('Hide pagination') : t('Show pagination')}
            title={paginated ? t('Hide pagination') : t('Show pagination')}
          >
            <List size={14} />
          </ClassicButton>
          <ClassicButton tone="primary" onClick={toggleFullscreen} aria-label={t('Toggle fullscreen')} title={t('Toggle fullscreen')}>
            <Maximize2 size={14} />
          </ClassicButton>
        </div>

        <div className="px-4 pb-4 bg-white" ref={tableRef}>
          <QueryState isLoading={s.isLoading} isError={!!s.error} error={s.error} onRetry={s.refetch}>
            <ClassicEventsTable
              events={s.events}
              monitorLookup={s.monitorLookup}
              storageName={s.storageName}
              selectedIds={s.selectedIds}
              onToggleSelected={s.toggleSelected}
              onSetSelected={s.setSelected}
              token={s.accessToken}
              sortField={s.sortField}
              sortDir={s.sortDir}
              onSort={s.toggleSort}
              showThumbs={s.showThumbs}
              thumbWidth={s.thumbWidth}
              detailSearch={s.detailSearch}
              onOpenEvent={s.openEvent}
            />
            {paginated && (
            <ClassicPager
              page={s.page}
              pageSize={s.pageSize}
              total={s.total}
              totalPages={s.totalPages}
              pageSizeOptions={s.pageSizeOptions}
              onPage={s.setPage}
              onPageSize={s.setPageSize}
              shown={s.pageRowCount}
              pageSizeLabel={(n) => (n === EVENTS_ALL_PAGE_SIZE ? t('All') : String(n))}
            />
            )}
            {s.allTruncated && (
              <p role="status" className="py-1 text-sm text-[#856404]">
                {t('Only the first {{shown}} of {{total}} events are listed. Narrow the filter to see the rest.', { shown: s.pageRowCount, total: s.total })}
              </p>
            )}
          </QueryState>
        </div>
      </main>
    </AppShell>
  );
}
