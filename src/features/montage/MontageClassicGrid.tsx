import { useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent, type Ref } from 'react';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { StreamCell, type StreamStats } from '@/components/common/StreamCell';
import { ZonesOverlay } from '@/features/events/ZonesOverlay';
import { displayDimensions } from '@/features/monitors/orientation';
import { useMonitorStatuses, formatFps, type MonitorRuntime } from '@/features/monitors/useMonitorStatuses';
import type { MontageStatusPosition } from '@/stores/montage';
import type { Monitor, StreamProtocol } from '@/types';
import { GRIDSTACK_COLUMNS, type GridStackItem } from './layoutFormat';
import { MONTAGE_RATIOS, ratioOptionLabel } from './ratio';
import { TileControls } from './TileControls';
import { useTileZoom } from './tileZoom';
import { WebsiteTile } from './WebsiteTile';
import { isWebsiteMonitor } from './websiteMonitor';

export interface MontageClassicGridProps {
  /** Monitors to display, in display order. */
  monitors: Monitor[];
  columns: number;
  protocol: StreamProtocol;
  statusPosition?: MontageStatusPosition;
  /** Legacy "Edit Layout": cells become draggable; drop reorders. */
  editMode?: boolean;
  onReorder?: (fromId: number, toId: number) => void;
  /**
   * Tile geometry on legacy's 48-column canvas. When present the wall is a
   * 48-column grid and each tile spans its own `w` columns from its own `x`,
   * so a layout with mixed tile sizes comes back the size it was saved.
   */
  items?: GridStackItem[] | null;
  /** Edit Layout resize handle: the tile's new width in grid columns. */
  onResize?: (monitorId: number, columns: number) => void;
  /** The grid element, so Save can measure the tiles. */
  gridRef?: Ref<HTMLDivElement>;
  /** Per-cell size from the Width / Height / Scale selects. */
  cellStyle?: (monitor: Monitor) => CSSProperties;
  /** Draw each monitor's zone polygons over its tile. */
  showZones?: boolean;
  /**
   * Legacy Fit: the wall becomes one absolutely-positioned canvas of this
   * height, and `cellStyle` supplies each tile's packed position.
   */
  fitHeight?: number;
  /** That tile's Ratio choice (legacy per-monitor `ratio<id>` select). */
  ratioFor?: (monitorId: number) => string;
  /** Change one tile's Ratio; the select shows while the tile is hovered. */
  onRatioChange?: (monitorId: number, ratio: string) => void;
  /** Viewing timeout or Pause All: every stream is stopped until resumed. */
  streamsStopped?: boolean;
}

/**
 * Legacy ZM-style flat montage grid: a CSS grid of live cells, each with
 * the "outside bottom" caption (name + runtime state + capture fps) unless
 * the status-position select says otherwise. Mirrors `?view=montage` —
 * no mosaic splits. The toolbar lives in the page.
 *
 * Cells are gated on viewport visibility and the live-tile budget, so a
 * 48-camera wall only streams what is on screen.
 */
