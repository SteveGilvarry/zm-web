import { useState, type DragEvent, type MouseEvent, type ReactNode } from 'react';
import { moveId } from '@/features/console/monitorOrder';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownUp, Columns3, Copy, Download, Filter, FilterX, ListChecks, Pencil, Plus,
  RefreshCw, RotateCw, Settings, Trash2, Video, Wifi,
} from 'lucide-react';
import { AppShell } from '@/skins/AppShell';
import { QueryState } from '@/components/common/QueryState';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { MonitorPreview } from '@/components/monitors/MonitorPreview';
import { ClassicMonitorEditor } from '@/skins/classic/components/monitor/ClassicMonitorEditor';
import { ClassicAddMonitors } from '@/skins/classic/components/AddMonitors';
import { useRestartMonitors } from '@/features/console/restartMonitors';
import { useClassicConsolePage, type ClassicConsolePageState, type EventsScope } from '@/features/console/useClassicConsolePage';
import { CONSOLE_COLUMNS, consoleColumnLabel, type ConsoleColumnKey } from '@/features/console/consoleColumns';
import {
  consoleStatusLabel, functionLines, isOffline, periodStart, runtimeLine, sourceClass, statusBreakdown, streamAvailable, thumbSize,
  type ConsoleRow, type ConsoleSortKey, type CountPeriod, type SourceClass,
} from '@/features/console/consoleTable';
import { ALL_ZONES_PATH } from '@/features/nav/allZones';
import { useMonitorGroupPaths, type GroupPath } from '@/features/console/monitorGroupPaths';
import { monitorSource } from '@/features/monitors/useMonitorFilterRow';
import { formatBandwidthLegacy, formatFpsLegacy } from '@/features/monitors/useMonitorStatuses';
import { humanFilesize } from '@/lib/format';
import { usePerms } from '@/features/auth/usePerms';
import { cannotEditReason } from '@/features/auth/cannotEdit';
import { useUiStore } from '@/stores/ui';
import { isDeleted } from '@/types';
import { useDocumentTitle } from '@/skins/modern/layouts/useDocumentTitle';
import {
  ClassicButton, ClassicDropdown, ClassicFilterRow, ClassicIconButton, ClassicPage, ClassicPagination,
  ClassicTable, ClassicTd, ClassicTfoot, ClassicTh, ClassicThead, ClassicToolbar, classicInputClass,
  classicLinkClass, classicMenuItemClass,
} from '@/skins/classic/components';

/** skin.css `.infoText` / `.warnText` / `.errorText`, as the dot fill and the Source text. */
const SOURCE_DOT: Record<SourceClass, string> = {
  info: 'bg-[#0fb9b1]',
  warn: 'bg-[#ffa801]',
  error: 'bg-[#ff3f34]',
};
const SOURCE_TEXT: Record<SourceClass, string> = {
  info: 'text-[#0fb9b1]',
  warn: 'text-[#ffa801]',
  error: 'text-[#ff3f34]',
};

