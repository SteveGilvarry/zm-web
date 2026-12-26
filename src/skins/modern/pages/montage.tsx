import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import {
  Filter,
  Maximize2,
  Pause,
  Play,
  Wifi,
  Radio,
  RotateCw,
  LayoutGrid,
  SlidersHorizontal,
} from 'lucide-react';
import { AppShell } from '@/skins/AppShell';
import { StreamCell, type StreamStats } from '@/components/common/StreamCell';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/common/Modal';
import { useMontageIdle } from '@/features/montage/useMontageIdle';
import { TileControls } from '@/features/montage/TileControls';
import { useTileZoom } from '@/features/montage/tileZoom';
import { WebsiteTile } from '@/features/montage/WebsiteTile';
import { isWebsiteMonitor } from '@/features/montage/websiteMonitor';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { usePerms } from '@/features/auth/usePerms';
import { ZonesOverlay } from '@/features/events/ZonesOverlay';
import { displayDimensions } from '@/features/monitors/orientation';
import { MosaicView } from '@/features/montage/MosaicView';
import { leafMonitors } from '@/features/montage/mosaic';
import { MONTAGE_RATIOS, fitBoxStyle, ratioOptionLabel } from '@/features/montage/ratio';
import { useMontageRatio } from '@/features/montage/useMontageRatio';
import { SavedLayoutsMenu } from '@/features/montage/SavedLayoutsMenu';
import { MonitorFilterBar } from '@/features/monitors/MonitorFilterBar';
import { useMonitorFilter } from '@/features/monitors/useMonitorFilter';
import { useMontagePage, useMontagePresets, type MontagePreset } from '@/features/montage/useMontagePage';
import {
  formatFps,
  runtimeTone,
  useMonitorStatuses,
  type MonitorRuntime,
  type RuntimeTone,
} from '@/features/monitors/useMonitorStatuses';
import { reportedFps } from '@/features/zmnext/engine';
import { MAX_LIVE_TILES_OPTIONS } from '@/stores/ui';
import type { MontageStatusPosition } from '@/stores/montage';
import type { Monitor, StreamProtocol } from '@/types';
import { ToolbarDisclosure } from '../components/ToolbarDisclosure';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

/** Runtime readout tone — grey unless something is actually wrong. */
const TONE_TEXT: Record<RuntimeTone, string> = {
  ok: 'text-fg-dim',
  warn: 'text-warn',
  down: 'text-danger',
  unknown: 'text-fg-faint',
};

const TONE_DOT: Record<RuntimeTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  down: 'bg-danger',
  unknown: 'bg-fg-faint',
};

const field = clsx(
  'bg-surface border border-border-subtle rounded',
  'text-fg focus:outline-none focus:border-accent transition-colors',
);
const toolBtn = 'p-1.5 rounded text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors';

// The bar reports through the shared filter store, which the page reads for
// itself (useMonitorFilter below), so its callback has nothing left to do.
const noop = () => {};

/**
 * Montage — the modern wall.
 *
 * The mosaic is the page: one control line above it, and everything the
 * operator touches once a session — the preset shapes, the saved layouts,
 * the caption position and the live-tile budget — behind two disclosures
 * rather than spread over two permanent rows (docs/DESIGN.md).
 */