export function MontageClassicGrid({
  monitors, columns, protocol, statusPosition = 'outside', editMode = false, onReorder, cellStyle,
  showZones = false, fitHeight, ratioFor, onRatioChange, items, onResize, gridRef, streamsStopped = false,
}: MontageClassicGridProps) {
  const { t } = useTranslation();
  const { byId: runtimeById } = useMonitorStatuses(monitors.length > 0 && statusPosition !== 'hidden');
  const [draggingId, setDraggingId] = useState<number | null>(null);

  if (monitors.length === 0) {
    return (
      <div
        className="bg-white rounded-sm border border-zinc-300 p-12 text-center text-zinc-500 text-sm"
        data-testid="montage-classic-empty"
      >
        {t('No monitors to display.')}
      </div>
    );
  }

  // Fit packs the tiles absolutely, so the column grid steps aside there.
  const placed = fitHeight == null && items ? items : null;
  const itemById = new Map((placed ?? []).map((i) => [i.id, i]));

  return (
    // dir="ltr": the wall is physical media and never mirrors.
    <div
      dir="ltr"
      ref={gridRef}
      data-testid="montage-classic-grid"
      data-columns={placed ? GRIDSTACK_COLUMNS : columns}
      className={fitHeight == null ? 'grid gap-1' : 'relative'}
      data-fit={fitHeight == null ? undefined : 'true'}
      style={fitHeight == null
        ? { gridTemplateColumns: `repeat(${placed ? GRIDSTACK_COLUMNS : columns}, minmax(0, 1fr))` }
        : { height: fitHeight }}
    >
      {monitors.map((m) => (
        <ClassicCell
          key={m.id}
          monitor={m}
          protocol={protocol}
          runtime={runtimeById[m.id]}
          statusPosition={statusPosition}
          style={cellStyle?.(m)}
          item={itemById.get(String(m.id))}
          onResize={onResize}
          showZones={showZones}
          editMode={editMode}
          fitted={fitHeight != null}
          ratio={ratioFor?.(m.id)}
          onRatioChange={onRatioChange}
          streamsStopped={streamsStopped}
          isDragging={draggingId === m.id}
          onDragStart={() => setDraggingId(m.id)}
          onDragEnd={() => setDraggingId(null)}
          onDrop={() => { if (draggingId != null) onReorder?.(draggingId, m.id); setDraggingId(null); }}
        />
      ))}
    </div>
  );
}

/** The gridstack handles that change a tile's width, besides the right edge. */
const RESIZE_HANDLES = [
  { id: 'w', edge: 'start', className: 'inset-y-0 left-0 w-2 cursor-ew-resize' },
  { id: 'nw', edge: 'start', className: 'top-0 left-0 size-3 cursor-nwse-resize' },
  { id: 'sw', edge: 'start', className: 'bottom-0 left-0 size-3 cursor-nesw-resize' },
  { id: 'ne', edge: 'end', className: 'top-0 right-0 size-3 cursor-nesw-resize' },
  { id: 'se', edge: 'end', className: 'bottom-0 right-0 size-3 cursor-nwse-resize' },
] as const;

/* -------------------------------------------------------------------------- */
/*  Cell                                                                      */
/* -------------------------------------------------------------------------- */

