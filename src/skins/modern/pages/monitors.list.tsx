import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Copy, Trash2 } from 'lucide-react';
import { MonitorPreview } from '@/components/monitors/MonitorPreview';
import { Checkbox } from '@/components/common/Checkbox';
import { MonitorsListLayout } from '../layouts/MonitorsListLayout';
import { formatFps, runtimeTone, type MonitorRuntime, type RuntimeTone } from '@/features/monitors/useMonitorStatuses';
import { consoleColumnLabel } from '@/features/console/consoleColumns';
import { monitorSource } from '@/features/monitors/filterMonitors';
import type { MonitorsListPageState } from '@/features/monitors/useMonitorsListPage';
import type { MonitorsSortKey } from '@/features/monitors/monitorsTable';
import type { Monitor as MonitorType } from '@/types';
import { isOrientationRotated } from '@/types';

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
  onClone,
  onDelete,
  busy,
}: {
  monitor: MonitorType;
  runtime: MonitorRuntime | undefined;
  isStreaming: boolean;
  onClone: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const { t, i18n } = useTranslation();
  const capturingLabel = useCapturingLabel();
  const isActive = monitor.capturing !== 'None';
  const tone: RuntimeTone = isActive ? runtimeTone(runtime?.status) : 'unknown';

  return (
    <Link
      to="/monitors/$monitorId"
      params={{ monitorId: String(monitor.id) }}
      className={clsx(
        'group relative block rounded overflow-hidden',
        'bg-surface border border-border-subtle',
        'hover:border-accent transition-colors',
      )}
    >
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

        <CardActions onClone={onClone} onDelete={onDelete} busy={busy} name={monitor.name} />
      </div>

      {/* Name + state ribbon under the picture, not painted over it. */}
      <div className="px-2 py-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden
            className={clsx('shrink-0 w-1.5 h-1.5 rounded-full', LENS[tone])}
          />
          <span className="text-sm text-fg truncate">{monitor.name}</span>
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
              {runtime.status} · {formatFps(runtime.captureFps, i18n.language)}
            </span>
          ) : (
            <span className="ms-auto text-xs font-mono tabular-nums text-fg-faint">
              {monitor.width}x{monitor.height}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

/** The cells a click on the row leaves alone: they do their own thing. */
const OWN_CLICK = 'a, button, input, label, select';

/**
 * Legacy's console table (console.php, console.js): one row per monitor,
 * a checkbox column for editors where a click anywhere else on the row
 * toggles the box too, headers that sort, and the columns the operator
 * chose. Event counts and the footer come with the next pass.
 */
function MonitorsTable({ state }: { state: MonitorsListPageState }) {
  const { t, i18n } = useTranslation();
  const capturingLabel = useCapturingLabel();
  const {
    rows, runtimeById, liveSessions, isVisible, sortKey, sortDir, toggleSort,
    canSelect, selectedIds, toggleSelected, toggleAllOnPage, clone, requestDelete, busy,
    manufacturerName, modelName,
  } = state;
  const allOnPage = rows.length > 0 && rows.every((m) => selectedIds.has(m.id));
  const someOnPage = rows.some((m) => selectedIds.has(m.id));

  const header = (key: MonitorsSortKey, align: 'start' | 'end' = 'start') => {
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
      </th>
    );
  };

  return (
    <table className="w-full text-sm border-collapse">
      <thead className="sticky top-0 z-10 bg-surface text-xs">
        <tr className="border-b border-border-subtle">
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
          {isVisible('zones') && header('zones', 'end')}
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
              onClick={canSelect ? (e) => {
                if ((e.target as Element).closest(OWN_CLICK)) return;
                toggleSelected(monitor.id);
              } : undefined}
              className={clsx(
                'border-b border-border-subtle transition-colors',
                selected ? 'bg-accent/10' : 'hover:bg-surface-2',
                canSelect && 'cursor-pointer',
              )}
            >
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
                    <Link
                      to="/monitors/$monitorId"
                      params={{ monitorId: String(monitor.id) }}
                      className="text-fg hover:text-accent truncate"
                    >
                      {monitor.name}
                    </Link>
                    {liveSessions.includes(monitor.id) && (
                      <span className="flex items-center gap-1 text-xs text-fg-dim">
                        <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-recording" />
                        {t('Streaming')}
                      </span>
                    )}
                  </div>
                </td>
              )}
              {isVisible('manufacturer') && (
                <td className="px-2 py-1 text-fg-muted">{manufacturerName(monitor.manufacturer_id)}</td>
              )}
              {isVisible('model') && (
                <td className="px-2 py-1 text-fg-muted">{modelName(monitor.model_id)}</td>
              )}
              {isVisible('function') && (
                <td className="px-2 py-1">
                  <div className={clsx('text-xs', isActive ? 'text-fg-muted' : 'text-fg-faint')}>
                    {capturingLabel(monitor.capturing)}
                  </div>
                  <div className={clsx('text-xs font-mono tabular-nums', RUNTIME_TEXT[tone])}>
                    {!isActive
                      ? t('Inactive')
                      : runtime
                        ? `${runtime.status} · ${formatFps(runtime.captureFps, i18n.language)}`
                        : t('Active')}
                  </div>
                </td>
              )}
              {isVisible('source') && (
                <td className="px-2 py-1 text-xs text-fg-muted max-w-56 truncate" title={monitor.path ?? undefined}>
                  {monitorSource(monitor)}
                </td>
              )}
              {isVisible('zones') && (
                <td className="px-2 py-1 text-end font-mono tabular-nums text-xs text-fg-muted">{monitor.zone_count ?? 0}</td>
              )}
              {isVisible('sequence') && (
                <td className="px-2 py-1 text-end font-mono tabular-nums text-xs text-fg-muted">{monitor.sequence ?? ''}</td>
              )}
              <td className="px-2 py-1">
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
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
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