export default function MontagePage() {
  const { t } = useTranslation();
  const page = useMontagePage();
  const presets = useMontagePresets();
  useDocumentTitle(t('Montage'));
  const {
    tree, setTree, protocol, monitors, enabledMonitors, monitorById, filteredIds,
    setFilteredMonitors, streamGeneration, cellsOnScreen, gridRef, picking,
    statusPosition, setStatusPosition, maxLiveTiles, setMaxLiveTiles,
    showZones, setShowZones,
  } = page;
  const { can } = usePerms();
  // A paused wall has nothing left to time out.
  const idle = useMontageIdle(page.isAuthenticated && page.cellsOnScreen > 0 && !page.paused);
  const { byId: runtimeById } = useMonitorStatuses(page.isAuthenticated && statusPosition !== 'hidden');

  // The filter bar lives behind a disclosure, so the wall applies the shared
  // selections itself rather than waiting for the bar to be on screen.
  const { filtered, activeCount } = useMonitorFilter(monitors);
  useEffect(() => {
    setFilteredMonitors(filtered);
  }, [filtered, setFilteredMonitors]);

  // Ratio: `auto` averages the cameras the wall actually shows.
  const onScreen = useMemo(
    () => leafMonitors(tree).flatMap((id) => {
      const m = id == null ? undefined : monitorById.get(id);
      return m && filteredIds.has(m.id) ? [m] : [];
    }),
    [tree, monitorById, filteredIds],
  );
  const ratios = useMontageRatio(onScreen);
  // How many cells show each monitor. A tile may tear its stream down the
  // moment it stops (Pause All) only when no other cell shares it.
  const tilesPerMonitor = useMemo(() => {
    const counts = new Map<number, number>();
    for (const id of leafMonitors(tree)) if (id != null) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  }, [tree]);
  const ratioLabel = (r: string): string =>
    r === 'auto' ? t('Auto') : r === 'real' ? t('Real') : (ratioOptionLabel(r) ?? r);

  // Grid presets keep their 1×1 / 2×2 labels; only the named ones translate.
  const presetLabel = (p: MontagePreset): string => {
    switch (p.id) {
      case 'banner': return t('Banner');
      case 'pip': return t('PIP');
      default: return p.label;
    }
  };

  const positionLabel = (p: MontageStatusPosition): string => {
    switch (p) {
      case 'inside': return t('Inside bottom');
      case 'outside': return t('Outside bottom');
      case 'hidden': return t('Hidden');
      case 'hover': return t('Show on hover');
    }
  };

  if (!page.isAuthenticated) return null;

  return (
    <AppShell title={t('Montage')}>
      <main className="flex-1 min-h-0 min-w-0 flex flex-col">
        {!page.headerHidden && (
          <div className="flex items-center gap-2 px-3 h-11 shrink-0 border-b border-border-subtle bg-surface">
            <ToolbarDisclosure label={t('Layout')} icon={LayoutGrid}>
              <div className="space-y-3">
                <div>
                  <p className="text-xs text-fg-dim mb-1.5">{t('Preset shapes')}</p>
                  <div role="group" aria-label={t('Layout presets')} className="flex flex-wrap items-center gap-1">
                    {presets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => page.applyPreset(p)}
                        className="px-2 py-1 rounded border border-border-subtle text-xs text-fg-muted hover:text-fg hover:border-border transition-colors"
                        title={t('Apply {{layout}} layout', { layout: presetLabel(p) })}
                      >
                        {presetLabel(p)}
                      </button>
                    ))}
                  </div>
                </div>
  
                {/* Saved-layout CRUD — pick a named arrangement, save the
                    current one, or update / rename / delete the loaded one. */}
                <SavedLayoutsMenu
                  currentTree={tree}
                  statusPosition={statusPosition}
                  ratioFor={ratios.ratioFor}
                  onLoad={(layout) => {
                    setTree(layout.tree);
                    if (layout.statusPosition) setStatusPosition(layout.statusPosition);
                    // Legacy `selectLayout` sets each tile's Ratio from `monitorRatio`.
                    if (layout.monitorRatio) ratios.setRatios(layout.monitorRatio);
                  }}
                />
              </div>
            </ToolbarDisclosure>
  
            <div
              role="group"
              aria-label={t('Stream protocol')}
              className="shrink-0 flex items-center gap-0.5 rounded border border-border-subtle p-0.5"
            >
              <button
                type="button"
                aria-pressed={protocol === 'webrtc'}
                onClick={() => page.changeProtocol('webrtc')}
                className={clsx(
                  'flex items-center gap-1 px-2 py-0.5 rounded text-xs transition-colors',
                  protocol === 'webrtc' ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
                )}
              >
                <Wifi size={12} aria-hidden />
                WebRTC
              </button>
              <button
                type="button"
                aria-pressed={protocol === 'hls'}
                onClick={() => page.changeProtocol('hls')}
                className={clsx(
                  'flex items-center gap-1 px-2 py-0.5 rounded text-xs transition-colors',
                  protocol === 'hls' ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
                )}
              >
                <Radio size={12} aria-hidden />
                HLS
              </button>
            </div>
  
            <span className="text-xs font-mono tabular-nums text-fg-dim">
              {t('{{count}} cell', { count: cellsOnScreen })}
            </span>
  
            <div className="ms-auto flex items-center gap-2 shrink-0">
              <ToolbarDisclosure label={t('Filters')} icon={Filter} count={activeCount} align="end">
                <MonitorFilterBar monitors={monitors} onChange={noop} />
              </ToolbarDisclosure>
  
              <ToolbarDisclosure label={t('Display')} icon={SlidersHorizontal} align="end">
                <div className="space-y-3 min-w-[16rem]">
                  <label
                    className="flex flex-col gap-1 text-xs text-fg-dim"
                    title={t('The shape of every tile; each tile can override it from its own controls')}
                  >
                    {t('Ratio')}
                    <select
                      aria-label={t('Ratio')}
                      value={ratios.ratio}
                      onChange={(e) => ratios.setRatio(e.target.value)}
                      className={clsx(field, 'px-2 py-1 text-sm cursor-pointer')}
                    >
                      {MONTAGE_RATIOS.map((r) => (
                        <option key={r} value={r}>{ratioLabel(r)}</option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-xs text-fg-dim">
                    {t('Monitor status position')}
                    <select
                      aria-label={t('Monitor status position')}
                      value={statusPosition}
                      onChange={(e) => setStatusPosition(e.target.value as MontageStatusPosition)}
                      className={clsx(field, 'px-2 py-1 text-sm cursor-pointer')}
                    >
                      {(['inside', 'outside', 'hidden', 'hover'] as const).map((p) => (
                        <option key={p} value={p}>{positionLabel(p)}</option>
                      ))}
                    </select>
                  </label>
  
                  <label
                    className="flex flex-col gap-1 text-xs text-fg-dim"
                    title={t('How many tiles may stream at once in this browser; the rest wait for a free slot')}
                  >
                    {t('Live tile limit')}
                    <select
                      aria-label={t('Live tile limit')}
                      value={maxLiveTiles}
                      onChange={(e) => setMaxLiveTiles(Number(e.target.value))}
                      className={clsx(field, 'px-2 py-1 text-sm cursor-pointer')}
                    >
                      {[...MAX_LIVE_TILES_OPTIONS, ...(MAX_LIVE_TILES_OPTIONS.includes(maxLiveTiles as 12) ? [] : [maxLiveTiles])]
                        .sort((a, b) => a - b)
                        .map((n) => (
                          <option key={n} value={n}>{t('{{count}} live', { count: n })}</option>
                        ))}
                    </select>
                  </label>
  
                  {can('system', 'View') && (
                    <label className="flex items-center gap-2 text-xs text-fg-dim">
                      <input
                        type="checkbox"
                        checked={showZones}
                        onChange={(e) => setShowZones(e.target.checked)}
                        className="accent-accent"
                      />
                      {t('Show Zones')}
                    </label>
                  )}
                </div>
              </ToolbarDisclosure>
  
              {/* Legacy `#pauseAllBtn`: stops every stream until resumed. */}
              <button
                type="button"
                onClick={page.togglePaused}
                aria-pressed={page.paused}
                data-testid="montage-pause-all"
                className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors"
              >
                {page.paused ? <Play size={12} aria-hidden /> : <Pause size={12} aria-hidden />}
                {page.paused ? t('Resume All') : t('Pause All')}
              </button>
              <button
                type="button"
                onClick={page.restartAll}
                className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors"
                title={t('Restart all streams')}
              >
                <RotateCw size={12} aria-hidden />
                {t('Restart')}
              </button>
              <button
                type="button"
                onClick={page.toggleFullscreen}
                className={toolBtn}
                title={t('Fullscreen')}
                aria-label={t('Fullscreen')}
              >
                <Maximize2 size={16} />
              </button>
            </div>
          </div>
        )}

        {/* Mosaic viewport — the page. Needs display:flex so the MosaicView
            wrapper can take its own flex share and resolve percentage
            heights inside the tree. */}
        <div ref={gridRef} dir="ltr" className="flex flex-col flex-1 min-h-0 bg-bg-sunken overflow-hidden">
          <RequirePerm feature="stream" level="View" fallback="message">
          <MosaicView
            tree={tree}
            onChange={(next) => setTree(next)}
            renderCell={(monitorId) => {
              if (monitorId == null) return null;
              const m = monitorById.get(monitorId);
              if (!m) {
                return (
                  <div className="absolute inset-0 flex items-center justify-center text-fg-dim text-xs">
                    {t('Monitor {{id}} not found', { id: monitorId })}
                  </div>
                );
              }
              // Cell is occupied but filtered out — render a dimmed
              // placeholder so the layout itself isn't disturbed.
              if (!filteredIds.has(m.id)) {
                return (
                  <div className="absolute inset-0 flex items-center justify-center bg-bg-sunken text-fg-faint text-xs">
                    {t('{{name}} (filtered)', { name: m.name })}
                  </div>
                );
              }
              // Viewing timeout or Pause All: no live cells until resumed.
              if (idle.prompted || page.paused) {
                return <div className="absolute inset-0 bg-bg-sunken" data-testid={`montage-stopped-${m.id}`} />;
              }
              return (
                <MonitorTile
                  key={m.id}
                  monitor={m}
                  runtime={runtimeById[m.id]}
                  protocol={protocol}
                  streamGeneration={streamGeneration}
                  statusPosition={statusPosition}
                  showZones={showZones}
                  soleTile={tilesPerMonitor.get(m.id) === 1}
                  aspectRatio={ratios.aspectFor(m)}
                  ratio={ratios.ratioFor(m.id)}
                  onRatioChange={(r) => ratios.setRatioFor(m.id, r)}
                />
              );
            }}
            onSplit={page.split}
            onClose={page.close}
            onChooseMonitor={page.chooseMonitor}
          />
          </RequirePerm>
        </div>

        {/* Monitor picker — shown when an operator clicks a vacant cell */}
        {picking && (
          <MonitorPicker
            monitors={enabledMonitors}
            onPick={page.pickMonitor}
            onCancel={page.cancelPick}
          />
        )}

        {/* `ZM_WEB_VIEWING_TIMEOUT`: every stream is stopped until answered. */}
        <Modal isOpen={idle.prompted} onClose={idle.resume} title={t('Are you still watching?')}>
          <p className="text-sm text-fg-muted mb-4">{t('Video paused. Continue watching?')}</p>
          <Button variant="primary" onClick={idle.resume}>{t('Yes')}</Button>
        </Modal>
      </main>
    </AppShell>
  );
}