function ClassicCell({
  monitor, protocol, runtime, statusPosition, style, showZones, editMode, fitted = false, isDragging, onDragStart, onDragEnd, onDrop,
  ratio, onRatioChange, item, onResize, streamsStopped,
}: {
  monitor: Monitor;
  protocol: StreamProtocol;
  runtime: MonitorRuntime | undefined;
  statusPosition: MontageStatusPosition;
  style?: CSSProperties;
  /** This tile's place on the 48-column canvas, when a layout sets one. */
  item?: GridStackItem;
  onResize?: (monitorId: number, columns: number) => void;
  showZones: boolean;
  editMode: boolean;
  /** Legacy Fit: the cell is a packed box, so the frame fills what the caption leaves. */
  fitted?: boolean;
  isDragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: () => void;
  ratio?: string;
  onRatioChange?: (monitorId: number, ratio: string) => void;
  streamsStopped: boolean;
}) {
  const { t, i18n } = useTranslation();
  const frameRef = useRef<HTMLDivElement>(null);
  const zoom = useTileZoom();
  const [stats, setStats] = useState<StreamStats | null>(null);
  // Legacy `#monitorStatus<id>` (`Monitor::getMonitorStateHTML`): the state,
  // the viewing, capture and (while analysing) analysis fps, `Name (id=N)`
  // and the player. An fps not known yet is left out.
  const nameLabel = `${monitor.name} (id=${monitor.id})`;
  const live = !streamsStopped && !isWebsiteMonitor(monitor);
  const fps = [
    { title: t('Viewing FPS'), value: live ? stats?.viewingFps : null },
    { title: t('Capturing FPS'), value: runtime?.captureFps },
    { title: t('Analysis FPS'), value: monitor.analysing === 'None' ? null : runtime?.analysisFps },
  ].flatMap(({ title, value }) => (value == null ? [] : [{ title, text: formatFps(value, i18n.language) }]));
  const state = `${t('State')}:${runtime?.status ?? ''}`;
  const mode = live && stats ? (stats.protocol === 'webrtc' ? 'WebRTC' : 'HLS') : '';
  const caption = [state, ...fps.map((f) => f.text), mode].filter(Boolean).join(' ');
  // Legacy's gridstack resize handles. Width is all that persists there too:
  // `sizeToContent` recomputes the height from the tile, and so do we. That
  // leaves its top and bottom handles nothing to do, so they are not drawn.
  const drag = useRef<{ startX: number; startW: number; columnWidth: number; sign: 1 | -1 } | null>(null);
  const setWidth = (next: number) => {
    if (!item || !onResize) return;
    const w = Math.max(1, Math.min(GRIDSTACK_COLUMNS, next));
    if (w !== item.w) onResize(monitor.id, w);
  };
  const onHandleDown = (e: PointerEvent<HTMLElement>) => {
    const grid = e.currentTarget.closest<HTMLElement>('[data-testid="montage-classic-grid"]');
    const columnWidth = grid ? grid.clientWidth / GRIDSTACK_COLUMNS : 0;
    if (!item || !columnWidth) return;
    const sign = e.currentTarget.dataset.edge === 'start' ? -1 : 1;
    drag.current = { startX: e.clientX, startW: item.w, columnWidth, sign };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onHandleMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    setWidth(d.startW + d.sign * Math.round((e.clientX - d.startX) / d.columnWidth));
  };
  const onHandleUp = (e: PointerEvent<HTMLElement>) => {
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!item) return;
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    setWidth(item.w + step);
  };

  const handleEvents = {
    onPointerDown: onHandleDown, onPointerMove: onHandleMove, onPointerUp: onHandleUp, onPointerCancel: onHandleUp,
  };

  const dragProps = editMode ? {
    draggable: true,
    onDragStart: (e: DragEvent<HTMLDivElement>) => { e.dataTransfer.effectAllowed = 'move'; onDragStart(); },
    onDragOver: (e: DragEvent<HTMLDivElement>) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; },
    onDrop: (e: DragEvent<HTMLDivElement>) => { e.preventDefault(); onDrop(); },
    onDragEnd,
  } : {};
  return (
    <div
      data-testid={`montage-classic-cell-${monitor.id}`}
      data-gs-id={item ? monitor.id : undefined}
      data-gs-x={item?.x}
      data-gs-w={item?.w}
      className={clsx(
        'group bg-white border border-zinc-300 rounded-sm overflow-hidden flex flex-col min-w-0 relative',
        editMode && 'cursor-grab ring-2 ring-[#337ab7]/60',
        isDragging && 'opacity-40',
      )}
      style={item ? { ...style, gridColumn: `${item.x + 1} / span ${item.w}` } : style}
      {...dragProps}
    >
      <div
        ref={frameRef}
        className={clsx('relative w-full overflow-hidden bg-zinc-900', fitted && 'flex-1 min-h-0')}
        style={fitted ? undefined : { aspectRatio: style?.aspectRatio ?? '16 / 9' }}
        {...(editMode ? {} : zoom.gestures)}
      >
        <div className="absolute inset-0" style={zoom.style}>
          {/* A WebSite monitor is a page, not a camera (legacy
              `Monitor::getStreamHTML` embeds it instead of a stream). */}
          {isWebsiteMonitor(monitor) ? (
            <WebsiteTile monitor={monitor} paused={streamsStopped} />
          ) : streamsStopped ? (
            // Viewing timeout or Pause All: the stream is torn down until resumed.
            <div className="absolute inset-0" data-testid={`montage-classic-stopped-${monitor.id}`} />
          ) : (
            <StreamCell
              protocol={protocol}
              monitorId={monitor.id}
              monitorName={monitor.name}
              orientation={monitor.orientation}
              showName={statusPosition === 'inside'}
              statusText={statusPosition === 'inside' && runtime ? caption : undefined}
              onStats={setStats}
              autoStart
              gated
              // Legacy `on_scroll` stops a tile as soon as it leaves the
              // viewport; each monitor has one tile here.
              releaseNow
              compact
            />
          )}
          {showZones && (
            <ZonesOverlay
              monitorId={monitor.id}
              monitorWidth={displayDimensions(monitor).width}
              monitorHeight={displayDimensions(monitor).height}
            />
          )}
        </div>
        {!editMode && <TileControls monitorId={monitor.id} targetRef={frameRef} zoom={zoom} />}
        {/* Legacy `#ratioControl<id>`: slides in under the tile buttons
            while the pointer is over the tile, in either mode. */}
        {onRatioChange && (
          <select
            value={ratio ?? 'auto'}
            onChange={(e) => onRatioChange(monitor.id, e.target.value)}
            aria-label={t('Ratio for {{name}}', { name: monitor.name })}
            data-testid={`montage-classic-ratio-${monitor.id}`}
            className="absolute top-11 end-0.5 z-20 min-w-[130px] rounded-sm border border-zinc-400 bg-zinc-400/50 px-1 py-0.5 text-xs text-zinc-900 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
          >
            {MONTAGE_RATIOS.map((r) => (
              <option key={r} value={r}>
                {r === 'auto' ? t('Auto') : r === 'real' ? t('Real') : ratioOptionLabel(r)}
              </option>
            ))}
          </select>
        )}
        {statusPosition === 'hover' && (
          <div
            data-testid={`montage-classic-hover-${monitor.id}`}
            className="absolute inset-x-0 bottom-0 z-10 flex items-center gap-2 px-2 py-1 bg-black/60 text-white text-xs opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
          >
            <span className="truncate">{nameLabel}</span>
            <span className="ms-auto tabular-nums whitespace-nowrap">{caption}</span>
          </div>
        )}
      </div>
      {statusPosition === 'outside' && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 px-2 py-1 text-xs border-t border-zinc-200 bg-zinc-50 text-zinc-700">
          <span className="flex flex-wrap gap-x-2 tabular-nums" data-testid={`montage-classic-status-${monitor.id}`}>
            <span>{state}</span>
            {fps.map((f) => <span key={f.title} title={f.title}>{f.text}</span>)}
          </span>
          <Link
            to="/monitors/$monitorId"
            params={{ monitorId: String(monitor.id) }}
            className="text-[#337ab7] hover:underline truncate"
          >
            {nameLabel}
          </Link>
          <span data-testid={`montage-classic-mode-${monitor.id}`}>{mode}</span>
        </div>
      )}
      {editMode && item && onResize && RESIZE_HANDLES.map((h) => (
        // The right edge below is the one a keyboard and a screen reader get.
        <span
          key={h.id}
          aria-hidden
          data-edge={h.edge}
          data-testid={`montage-classic-resize-${h.id}-${monitor.id}`}
          {...handleEvents}
          className={clsx('absolute z-40 touch-none bg-[#337ab7]/50 hover:bg-[#337ab7]', h.className)}
        />
      ))}
      {editMode && item && onResize && (
        <button
          type="button"
          role="slider"
          tabIndex={0}
          aria-label={t('Width of {{name}} in grid columns', { name: monitor.name })}
          aria-valuemin={1}
          aria-valuemax={GRIDSTACK_COLUMNS}
          aria-valuenow={item.w}
          data-testid={`montage-classic-resize-${monitor.id}`}
          {...handleEvents}
          onKeyDown={onHandleKey}
          className="absolute inset-y-0 end-0 z-30 w-2 cursor-ew-resize bg-[#337ab7]/50 hover:bg-[#337ab7] touch-none"
        />
      )}
    </div>
  );
}
