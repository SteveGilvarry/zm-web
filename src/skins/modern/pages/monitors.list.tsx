import { useState, type DragEvent, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronDown, ChevronUp, Copy, GripVertical, Trash2 } from 'lucide-react';
import { MonitorPreview } from '@/components/monitors/MonitorPreview';
import { Checkbox } from '@/components/common/Checkbox';
import { MonitorsListLayout } from '../layouts/MonitorsListLayout';
import {
  formatBandwidthLegacy, formatFps, formatFpsLegacy, runtimeTone, type MonitorRuntime, type RuntimeTone,
} from '@/features/monitors/useMonitorStatuses';
import { reportedFps } from '@/features/zmnext/engine';
import { ALL_ZONES_PATH } from '@/features/nav/allZones';
import { consoleColumnLabel } from '@/features/console/consoleColumns';
import {
  functionLines, isOffline, periodStart, runtimeLine, sourceClass, streamAvailable, type CountPeriod, type SourceClass,
} from '@/features/console/consoleTable';
import type { EventsScope } from '@/features/console/useClassicConsolePage';
import { monitorSource } from '@/features/monitors/filterMonitors';
import type { MonitorsListPageState } from '@/features/monitors/useMonitorsListPage';
import {
  MONITORS_COUNT_PERIODS, periodCell, type MonitorsColumnKey, type MonitorsSortKey, type PeriodCell,
} from '@/features/monitors/monitorsTable';
import { humanFilesize } from '@/lib/format';
import type { Monitor as MonitorType } from '@/types';
import { isDeleted, isOrientationRotated } from '@/types';

/** The status lamp beside a monitor's name. Colour is state, nothing else. */
const LENS: Record<RuntimeTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  down: 'bg-danger',
  unknown: 'bg-fg-faint',
};

/** Runtime readout tone — grey unless something is actually wrong. */
const RUNTIME_TEXT: Record<RuntimeTone, string> = {
  ok: 'text-fg-dim',
  warn: 'text-warn',
  down: 'text-danger',
  unknown: 'text-fg-dim',
};

/**
 * The Source cell's resolution line takes legacy's status class
 * (console.js:210-232). Grey when all is well: colour is for trouble.
 */
const SOURCE_TEXT: Record<SourceClass, string> = {
  info: 'text-fg-dim',
  warn: 'text-warn',
  error: 'text-danger',
};

/** Display label for the capturing wire value (the value itself stays raw). */
function useCapturingLabel() {
  const { t } = useTranslation();
  return (mode: string): string => {
    switch (mode) {
      case 'Always': return t('Always');
      case 'Ondemand': return t('On Demand');
      case 'None': return t('None');
      default: return mode;
    }
  };
}

/**
 * Monitors list — the modern skin.
 *
 * Table view (the default) is legacy's console table: a checkbox column, a
 * row click that selects, sortable columns and a column chooser. Grid view
 * is a wall of thumbnails that fills the frame: the tiles size themselves to
 * the column count the viewport allows.
 */
export default function MonitorsListPage() {
  return (
    <MonitorsListLayout
      renderMonitors={(state) =>
        state.viewMode === 'grid' ? (
          <div className="grid gap-3 items-start grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]">
            {state.rows.map((monitor) => (
              <MonitorCard
                key={monitor.id}
                monitor={monitor}
                runtime={state.runtimeById[monitor.id]}
                isStreaming={state.liveSessions.includes(monitor.id)}
                linked={streamAvailable(monitor, state.runtimeById[monitor.id], state.canViewStream)}
                canEdit={state.canSelect}
                onClone={() => state.clone(monitor.id)}
                onDelete={() => state.requestDelete(monitor.id, monitor.name)}
                busy={state.busy}
              />
            ))}
          </div>
        ) : (
          <MonitorsTable state={state} />
        )
      }
    />
  );
}

/** A small dot + label mark, used for the live-session flag over a tile. */
function LiveMark({ label, compact }: { label: string; compact?: boolean }) {
  return (
    <span
      className={clsx(
        'absolute top-1 start-1 z-10 flex items-center gap-1 rounded bg-black/60 pointer-events-none',
        compact ? 'px-1 py-0.5' : 'px-1.5 py-0.5',
      )}
    >
      <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-recording" />
      <span className="text-xs font-medium text-white">{label}</span>
    </span>
  );
}