/**
 * One monitor on the wall: its stream, zones and controls, and the caption
 * where the operator put it. The caption gives the state, the rate this
 * browser is painting and the rate the camera delivers; the first is left out
 * until it has been measured. A component of its own because that rate is per
 * tile state.
 */
function MonitorTile({
  monitor: m, runtime, protocol, streamGeneration, statusPosition, showZones, soleTile,
  aspectRatio, ratio, onRatioChange,
}: {
  monitor: Monitor;
  runtime: MonitorRuntime | undefined;
  protocol: StreamProtocol;
  streamGeneration: number;
  statusPosition: MontageStatusPosition;
  showZones: boolean;
  /** No other cell shows this monitor, so its stream may go at once. */
  soleTile: boolean;
  aspectRatio: string | undefined;
  ratio: string;
  onRatioChange: (ratio: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [stats, setStats] = useState<StreamStats | null>(null);
  const website = isWebsiteMonitor(m);
  const viewingFps = website ? null : stats?.viewingFps;

  let caption: string | undefined;
  if (runtime) {
    const captureFps = reportedFps(m, runtime.captureFps);
    const capture = captureFps == null ? null : formatFps(captureFps, i18n.language);
    caption = [
      runtime.status,
      viewingFps != null && t('View: {{fps}}', { fps: formatFps(viewingFps, i18n.language) }),
      capture && (viewingFps == null ? capture : t('Capture: {{fps}}', { fps: capture })),
    ].filter(Boolean).join(' · ');
  }

  const zones = showZones ? (
    <ZonesOverlay
      monitorId={m.id}
      monitorWidth={displayDimensions(m).width}
      monitorHeight={displayDimensions(m).height}
    />
  ) : null;
  // A WebSite monitor is a page, not a camera: no camera shape and, as in
  // legacy, no Ratio.
  const framed = website ? (
    <TileFrame monitorId={m.id}><WebsiteTile monitor={m} />{zones}</TileFrame>
  ) : (
    <TileFrame
      monitorId={m.id}
      monitorName={m.name}
      aspectRatio={aspectRatio}
      ratio={ratio}
      onRatioChange={onRatioChange}
    >
      <StreamCell
        key={`${protocol}-${streamGeneration}`}
        protocol={protocol}
        monitorId={m.id}
        monitorName={m.name}
        statusText={statusPosition === 'inside' ? caption : undefined}
        showName={statusPosition === 'inside'}
        orientation={m.orientation}
        onStats={setStats}
        autoStart
        gated
        releaseNow={soleTile}
        compact
        // rotationFit defaults to 'auto': it measures the cell's actual shape
        // and picks fill when the cell ends up portrait, fit otherwise.
      />
      {zones}
    </TileFrame>
  );
  if (statusPosition === 'hover') {
    return (
      <>
        {framed}
        <HoverCaption monitor={m} caption={caption} />
      </>
    );
  }
  if (statusPosition !== 'outside') return framed;
  return (
    <div className="absolute inset-0 flex flex-col">
      <div className="relative flex-1 min-h-0">{framed}</div>
      <OutsideCaption monitor={m} runtime={runtime} caption={caption} />
    </div>
  );
}

/**
 * The picture of one tile with legacy's per-tile buttons over it: zoom in
 * and out, full screen, watch page, (with Monitors Edit) the editor and the
 * tile's Ratio. A component of its own because the zoom is per tile state.
 *
 * With a ratio the picture is the largest box of that shape the mosaic cell
 * holds, centred in it; the cell itself, and so the layout tree, is
 * unchanged.
 */
function TileFrame({
  monitorId, monitorName, aspectRatio, ratio, onRatioChange, children,
}: {
  monitorId: number;
  monitorName?: string;
  aspectRatio?: string;
  ratio?: string;
  onRatioChange?: (ratio: string) => void;
  children: ReactNode;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const zoom = useTileZoom();
  const box = fitBoxStyle(aspectRatio);
  const frame = (
    <div
      ref={frameRef}
      data-testid={`montage-tile-${monitorId}`}
      className={clsx('group overflow-hidden', box ? 'relative shrink-0' : 'absolute inset-0')}
      style={box}
      {...zoom.gestures}
    >
      <div className="absolute inset-0" style={zoom.style}>{children}</div>
      <TileControls
        monitorId={monitorId}
        targetRef={frameRef}
        zoom={zoom}
        ratio={ratio}
        onRatioChange={onRatioChange}
        monitorName={monitorName}
      />
    </div>
  );
  if (!box) return frame;
  return (
    <div className="absolute inset-0 flex items-center justify-center" style={{ containerType: 'size' }}>
      {frame}
    </div>
  );
}

/**
 * Legacy `showOnHover`: the inside-bottom caption, shown only while the
 * pointer is over the tile (MosaicView's cell carries `group/cell`).
 */
function HoverCaption({ monitor, caption }: { monitor: Monitor; caption: string | undefined }) {
  return (
    <div
      data-testid={`hover-caption-${monitor.id}`}
      className="absolute inset-x-0 bottom-0 z-10 flex items-center gap-2 px-2 py-1 bg-black/60 text-white opacity-0 group-hover/cell:opacity-100 transition-opacity pointer-events-none"
    >
      <span className="text-xs truncate">{monitor.name}</span>
      {caption && <span className="ms-auto text-xs font-mono tabular-nums whitespace-nowrap">{caption}</span>}
    </div>
  );
}

/** Legacy "outside bottom" caption bar under a cell: name, state, fps. */
function OutsideCaption({
  monitor,
  runtime,
  caption,
}: {
  monitor: Monitor;
  runtime: MonitorRuntime | undefined;
  caption: string | undefined;
}) {
  const tone = runtimeTone(runtime?.status);
  return (
    <div className="shrink-0 flex items-center gap-2 px-2 py-1 bg-surface border-t border-border-subtle min-w-0">
      <span aria-hidden className={clsx('w-1.5 h-1.5 rounded-full shrink-0', TONE_DOT[tone])} />
      <span className="text-xs text-fg truncate">{monitor.name}</span>
      {caption && (
        <span className={clsx('ms-auto text-xs font-mono tabular-nums whitespace-nowrap', TONE_TEXT[tone])}>
          {caption}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  Monitor picker modal                                                    */
/* ------------------------------------------------------------------------ */

function MonitorPicker({
  monitors,
  onPick,
  onCancel,
}: {
  monitors: Monitor[];
  onPick: (id: number) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Choose a monitor')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div className="w-80 max-w-full rounded border border-border bg-surface shadow-[var(--elevation-2)] p-4 space-y-2">
        <h2 className="text-sm font-medium text-fg mb-2">{t('Choose monitor')}</h2>
        {monitors.length === 0 ? (
          <p className="text-xs text-fg-dim py-4 text-center">
            {t('No capturing monitors available.')}
          </p>
        ) : (
          <ul className="space-y-0.5 max-h-80 overflow-y-auto">
            {monitors.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => onPick(m.id)}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-start text-sm text-fg hover:bg-surface-2 transition-colors"
                >
                  <span className="flex-1 truncate">{m.name}</span>
                  <span className="text-xs font-mono tabular-nums text-fg-faint">#{m.id}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex justify-end pt-2 border-t border-border-subtle">
          <button
            type="button"
            onClick={onCancel}
            className="px-2 py-1 rounded text-xs text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors"
          >
            {t('Cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}