/** Console — classic skin: the legacy `?view=console` table, verb for verb. */
export default function ClassicConsolePage() {
  const { t } = useTranslation();
  useDocumentTitle(t('Console'));
  const page = useClassicConsolePage();
  const { can } = usePerms();
  // Legacy keeps the filter panel's state in the `zmFilterBarFlip#fbpanel` cookie.
  const showFilters = useUiStore((s) => s.classicFilterPanelOpen);
  const setShowFilters = useUiStore((s) => s.setClassicFilterPanelOpen);
  const groupPathsFor = useMonitorGroupPaths(can('groups', 'View'));
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const restart = useRestartMonitors();
  const [scanOpen, setScanOpen] = useState(false);

  if (!page.isAuthenticated) return null;

  const {
    rows, allRows, total, totals, runtimeTotals, hasRuntime, names, columns, selectedIds,
    showId, showThumbs, showServer, showStorage, canEdit, sortMode,
  } = page;
  const viewOnly = (label: string) => (canEdit ? undefined : cannotEditReason(t, label, t('Monitors')));
  // Legacy leaves these four out of the table, and so out of the Columns
  // menu, when the box has nothing to put in them.
  const offered = (k: ConsoleColumnKey): boolean => {
    if (k === 'id') return showId;
    if (k === 'thumbnail') return showThumbs;
    if (k === 'server') return showServer;
    if (k === 'storage') return showStorage;
    return true;
  };
  const visible = (k: ConsoleColumnKey): boolean => offered(k) && columns.isVisible(k);
  const hasSelection = selectedIds.size > 0;
  const allOnPageSelected = rows.length > 0 && rows.every((r) => selectedIds.has(r.monitor.id));

  const sortTh = (key: ConsoleSortKey, label: ReactNode, numeric = false, extra?: string) =>
    visible(key) ? (
      <ClassicTh
        key={key}
        numeric={numeric}
        onSort={() => page.toggleSort(key)}
        sortActive={page.sortKey === key}
        sortDir={page.sortDir}
        className={extra}
      >
        {label}
      </ClassicTh>
    ) : null;

  const dropOn = (targetId: number) => {
    if (draggingId == null || draggingId === targetId) return;
    const next = moveId(allRows.map((r) => r.monitor.id), draggingId, targetId);
    setDraggingId(null);
    page.reorder(next);
  };

  const visibleCount = CONSOLE_COLUMNS.filter(visible).length + (canEdit ? 1 : 0);

  return (
    <AppShell title={t('Console')}>
      {/* Add / Clone and Scan Network are pages of their own in legacy; the
          console stays mounted, hidden, underneath. */}
      <ClassicPage hidden={!!page.editorSeed || scanOpen}>
        {showFilters && (
          <ClassicFilterRow state={page.filter} className="mb-2" />
        )}

        <ClassicToolbar
          label={t('Console actions')}
          end={
            <>
              <input
                type="search"
                value={page.search}
                onChange={(e) => page.setSearch(e.target.value)}
                placeholder={t('Search')}
                aria-label={t('Search monitors')}
                className={clsx(classicInputClass, 'w-44 py-1')}
              />
              <ClassicIconButton aria-label={t('Refresh')} onClick={page.refresh}>
                <RefreshCw size={14} aria-hidden />
              </ClassicIconButton>
              <ClassicDropdown label={t('Columns')} icon={<Columns3 size={14} aria-hidden />}>
                {CONSOLE_COLUMNS.filter(offered).map((key) => (
                  <label key={key} className={clsx(classicMenuItemClass, 'flex items-center gap-2 cursor-pointer')} role="menuitemcheckbox" aria-checked={columns.isVisible(key)}>
                    <input type="checkbox" checked={columns.isVisible(key)} onChange={() => columns.toggle(key)} />
                    {consoleColumnLabel(t, key)}
                  </label>
                ))}
                <button type="button" role="menuitem" className={clsx(classicMenuItemClass, 'border-t border-zinc-200 mt-1')} onClick={columns.reset}>
                  {t('Reset columns')}
                </button>
              </ClassicDropdown>
              <ClassicButton icon={<Download size={14} aria-hidden />} onClick={page.exportMonitors} disabled={page.busy}>
                {t('Export')}
              </ClassicButton>
              <ClassicIconButton aria-label={t('Reset sort order')} onClick={page.resetSort}>
                <ArrowDownUp size={14} aria-hidden />
              </ClassicIconButton>
            </>
          }
        >
          {/* console.php `.statusBreakdown`: `<label>Capturing</label>100%`
              per status, in order of first appearance. */}
          {allRows.length > 0 && (
            <span className="text-sm text-zinc-800 me-1" data-testid="console-status-pills">
              {statusBreakdown(allRows).map(({ status, pct }) => (
                <span key={status} className="me-2">
                  <span className="font-semibold me-1">{consoleStatusLabel(t, status)}</span>{pct}%
                </span>
              ))}
            </span>
          )}
          <RequirePerm feature="monitors" level="Edit">
            <ClassicButton tone="primary" icon={<Wifi size={14} />} onClick={() => setScanOpen(true)} title={t('Network Scan')}>
              {t('Scan Network')}
            </ClassicButton>
          </RequirePerm>
          {/* console.php:184-215: the verb group renders for everyone. Add is
              disabled without Monitors Create; the others are disabled until
              a row is ticked, which a view-only user cannot do. Sort stays. */}
          <ClassicButton
            tone="primary"
            icon={<Plus size={14} />}
            onClick={page.openAdd}
            title={t('Add Monitor')}
            disabledReason={can('monitors', 'Create') ? undefined : t('Your user is not allowed to add a new monitor')}
          >
            {t('Add')}
          </ClassicButton>
          {/* console.js: Clone copies one monitor, so it needs exactly one row. */}
          <ClassicButton icon={<Copy size={14} />} disabled={selectedIds.size !== 1 || page.busy} disabledReason={viewOnly(t('Clone'))} onClick={page.cloneSelected}>{t('Clone')}</ClassicButton>
          <ClassicButton icon={<Pencil size={14} />} disabled={!hasSelection} disabledReason={viewOnly(t('Edit'))} onClick={page.editSelected}>{t('Edit')}</ClassicButton>
          <ClassicButton icon={<Trash2 size={14} />} disabled={!hasSelection || page.busy} disabledReason={viewOnly(t('Delete'))} onClick={page.deleteSelected}>{t('Delete')}</ClassicButton>
          {/* console.js `restartMonitor`: restart each ticked monitor's capture daemon. */}
          <ClassicButton
            icon={<RotateCw size={14} />}
            disabled={!hasSelection || restart.isPending}
            disabledReason={viewOnly(t('Restart'))}
            onClick={() => restart.restart(allRows.filter((r) => selectedIds.has(r.monitor.id)).map((r) => r.monitor))}
          >
            {t('Restart')}
          </ClassicButton>
          <ClassicButton icon={<ListChecks size={14} />} disabled={!hasSelection} disabledReason={viewOnly(t('Select'))} onClick={page.narrowToSelected} title={t('Show only the selected monitors')}>{t('Select')}</ClassicButton>
          <ClassicButton tone={sortMode ? 'primary' : 'default'} icon={<ArrowDownUp size={14} />} aria-pressed={sortMode} onClick={page.toggleSortMode} title={t('Drag rows to change the sequence')}>
            {t('Sort')}
          </ClassicButton>
          <button
            type="button"
            onClick={() => setShowFilters(!showFilters)}
            aria-pressed={showFilters}
            aria-label={showFilters ? t('Hide filters') : t('Show filters')}
            title={showFilters ? t('Hide filters') : t('Show filters')}
            className="p-1 text-[#337ab7] hover:text-[#23527c]"
          >
            {showFilters ? <FilterX size={18} aria-hidden /> : <Filter size={18} aria-hidden />}
          </button>
          {/* Filters outlast the session, so a table they narrow says so even
              with the panel closed. */}
          {!showFilters && page.filter.activeCount > 0 && (
            <button type="button" onClick={() => setShowFilters(true)} className={clsx(classicLinkClass, 'text-sm')}>
              {t('{{count}} filter on', { count: page.filter.activeCount })}
            </button>
          )}
        </ClassicToolbar>

        <QueryState
          isLoading={page.isLoading}
          isError={page.isError}
          error={page.error}
          onRetry={page.data.refetch}
          empty={total === 0}
          emptyMessage={t('No matching records found')}
        >
          <ClassicTable aria-label={t('Monitors')} data-testid="console-classic-table">
            <ClassicThead>
              <tr>
                {canEdit && (
                  <ClassicTh className="w-8">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={page.toggleAllOnPage}
                      aria-label={t('Select all monitors on this page')}
                    />
                  </ClassicTh>
                )}
                {sortTh('id', t('Id'))}
                {visible('thumbnail') && <ClassicTh>{t('Thumbnail')}</ClassicTh>}
                {sortTh('name', <><Video size={13} className="inline me-1 align-[-2px]" aria-hidden />{t('Name')}</>)}
                {sortTh('manufacturer', t('Manufacturer'))}
                {sortTh('model', t('Model'))}
                {sortTh('function', t('Function'))}
                {sortTh('server', t('Server'))}
                {sortTh('source', <><Settings size={13} className="inline me-1 align-[-2px]" aria-hidden />{t('Source')}</>)}
                {sortTh('storage', t('Storage'))}
                {sortTh('events', t('Events'), true)}
                {sortTh('hour', t('Hour'), true)}
                {sortTh('day', t('Day'), true)}
                {sortTh('week', t('Week'), true)}
                {sortTh('month', t('Month'), true)}
                {sortTh('archived', t('Archived'), true)}
                {/* console.js: the header's text links to every monitor's
                    zones, and the rest of the cell sorts. */}
                {visible('zones') && (
                  <ClassicTh
                    numeric
                    onSort={() => page.toggleSort('zones')}
                    sortActive={page.sortKey === 'zones'}
                    sortDir={page.sortDir}
                    sortLabel={t('Sort by Zones')}
                  >
                    <Link to={ALL_ZONES_PATH} className={classicLinkClass}>{t('Zones')}</Link>
                  </ClassicTh>
                )}
                {sortTh('sequence', t('Sequence'), true)}
              </tr>
            </ClassicThead>
            <tbody>
              {rows.map((row) => (
                <ConsoleTableRow
                  key={row.monitor.id}
                  row={row}
                  page={page}
                  visible={visible}
                  names={names}
                  groupPaths={groupPathsFor(row.monitor.id)}
                  canViewStream={can('stream', 'View')}
                  dragEnabled={sortMode && canEdit}
                  isDragging={draggingId === row.monitor.id}
                  onDragStart={() => setDraggingId(row.monitor.id)}
                  onDragEnd={() => setDraggingId(null)}
                  onDrop={() => dropOn(row.monitor.id)}
                />
              ))}
            </tbody>
            <ClassicTfoot>
              <tr>
                {canEdit && <ClassicTd />}
                {visible('id') && <ClassicTd className="whitespace-nowrap">{t('Total: {{count}}', { count: total })}</ClassicTd>}
                {visible('thumbnail') && <ClassicTd />}
                {visible('name') && <ClassicTd />}
                {visible('manufacturer') && <ClassicTd />}
                {visible('model') && <ClassicTd />}
                {visible('function') && (
                  <ClassicTd className="text-center whitespace-nowrap" data-testid="console-runtime-totals">
                    {hasRuntime && (
                      <>
                        {formatBandwidthLegacy(runtimeTotals.bandwidth)}{' '}
                        {formatFpsLegacy(runtimeTotals.captureFps)} / {formatFpsLegacy(runtimeTotals.analysisFps)}
                      </>
                    )}
                  </ClassicTd>
                )}
                {visible('server') && <ClassicTd />}
                {visible('source') && <ClassicTd />}
                {visible('storage') && <ClassicTd />}
                {visible('events') && <CountCell period="events" scope={page.eventsScope} count={totals.events.count} disk={totals.events.disk} foot />}
                {visible('hour') && <CountCell period="hour" scope={page.eventsScope} count={totals.hour.count} disk={totals.hour.disk} foot />}
                {visible('day') && <CountCell period="day" scope={page.eventsScope} count={totals.day.count} disk={totals.day.disk} foot />}
                {visible('week') && <CountCell period="week" scope={page.eventsScope} count={totals.week.count} disk={totals.week.disk} foot />}
                {visible('month') && <CountCell period="month" scope={page.eventsScope} count={totals.month.count} disk={totals.month.disk} foot />}
                {visible('archived') && <CountCell period="archived" scope={page.eventsScope} count={totals.archived.count} disk={totals.archived.disk} foot />}
                {visible('zones') && (
                  <ClassicTd numeric>
                    <Link to={ALL_ZONES_PATH} className={classicLinkClass}>{totals.zones}</Link>
                  </ClassicTd>
                )}
                {visible('sequence') && <ClassicTd />}
              </tr>
            </ClassicTfoot>
          </ClassicTable>
          {visibleCount === 0 && <p className="text-sm text-zinc-500 mt-2">{t('Every column is hidden.')}</p>}
        </QueryState>

        <ClassicPagination
          page={page.page}
          pageSize={page.pageSize}
          total={total}
          onPage={page.setPage}
          onPageSize={page.setPageSize}
        />
      </ClassicPage>

      {scanOpen && (
        <ClassicAddMonitors
          monitors={page.data.monitors}
          hidden={!!page.editorSeed}
          onAdd={(prefill) => (prefill ? page.openAddWith(prefill) : page.openAdd())}
          onBack={() => setScanOpen(false)}
        />
      )}
      {page.editorSeed && <ClassicMonitorEditor seed={page.editorSeed} onClose={page.closeAdd} />}
    </AppShell>
  );
}