function MonitorCard({
  monitor,
  runtime,
  isStreaming,
  linked,
  canEdit,
  onClone,
  onDelete,
  busy,
}: {
  monitor: MonitorType;
  runtime: MonitorRuntime | undefined;
  isStreaming: boolean;
  /** console.js:205-207: only a monitor with a stream opens the watch page. */
  linked: boolean;
  /** Monitors: Edit; Clone and Delete are hidden without it. */
  canEdit: boolean;
  onClone: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const { t, i18n } = useTranslation();
  const capturingLabel = useCapturingLabel();
  const isActive = monitor.capturing !== 'None';
  const tone: RuntimeTone = isActive ? runtimeTone(runtime?.status) : 'unknown';
  const captureFps = runtime ? reportedFps(monitor, runtime.captureFps) : null;

  const cardClass = clsx(
    'group relative block rounded overflow-hidden',
    'bg-surface border border-border-subtle',
    linked && 'hover:border-accent transition-colors',
  );
  const content = (
    <div data-monitor-id={monitor.id}>
      {/* The card takes the camera's shape, not 16:9 — a portrait camera in
          a landscape box is mostly black bars. */}
      <div
        className="relative bg-bg-sunken"
        style={{ aspectRatio: `${displayAspect(monitor)}` }}
      >
        <MonitorPreview
          monitorId={monitor.id}
          monitorName={monitor.name}
          orientation={monitor.orientation}
          isActive={isActive}
          enableLivePreview
          // The card now carries the camera's shape, so a rotated frame
          // should fill it rather than being scaled to fit a 16:9 box.
          rotationFit="fill"
        />

        {isStreaming && <LiveMark label={t('LIVE')} />}

        {canEdit && <CardActions onClone={onClone} onDelete={onDelete} busy={busy} name={monitor.name} />}
      </div>

      {/* Name + state ribbon under the picture, not painted over it. */}
      <div className="px-2 py-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden
            className={clsx('shrink-0 w-1.5 h-1.5 rounded-full', LENS[tone])}
          />
          <span className="text-sm text-fg truncate">{monitor.name}</span>
          {isDeleted(monitor) && <span className="text-xs text-danger shrink-0">{t('(deleted)')}</span>}
          <span className="ms-auto text-xs font-mono tabular-nums text-fg-faint">
            #{monitor.id}
          </span>
        </div>

        <div className="flex items-center gap-2 mt-0.5">
          <span className={clsx('text-xs', isActive ? 'text-fg-dim' : 'text-fg-faint')}>
            {capturingLabel(monitor.capturing)}
          </span>
          {isActive && runtime ? (
            <span className={clsx('ms-auto text-xs font-mono tabular-nums', RUNTIME_TEXT[tone])}>
              {runtime.status}
              {captureFps != null && <> · {formatFps(captureFps, i18n.language)}</>}
            </span>
          ) : (
            <span className="ms-auto text-xs font-mono tabular-nums text-fg-faint">
              {monitor.width}x{monitor.height}
            </span>
          )}
        </div>
      </div>
    </div>
  );

  return linked ? (
    <Link to="/monitors/$monitorId" params={{ monitorId: String(monitor.id) }} className={cardClass}>
      {content}
    </Link>
  ) : (
    <div className={cardClass}>{content}</div>
  );
}

/** The cells a click on the row leaves alone: they do their own thing. */
const OWN_CLICK = 'a, button, input, label, select';

/**
 * Legacy's console table (console.php, console.js): one row per monitor,
 * a checkbox column for editors where a click anywhere else on the row
 * toggles the box too, headers that sort, and the columns the operator
 * chose. The cells say what legacy's say: Function lines with fps and
 * bandwidth, the Source linked to the editor, the group line under the
 * name, period counts linked to the events list, and a footer of totals.
 */
function MonitorsTable({ state }: { state: MonitorsListPageState }) {
  const { t } = useTranslation();
  const {
    rows, runtimeById, liveSessions, isVisible, sortKey, sortDir, toggleSort,
    canSelect, selectedIds, toggleSelected, toggleAllOnPage, clone, requestDelete, busy,
    manufacturerName, modelName, summaryFor, groupPathsFor, canViewEvents, canViewStream,
    sortMode, moveMonitor, stepMonitor, savingOrder, matching,
  } = state;
  // Sort mode (console.js `sortMonitors`): rows drag by the HTML drag API,
  // and each has up and down buttons for the keyboard and for touch.
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const firstId = matching[0]?.id;
  const lastId = matching[matching.length - 1]?.id;
  const dragProps = (id: number) => sortMode ? {
    draggable: true,
    onDragStart: (e: DragEvent<HTMLTableRowElement>) => {
      e.dataTransfer.effectAllowed = 'move';
      // Firefox starts no drag without data.
      e.dataTransfer.setData('text/plain', String(id));
      setDraggingId(id);
    },
    onDragOver: (e: DragEvent<HTMLTableRowElement>) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; },
    onDrop: (e: DragEvent<HTMLTableRowElement>) => {
      e.preventDefault();
      if (draggingId != null && draggingId !== id) moveMonitor(draggingId, id);
      setDraggingId(null);
    },
    onDragEnd: () => setDraggingId(null),
  } : {};
  const countColumns = MONITORS_COUNT_PERIODS.filter(isVisible);
  const allOnPage = rows.length > 0 && rows.every((m) => selectedIds.has(m.id));
  const someOnPage = rows.some((m) => selectedIds.has(m.id));

  const header = (key: MonitorsSortKey, align: 'start' | 'end' = 'start', extra?: ReactNode) => {
    const active = sortKey === key;
    const Icon = active && sortDir === 'desc' ? ChevronDown : ChevronUp;
    return (
      <th
        key={key}
        scope="col"
        aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
        className={clsx('px-2 py-1.5 font-medium', align === 'end' ? 'text-end' : 'text-start')}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={clsx(
            'inline-flex items-center gap-1 hover:text-fg transition-colors',
            active ? 'text-fg' : 'text-fg-dim',
          )}
        >
          {consoleColumnLabel(t, key)}
          <Icon size={12} aria-hidden className={active ? 'opacity-100' : 'opacity-0'} />
        </button>
        {extra}
      </th>
    );
  };

  return (
    <table className="w-full text-sm border-collapse">
      <thead className="sticky top-0 z-10 bg-surface text-xs">
        <tr className="border-b border-border-subtle">
          {sortMode && (
            <th scope="col" className="w-20 px-2 py-1.5"><span className="sr-only">{t('Order')}</span></th>
          )}
          {canSelect && (
            <th scope="col" className="w-8 px-2 py-1.5">
              <Checkbox
                aria-label={t('Select all monitors on this page')}
                checked={allOnPage}
                ref={(el) => { if (el) el.indeterminate = someOnPage && !allOnPage; }}
                onChange={toggleAllOnPage}
              />
            </th>
          )}
          {isVisible('id') && header('id', 'end')}
          {isVisible('thumbnail') && (
            <th scope="col" className="px-2 py-1.5 text-start font-medium text-fg-dim">
              {consoleColumnLabel(t, 'thumbnail')}
            </th>
          )}
          {isVisible('name') && header('name')}
          {isVisible('manufacturer') && header('manufacturer')}
          {isVisible('model') && header('model')}
          {isVisible('function') && header('function')}
          {isVisible('source') && header('source')}
          {countColumns.map((period) => header(period, 'end'))}
          {isVisible('zones') && header('zones', 'end', (
            // Legacy's header text links to every monitor's zones. Here the
            // text sorts like its neighbours, so the link sits beside it.
            <Link
              to={ALL_ZONES_PATH}
              aria-label={t('All zones')}
              title={t('All zones')}
              className="ms-1 inline-flex align-[-2px] text-fg-dim hover:text-accent transition-colors"
            >
              <ArrowUpRight size={12} aria-hidden className="rtl:-scale-x-100" />
            </Link>
          ))}
          {isVisible('sequence') && header('sequence', 'end')}
          <th scope="col" className="px-2 py-1.5"><span className="sr-only">{t('Actions')}</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((monitor) => {
          const runtime = runtimeById[monitor.id];
          const isActive = monitor.capturing !== 'None';
          const tone: RuntimeTone = isActive ? runtimeTone(runtime?.status) : 'unknown';
          const selected = selectedIds.has(monitor.id);
          return (
            <tr
              key={monitor.id}
              data-monitor-id={monitor.id}
              data-selected={selected || undefined}
              {...dragProps(monitor.id)}
              onClick={canSelect ? (e) => {
                if ((e.target as Element).closest(OWN_CLICK)) return;
                toggleSelected(monitor.id);
              } : undefined}
              className={clsx(
                'border-b border-border-subtle transition-colors',
                selected ? 'bg-accent/10' : 'hover:bg-surface-2',
                canSelect && 'cursor-pointer',
                draggingId === monitor.id && 'opacity-40',
              )}
            >
              {sortMode && (
                <td className="px-2 py-1">
                  <div className="flex items-center gap-0.5">
                    <GripVertical size={14} aria-hidden className="text-fg-faint cursor-grab" />
                    <RowBtn
                      title={t('Move {{name}} up', { name: monitor.name })}
                      onClick={() => stepMonitor(monitor.id, -1)}
                      disabled={savingOrder || monitor.id === firstId}
                    >
                      <ArrowUp size={14} />
                    </RowBtn>
                    <RowBtn
                      title={t('Move {{name}} down', { name: monitor.name })}
                      onClick={() => stepMonitor(monitor.id, 1)}
                      disabled={savingOrder || monitor.id === lastId}
                    >
                      <ArrowDown size={14} />
                    </RowBtn>
                  </div>
                </td>
              )}
              {canSelect && (
                <td className="px-2 py-1">
                  <Checkbox
                    aria-label={t('Select {{name}}', { name: monitor.name })}
                    checked={selected}
                    onChange={() => toggleSelected(monitor.id)}
                  />
                </td>
              )}
              {isVisible('id') && (
                <td className="px-2 py-1 text-end font-mono tabular-nums text-xs text-fg-dim">{monitor.id}</td>
              )}
              {isVisible('thumbnail') && (
                <td className="px-2 py-1">
                  <div className="relative w-20 aspect-video rounded overflow-hidden bg-bg-sunken">
                    <MonitorPreview
                      monitorId={monitor.id}
                      monitorName={monitor.name}
                      orientation={monitor.orientation}
                      isActive={isActive}
                      compact
                    />
                  </div>
                </td>
              )}
              {isVisible('name') && (
                <td className="px-2 py-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span aria-hidden className={clsx('w-1.5 h-1.5 rounded-full shrink-0', LENS[tone])} />
                    {/* console.js:205-207: no stream, no link. */}
                    {streamAvailable(monitor, runtime, canViewStream) ? (
                      <Link
                        to="/monitors/$monitorId"
                        params={{ monitorId: String(monitor.id) }}
                        className="text-fg hover:text-accent truncate"
                      >
                        {monitor.name}
                      </Link>
                    ) : (
                      <span className="text-fg truncate">{monitor.name}</span>
                    )}
                    {isDeleted(monitor) && <span className="text-danger shrink-0">{t('(deleted)')}</span>}
                    {liveSessions.includes(monitor.id) && (
                      <span className="flex items-center gap-1 text-xs text-fg-dim">
                        <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-recording" />
                        {t('Streaming')}
                      </span>
                    )}
                  </div>
                  <GroupLines monitorId={monitor.id} paths={groupPathsFor(monitor.id)} />
                </td>
              )}
              {isVisible('manufacturer') && (
                <td className="px-2 py-1 text-fg-muted">{manufacturerName(monitor.manufacturer_id)}</td>
              )}
              {isVisible('model') && (
                <td className="px-2 py-1 text-fg-muted">{modelName(monitor.model_id)}</td>
              )}
              {isVisible('function') && (
                <td className="px-2 py-1 text-xs">
                  {functionLines(monitor, runtime).map((line) => (
                    <div key={line} className={isOffline(runtime) ? 'text-fg-faint' : 'text-fg-muted'}>{line}</div>
                  ))}
                  {!isOffline(runtime) && runtime && (
                    <div className={clsx('font-mono tabular-nums whitespace-nowrap', RUNTIME_TEXT[tone])}>
                      {runtimeLine(monitor, runtime)}
                    </div>
                  )}
                </td>
              )}
              {isVisible('source') && (
                <SourceCell monitor={monitor} runtime={runtime} canEdit={canSelect} />
              )}
              {countColumns.map((period) => (
                <CountCell
                  key={period}
                  period={period}
                  cell={periodCell(summaryFor(monitor.id), period)}
                  scope={{ monitor_id: monitor.id }}
                  linked={canViewEvents}
                />
              ))}
              {isVisible('zones') && (
                <td className="px-2 py-1 text-end font-mono tabular-nums text-xs">
                  <Link
                    to="/monitors/$monitorId/zones"
                    params={{ monitorId: String(monitor.id) }}
                    className="text-fg-muted hover:text-accent"
                  >
                    {monitor.zone_count ?? 0}
                  </Link>
                </td>
              )}
              {isVisible('sequence') && (
                <td className="px-2 py-1 text-end font-mono tabular-nums text-xs text-fg-muted">{monitor.sequence ?? ''}</td>
              )}
              <td className="px-2 py-1">
                {canSelect && (
                  <div className="flex items-center justify-end gap-1">
                    <RowBtn title={t('Clone {{name}}', { name: monitor.name })} onClick={() => clone(monitor.id)} disabled={busy}>
                      <Copy size={14} />
                    </RowBtn>
                    <RowBtn
                      title={t('Delete {{name}}', { name: monitor.name })}
                      tone="danger"
                      onClick={() => requestDelete(monitor.id, monitor.name)}
                      disabled={busy}
                    >
                      <Trash2 size={14} />
                    </RowBtn>
                  </div>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
      <MonitorsFooter state={state} countColumns={countColumns} />
    </table>
  );
}

/**
 * ajax/console.php:416-437: one line per group the monitor is in, parents
 * first, each segment opening Montage Review on that group (legacy
 * `?view=montagereview&GroupId=`): the group rides in the URL as `?group=`.
 */
function GroupLines({
  monitorId, paths,
}: { monitorId: number; paths: ReturnType<MonitorsListPageState['groupPathsFor']> }) {
  if (paths.length === 0) return null;
  return (
    <div className="ps-3.5 text-xs text-fg-dim" data-testid={`monitor-groups-${monitorId}`}>
      {paths.map((path) => (
        <div key={path.map((g) => g.id).join('-')} className="truncate">
          {path.map((group, i) => (
            <span key={group.id}>
              {i > 0 && ' > '}
              <Link to="/montagereview" search={{ group: group.id }} className="hover:text-accent hover:underline">
                {group.name}
              </Link>
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Legacy Source cell (console.js:300-310): the host or device, linked to the
 * editor for Monitors editors, over the resolution in the row's status class.
 */
function SourceCell({
  monitor, runtime, canEdit,
}: { monitor: MonitorType; runtime: MonitorRuntime | undefined; canEdit: boolean }) {
  const { t } = useTranslation();
  const source = sourceClass(monitor, runtime);
  const text = monitorSource(monitor) || t('({{count}})', { count: monitor.id });
  return (
    <td className="px-2 py-1 text-xs max-w-56" title={monitor.path ?? undefined}>
      <div className="truncate">
        {canEdit ? (
          <Link
            to="/monitors/$monitorId"
            params={{ monitorId: String(monitor.id) }}
            search={{ edit: true }}
            className="text-fg-muted hover:text-accent"
          >
            {text}
          </Link>
        ) : <span className="text-fg-muted">{text}</span>}
      </div>
      <div className={clsx('font-mono tabular-nums', SOURCE_TEXT[source.cls])} title={source.reason || undefined}>
        {monitor.width}x{monitor.height}
      </div>
    </td>
  );
}

/** Events-list search for a period's count: its lower bound and the monitor term. */
function countSearch(period: CountPeriod, scope: EventsScope) {
  const search: EventsScope & { start?: string; archived?: boolean } = { ...scope };
  const start = periodStart(period);
  if (start) search.start = start;
  if (period === 'archived') search.archived = true;
  return search;
}

/**
 * A period count over its size (console.js:314-327). The count links to the
 * events list for that period and scope when the grant can view events; a
 * period with no events reads 0 over 0.00B, as 1.39.59 prints it.
 */
function CountCell({
  period, cell, scope, linked, foot,
}: { period: CountPeriod; cell: PeriodCell; scope: EventsScope; linked: boolean; foot?: boolean }) {
  return (
    <td className={clsx('px-2 py-1 text-end font-mono tabular-nums text-xs whitespace-nowrap', foot && 'font-medium')}>
      {linked ? (
        <Link to="/events" search={countSearch(period, scope)} className="text-fg hover:text-accent">
          {cell.count}
        </Link>
      ) : <span className="text-fg">{cell.count}</span>}
      <div className="text-fg-dim">{humanFilesize(cell.disk)}</div>
    </td>
  );
}

/**
 * Legacy's footer row (console.js:15-78): the monitor count, bandwidth and
 * fps summed, and each period's total linked to the events list over the
 * monitors the table is showing, every page of them.
 */
function MonitorsFooter({
  state, countColumns,
}: { state: MonitorsListPageState; countColumns: CountPeriod[] }) {
  const { t } = useTranslation();
  const {
    isVisible, canSelect, matching, totals, runtimeTotals, hasRuntime, eventsScope, canViewEvents, zoneTotal, sortMode,
  } = state;
  // Everything left of Function shares one cell for the count.
  const lead: MonitorsColumnKey[] = ['id', 'thumbnail', 'name', 'manufacturer', 'model'];
  const leadSpan = lead.filter(isVisible).length + (canSelect ? 1 : 0) + (sortMode ? 1 : 0);
  const cell = 'px-2 py-1.5';
  return (
    <tfoot className="sticky bottom-0 bg-surface text-xs border-t border-border-subtle">
      <tr>
        {leadSpan > 0 && (
          <td colSpan={leadSpan} className={clsx(cell, 'text-fg-dim whitespace-nowrap')}>
            {t('Total: {{count}}', { count: matching.length })}
          </td>
        )}
        {isVisible('function') && (
          <td className={clsx(cell, 'font-mono tabular-nums text-fg-muted whitespace-nowrap')} data-testid="monitors-runtime-totals">
            {hasRuntime && (
              <>
                {formatBandwidthLegacy(runtimeTotals.bandwidth)}{' '}
                {formatFpsLegacy(runtimeTotals.captureFps)} / {formatFpsLegacy(runtimeTotals.analysisFps)}
              </>
            )}
          </td>
        )}
        {isVisible('source') && <td className={cell} />}
        {countColumns.map((period) => (
          <CountCell key={period} period={period} cell={totals[period]} scope={eventsScope} linked={canViewEvents} foot />
        ))}
        {isVisible('zones') && (
          <td className={clsx(cell, 'text-end font-mono tabular-nums')}>
            <Link to={ALL_ZONES_PATH} className="text-fg-muted hover:text-accent">{zoneTotal}</Link>
          </td>
        )}
        {isVisible('sequence') && <td className={cell} />}
        <td className={cell} />
      </tr>
    </tfoot>
  );
}

function RowBtn({
  children, tone, title, ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'danger'; title: string }) {
  return (
    <button
      type="button"
      aria-label={title}
      title={title}
      {...rest}
      className={clsx(
        'p-1 rounded text-fg-dim transition-colors',
        tone === 'danger' ? 'hover:text-danger' : 'hover:text-fg',
        'disabled:opacity-40 disabled:cursor-not-allowed',
      )}
    >
      {children}
    </button>
  );
}

// Action buttons that sit over the thumbnail in grid view. Stop propagation
// so clicks don't navigate into the monitor detail page.
function CardActions({
  onClone, onDelete, busy, name,
}: { onClone: () => void; onDelete: () => void; busy: boolean; name: string }) {
  const { t } = useTranslation();
  return (
    <div className="absolute top-1 end-1 z-20 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
      <ActionBtn
        title={t('Clone {{name}}', { name })}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClone(); }}
        disabled={busy}
      >
        <Copy size={14} />
      </ActionBtn>
      <ActionBtn
        title={t('Delete {{name}}', { name })}
        tone="danger"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onDelete(); }}
        disabled={busy}
      >
        <Trash2 size={14} />
      </ActionBtn>
    </div>
  );
}

function ActionBtn({
  children, tone, ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'danger' }) {
  return (
    <button
      type="button"
      {...rest}
      className={clsx(
        'p-1 rounded bg-black/60 text-white/80 transition-colors',
        tone === 'danger' ? 'hover:text-danger' : 'hover:text-white',
        'disabled:opacity-40 disabled:cursor-not-allowed',
      )}
    >
      {children}
    </button>
  );
}

/**
 * Width ÷ height as displayed: ZoneMinder stores a rotated camera's frame at
 * the sensor's dimensions and rotates on the way out.
 */
function displayAspect(monitor: MonitorType): number {
  const rotated = isOrientationRotated(monitor.orientation);
  const w = monitor.width || 16;
  const h = monitor.height || 9;
  return rotated ? h / w : w / h;
}