/* ------------------------------------------------------------------------ */

function ConsoleTableRow({
  row, page, visible, names, groupPaths, canViewStream, dragEnabled, isDragging,
  onDragStart, onDragEnd, onDrop,
}: {
  row: ConsoleRow;
  page: ClassicConsolePageState;
  visible: (k: ConsoleColumnKey) => boolean;
  names: ClassicConsolePageState['names'];
  /** Group ancestry lines under the name (empty without Groups permission). */
  groupPaths: GroupPath[];
  canViewStream: boolean;
  dragEnabled: boolean;
  isDragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
}) {
  const { t } = useTranslation();
  const { monitor: m, summary: s, runtime } = row;
  const isActive = m.capturing !== 'None';
  const watchParams = { monitorId: String(m.id) };
  const lines = functionLines(m, runtime);
  const offline = isOffline(runtime);
  const source = sourceClass(m, runtime);
  // console.js:206 — no stream, no link on Id or Name.
  const linked = streamAvailable(m, runtime, canViewStream);
  const deleted = isDeleted(m);

  const dragProps = dragEnabled ? {
    draggable: true,
    onDragStart: (e: DragEvent<HTMLTableRowElement>) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(m.id));
      onDragStart();
    },
    onDragOver: (e: DragEvent<HTMLTableRowElement>) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; },
    onDrop: (e: DragEvent<HTMLTableRowElement>) => { e.preventDefault(); onDrop(); },
    onDragEnd,
  } : {};

  // bootstrap-table `data-click-to-select`: a click anywhere on the row
  // toggles its checkbox, except on the row's own links and controls.
  const onRowClick = page.canEdit ? (e: MouseEvent<HTMLTableRowElement>) => {
    if ((e.target as HTMLElement).closest('a, button, input, select, label')) return;
    page.toggleSelected(m.id);
  } : undefined;

  return (
    <tr
      className={clsx(isDragging && 'opacity-40', dragEnabled && 'cursor-grab')}
      data-testid={`console-row-${m.id}`}
      onClick={onRowClick}
      {...dragProps}
    >
      {page.canEdit && (
        <ClassicTd>
          <input
            type="checkbox"
            checked={page.selectedIds.has(m.id)}
            onChange={() => page.toggleSelected(m.id)}
            aria-label={t('Select {{name}}', { name: m.name })}
          />
        </ClassicTd>
      )}
      {visible('id') && (
        <ClassicTd className="text-center">
          {linked
            ? <Link to="/monitors/$monitorId" params={watchParams} className={classicLinkClass}>{m.id}</Link>
            : m.id}
        </ClassicTd>
      )}
      {visible('thumbnail') && (
        <ClassicTd className="text-center">
          {/* ajax/console.php: Capturing is not None and canView('Stream'). */}
          {isActive && canViewStream ? (
            <Link to="/monitors/$monitorId" params={watchParams} className="inline-block" aria-label={t('Watch {{name}}', { name: m.name })}>
              <span
                className="relative block bg-zinc-200 overflow-hidden"
                style={thumbSize(m, page.thumbWidth, page.thumbHeight)}
                data-testid={`console-thumb-${m.id}`}
              >
                <MonitorPreview monitorId={m.id} monitorName={m.name} orientation={m.orientation} isActive compact rotationFit="fill" />
              </span>
            </Link>
          ) : null}
        </ClassicTd>
      )}
      {visible('name') && (
        <ClassicTd>
          <span className="inline-flex items-center gap-2">
            <span
              className={clsx('w-4 h-4 rounded-full shrink-0', SOURCE_DOT[source.cls])}
              role="img"
              aria-label={source.reason || (runtime?.status ?? t('Unknown'))}
              title={source.reason}
            />
            {linked
              ? <Link to="/monitors/$monitorId" params={watchParams} className={classicLinkClass}>{m.name}</Link>
              : m.name}
            {deleted && <span className={SOURCE_TEXT.error}>{t('(deleted)')}</span>}
          </span>
          {groupPaths.length > 0 && (
            <div className="text-[11px] text-zinc-500 whitespace-nowrap" data-testid={`console-groups-${m.id}`}>
              {groupPaths.map((path) => (
                <div key={path.map((g) => g.id).join('-')}>
                  {path.map((group, i) => (
                    <span key={group.id}>
                      {i > 0 && ' > '}
                      {/* Legacy links each segment to
                          `?view=montagereview&GroupId=`; here `?group=`. */}
                      <Link to="/montagereview" search={{ group: group.id }} className={classicLinkClass}>
                        {group.name}
                      </Link>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )}
        </ClassicTd>
      )}
      {visible('manufacturer') && <ClassicTd>{names.manufacturerName(m.manufacturer_id) || '—'}</ClassicTd>}
      {visible('model') && <ClassicTd>{names.modelName(m.model_id) || '—'}</ClassicTd>}
      {visible('function') && (
        <ClassicTd className="text-center">
          {lines.map((l) => <div key={l}>{l}</div>)}
          {!offline && runtime && (
            <div className="text-[11px] text-zinc-600 mt-1 tabular-nums whitespace-nowrap" data-testid={`console-runtime-${m.id}`}>
              {runtimeLine(m, runtime)}
            </div>
          )}
        </ClassicTd>
      )}
      {visible('server') && <ClassicTd>{names.serverName(m.server_id) || '—'}</ClassicTd>}
      {visible('source') && (
        // console.js: the status class goes on the whole cell, and the
        // editor link only for Monitors editors.
        <ClassicTd className={SOURCE_TEXT[source.cls]}>
          {page.canEdit ? (
            <Link to="/monitors/$monitorId" params={watchParams} search={{ edit: true }} className={classicLinkClass}>
              {monitorSource(m) || t('({{count}})', { count: m.id })}
            </Link>
          ) : (monitorSource(m) || t('({{count}})', { count: m.id }))}
          <div className="text-[13px]">
            {m.width}x{m.height}
          </div>
        </ClassicTd>
      )}
      {visible('storage') && (
        <ClassicTd>
          {/* ajax/console.php: a storage id with no area prints `Deleted N` in red. */}
          {names.storageName(m.storage_id)
            || (m.storage_id ? <span className={SOURCE_TEXT.error}>{t('Deleted {{id}}', { id: m.storage_id })}</span> : '')}
        </ClassicTd>
      )}
      {visible('events') && <CountCell period="events" scope={{ monitor_id: m.id }} count={s.total_events} disk={s.total_event_disk_space} />}
      {visible('hour') && <CountCell period="hour" scope={{ monitor_id: m.id }} count={s.hour_events} disk={s.hour_event_disk_space} />}
      {visible('day') && <CountCell period="day" scope={{ monitor_id: m.id }} count={s.day_events} disk={s.day_event_disk_space} />}
      {visible('week') && <CountCell period="week" scope={{ monitor_id: m.id }} count={s.week_events} disk={s.week_event_disk_space} />}
      {visible('month') && <CountCell period="month" scope={{ monitor_id: m.id }} count={s.month_events} disk={s.month_event_disk_space} />}
      {visible('archived') && <CountCell period="archived" scope={{ monitor_id: m.id }} count={s.archived_events} disk={s.archived_event_disk_space} />}
      {visible('zones') && (
        <ClassicTd numeric>
          <Link to="/monitors/$monitorId/zones" params={watchParams} className={classicLinkClass}>{m.zone_count ?? 0}</Link>
        </ClassicTd>
      )}
      {visible('sequence') && <ClassicTd numeric>{m.sequence ?? '—'}</ClassicTd>}
    </tr>
  );
}

/**
 * A count linking to the events list for that period (console.js:314-327):
 * `StartDateTime >= -1 hour` and so on, plus the monitor scope. The footer
 * row uses the same cell with the whole table's scope.
 */
function CountCell({ period, scope, count, disk, foot }: {
  period: CountPeriod;
  scope: EventsScope;
  count: number;
  disk: number | null;
  foot?: boolean;
}) {
  const start = periodStart(period);
  const search: EventsScope & { start?: string; archived?: boolean } = { ...scope };
  if (start) search.start = start;
  if (period === 'archived') search.archived = true;
  return (
    <ClassicTd numeric>
      <Link to="/events" search={search} className={classicLinkClass}>{count}</Link>
      {/* 1.39.59 `monitorEventDiskSpace` falls back to 0 when the period has
          no events, so an empty period reads `0.00B` (earlier releases
          printed `null`). */}
      <div className={clsx('text-[11px] text-zinc-500', foot && 'font-normal')}>{humanFilesize(disk ?? 0)}</div>
    </ClassicTd>
  );
}
