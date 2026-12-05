import { liveWallMonitors } from '@/features/monitors/wallMonitors';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAllMonitors } from '@/api/monitors';
import { useAuthStore } from '@/stores/auth';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { useMontageStore, type MontageStatusPosition } from '@/stores/montage';
import { useUiStore } from '@/stores/ui';
import { useRouteSearch, searchInt } from '@/features/monitors/useRouteSearch';
import { listMontageLayouts, type MontageLayout } from '@/api/montageLayouts';
import { autoColumns } from './classicPresets';
import { parsePositions } from './layoutFormat';
import { presetColumnsFromName } from './useClassicMontage';
import { useMontageUrlParams } from './useMontageUrlParams';
import {
  bannerLayout,
  gridLayout,
  leaf,
  leafCount,
  leafMonitors,
  pipLayout,
  removeAt,
  setMonitorAt,
  splitAt,
  type LayoutNode,
  type Path,
} from './mosaic';
import type { Monitor, StreamProtocol } from '@/types';

/* ------------------------------------------------------------------------ */
/*  Preset layouts                                                          */
/* ------------------------------------------------------------------------ */

export interface MontagePreset {
  id: string;
  label: string;
  build: (monitorIds: number[]) => LayoutNode;
  /** Number of monitors a preset visually expects; layouts gracefully
   *  pad with null leaves when fewer are available. */
  size: number;
}

/** Layout presets with labels in the active language — use this to render. */
export function useMontagePresets(): MontagePreset[] {
  const { t } = useTranslation();
  return useMemo(() => [
    { id: '1x1',     label: t('1×1'),     size: 1, build: (m) => gridLayout(1, 1, m) },
    { id: '2x2',     label: t('2×2'),     size: 4, build: (m) => gridLayout(2, 2, m) },
    { id: '3x3',     label: t('3×3'),     size: 9, build: (m) => gridLayout(3, 3, m) },
    { id: '4x4',     label: t('4×4'),     size: 16, build: (m) => gridLayout(4, 4, m) },
    { id: 'banner',  label: t('Banner'),  size: 4, build: bannerLayout },
    { id: 'pip',     label: t('PIP'),     size: 4, build: pipLayout },
  ], [t]);
}

/**
 * English-only snapshot of the presets (ids + builders). Kept for callers
 * that only need the structure; anything rendering a label should call
 * `useMontagePresets()`.
 */
export const MONTAGE_PRESETS: MontagePreset[] = [
  { id: '1x1',     label: '1×1',     size: 1, build: (m) => gridLayout(1, 1, m) },
  { id: '2x2',     label: '2×2',     size: 4, build: (m) => gridLayout(2, 2, m) },
  { id: '3x3',     label: '3×3',     size: 9, build: (m) => gridLayout(3, 3, m) },
  { id: '4x4',     label: '4×4',     size: 16, build: (m) => gridLayout(4, 4, m) },
  { id: 'banner',  label: 'Banner',  size: 4, build: bannerLayout },
  { id: 'pip',     label: 'PIP',     size: 4, build: pipLayout },
];

/* ------------------------------------------------------------------------ */
/*  `?group=` (legacy `?view=montage&group=`)                                */
/* ------------------------------------------------------------------------ */

/**
 * Apply the URL's group once to the shared filter store. Applied once per
 * value so the operator can still change the chip afterwards.
 */
export function useMontageGroupParam(): void {
  const search = useRouteSearch();
  const group = searchInt(search, 'group');
  const setGroupIds = useMonitorFilterStore((s) => s.setGroupIds);
  const applied = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (group == null || applied.current === group) return;
    applied.current = group;
    setGroupIds([group]);
  }, [group, setGroupIds]);
}

/* ------------------------------------------------------------------------ */
/*  Mosaic editor (modern layout)                                           */
/* ------------------------------------------------------------------------ */

export interface MontagePageState {
  isAuthenticated: boolean;
  /** `?header=0` (legacy kiosk): leave the control line out. */
  headerHidden: boolean;
  tree: LayoutNode;
  setTree: (next: LayoutNode | ((prev: LayoutNode) => LayoutNode)) => void;
  protocol: StreamProtocol;
  /** Where each cell's name + runtime caption sits (persisted). */
  statusPosition: MontageStatusPosition;
  setStatusPosition: (position: MontageStatusPosition) => void;
  /** Legacy `zmMontageShowZones`: draw zone polygons over the live tiles. */
  showZones: boolean;
  setShowZones: (show: boolean) => void;
  /** Simultaneous live tiles allowed on this browser (persisted, `useUiStore`). */
  maxLiveTiles: number;
  setMaxLiveTiles: (n: number) => void;
  monitors: Monitor[];
  enabledMonitors: Monitor[];
  monitorById: Map<number, Monitor>;
  /** Ids that survive the shared MonitorFilterBar. */
  filteredIds: Set<number>;
  setFilteredMonitors: (monitors: Monitor[]) => void;
  /** Bumped to remount every StreamCell (Restart / protocol switch). */
  streamGeneration: number;
  cellsOnScreen: number;
  /** Attach to the mosaic viewport; fullscreen targets it. */
  gridRef: RefObject<HTMLDivElement | null>;
  /** Cell awaiting a monitor pick, or null. */
  picking: Path | null;
  split: (path: Path, direction: 'row' | 'column') => void;
  close: (path: Path) => void;
  applyPreset: (preset: MontagePreset) => void;
  restartAll: () => void;
  /** Legacy `#pauseAllBtn`: every stream on the wall is stopped. */
  paused: boolean;
  /** Pause All / Resume All. */
  togglePaused: () => void;
  changeProtocol: (next: 'webrtc' | 'hls') => void;
  toggleFullscreen: () => void;
  chooseMonitor: (path: Path) => void;
  pickMonitor: (monitorId: number) => void;
  cancelPick: () => void;
}

export function useMontagePage(): MontagePageState {
  const { isAuthenticated } = useAuthStore();
  const gridRef = useRef<HTMLDivElement>(null);
  useMontageGroupParam();

  const {
    tree, protocol, setTree, setProtocol, statusPosition, setStatusPosition, showZones, setShowZones,
  } = useMontageStore();
  const maxLiveTiles = useUiStore((s) => s.maxLiveTiles);
  const setMaxLiveTiles = useUiStore((s) => s.setMaxLiveTiles);

  // Generation counter — bumped to force every StreamCell to unmount and
  // remount, used by the Restart button and protocol switching to acquire
  // streams fresh.
  const [streamGeneration, setStreamGeneration] = useState(0);
  const [paused, setPaused] = useState(false);

  // Every monitor, paged (a box with more than 100 used to lose the rest).
  const { data: monitorsData } = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
    refetchInterval: 30_000,
  });
  // react-query keeps the array identity across unchanged refetches
  // (structural sharing), so memoising on it gives the hydration effect a
  // stable dep.
  const monitors: Monitor[] = useMemo(() => monitorsData ?? [], [monitorsData]);
  const enabledMonitors = useMemo(
    () => monitors.filter((m) => m.capturing !== 'None'),
    [monitors],
  );
  const monitorById = new Map(monitors.map((m) => [m.id, m]));

  // Filter chip result — the subset of monitors that survive the shared
  // MonitorFilterBar. Cells whose monitor falls outside this set render a
  // muted "filtered" placeholder so the mosaic layout itself is unchanged
  // (we don't want a chip selection to disrupt a saved arrangement).
  const [filteredMonitors, setFilteredMonitors] = useState<Monitor[]>(monitors);
  const filteredIds = useMemo(
    () => new Set(filteredMonitors.map((m) => m.id)),
    [filteredMonitors],
  );

  // First-time hydration: if the persisted tree has no monitors assigned,
  // seed it. A fresh install (the store's single vacant cell) gets the
  // legacy "Auto" layout — a grid sized to the fleet by montage.php's
  // heuristic — so the first visit shows every camera, not one. A tree the
  // operator has already shaped keeps its shape and just gets filled.
  useEffect(() => {
    const currentLeaves = leafMonitors(tree);
    const anyAssigned = currentLeaves.some((id) => id != null);
    if (anyAssigned) return;
    if (enabledMonitors.length === 0) return;

    const ids = enabledMonitors.map((m) => m.id);
    if (currentLeaves.length === 1) {
      setTree(autoLayout(ids));
      return;
    }

    // Replace each null leaf in order with the next available monitor.
    let idx = 0;
    const filled = mapLeaves(tree, () => {
      const next = ids[idx];
      idx += 1;
      return next != null ? leaf(next) : leaf(null);
    });
    setTree(filled);
  }, [enabledMonitors, tree, setTree]);

  // `?layout=` (legacy `zmMontageLayout`): load that row into the mosaic once
  // both it and the fleet are known. A legacy preset row (`4 Wide`, `Auto`,
  // old `Freeform`) carries no positions, so it becomes the same grid here.
  const { layoutId: urlLayoutId, headerHidden } = useMontageUrlParams();
  const urlLayoutsQ = useQuery({
    queryKey: ['montageLayouts'],
    queryFn: () => listMontageLayouts({ page: 1, page_size: 200 }),
    enabled: isAuthenticated && urlLayoutId != null,
  });
  const appliedUrlLayout = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (urlLayoutId == null || !urlLayoutsQ.isSuccess || appliedUrlLayout.current === urlLayoutId) return;
    if (enabledMonitors.length === 0) return;
    appliedUrlLayout.current = urlLayoutId;
    const next = treeForLayoutRow(urlLayoutsQ.data.items, urlLayoutId, enabledMonitors.map((m) => m.id));
    if (next) setTree(next);
  }, [urlLayoutId, urlLayoutsQ.isSuccess, urlLayoutsQ.data, enabledMonitors, setTree]);

  /* ----- Layout edit handlers ------------------------------------- */

  const split = useCallback(
    (path: Path, direction: 'row' | 'column') => {
      // Pick a monitor not already on screen, if any.
      const onScreen = new Set(leafMonitors(tree).filter((v): v is number => v != null));
      const next = enabledMonitors.find((m) => !onScreen.has(m.id));
      setTree((prev) => splitAt(prev, path, direction, next?.id ?? null));
    },
    [tree, enabledMonitors, setTree],
  );

  const close = useCallback(
    (path: Path) => setTree((prev) => removeAt(prev, path)),
    [setTree],
  );

  const applyPreset = (preset: MontagePreset) => {
    // Reuse currently-shown monitors first; pad with unused enabled
    // monitors; pad the rest with null.
    const onScreen = leafMonitors(tree).filter((v): v is number => v != null);
    const unused = enabledMonitors
      .map((m) => m.id)
      .filter((id) => !onScreen.includes(id));
    const seed = [...onScreen, ...unused].slice(0, preset.size);
    setTree(preset.build(seed));
  };

  const restartAll = () => setStreamGeneration((g) => g + 1);

  const changeProtocol = (next: 'webrtc' | 'hls') => {
    if (next === protocol) return;
    setProtocol(next);
    setStreamGeneration((g) => g + 1);
  };

  const toggleFullscreen = useCallback(() => {
    if (!gridRef.current) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else gridRef.current.requestFullscreen().catch(() => {});
  }, []);

  /* ----- Monitor picker for a vacant cell ------------------------- */
  const [picking, setPicking] = useState<Path | null>(null);
  const chooseMonitor = (path: Path) => setPicking(path);
  const pickMonitor = (mid: number) => {
    if (!picking) return;
    setTree((prev) => setMonitorAt(prev, picking, mid));
    setPicking(null);
  };

  return {
    isAuthenticated,
    headerHidden,
    tree,
    setTree,
    protocol,
    statusPosition,
    setStatusPosition,
    showZones,
    setShowZones,
    maxLiveTiles,
    setMaxLiveTiles,
    monitors,
    enabledMonitors,
    monitorById,
    filteredIds,
    setFilteredMonitors,
    streamGeneration,
    cellsOnScreen: leafCount(tree),
    gridRef,
    picking,
    split,
    close,
    applyPreset,
    restartAll,
    paused,
    togglePaused: () => setPaused((p) => !p),
    changeProtocol,
    toggleFullscreen,
    chooseMonitor,
    pickMonitor,
    cancelPick: () => setPicking(null),
  };
}

/* ------------------------------------------------------------------------ */
/*  Flat wall (classic layout) — capturing monitors only, no mosaic         */
/* ------------------------------------------------------------------------ */

export interface MontageWallPageState {
  isAuthenticated: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  /** Every monitor, for the filter bar. */
  monitors: Monitor[];
  /** Capturing monitors that also survive the filter bar. */
  visibleMonitors: Monitor[];
  setFilteredMonitors: (monitors: Monitor[]) => void;
  /** Capturing monitors — the wall before any filter. */
  capturingMonitors: Monitor[];
}

/**
 * Legacy ZM only shows capturing monitors on the wall; this intersects that
 * gate with the shared filter bar's selection.
 */
export function useMontageWallPage(): MontageWallPageState {
  const { isAuthenticated } = useAuthStore();
  useMontageGroupParam();
  const { data: monitorsData, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
    refetchInterval: 30_000,
  });
  // Stabilise the reference: react-query returns a new `items` array
  // identity on each render even when the rows are unchanged, so wrap in
  // useMemo keyed on the array reference to keep downstream memoisation
  // useful.
  const monitors: Monitor[] = useMemo(() => monitorsData ?? [], [monitorsData]);
  // Legacy ZM only shows capturing monitors on the wall.
  const capturingMonitors = useMemo(
    () => monitors.filter((m) => m.capturing !== 'None'),
    [monitors],
  );
  // null = the filter bar has not reported yet: show everything capturing.
  const [filteredMonitors, setFilteredMonitors] = useState<Monitor[] | null>(null);
  // Intersect "capturing" (legacy gate) with the filter-bar selection so the
  // grid never shows a disabled cam, but operator chip filters still apply.
  const visibleMonitors = useMemo(
    () => liveWallMonitors(monitors, filteredMonitors),
    [monitors, filteredMonitors],
  );

  return {
    isAuthenticated,
    isLoading,
    isError,
    error,
    refetch: () => { void refetch(); },
    monitors,
    visibleMonitors,
    setFilteredMonitors,
    capturingMonitors,
  };
}

/* ------------------------------------------------------------------------ */
/*  Tree helpers                                                            */
/* ------------------------------------------------------------------------ */

/** Legacy "Auto" preset: `autoColumns` wide, as many rows as the fleet needs. */
export function autoLayout(monitorIds: number[]): LayoutNode {
  if (monitorIds.length === 0) return leaf(null);
  const cols = autoColumns(monitorIds.length);
  const rows = Math.ceil(monitorIds.length / cols);
  return gridLayout(cols, rows, monitorIds);
}

/**
 * The mosaic for a MontageLayouts row: its own tree when its positions
 * parse, else the grid its preset name describes (`N Wide`, `Auto`, the old
 * `Freeform`). Null when the row is missing or neither applies.
 */
export function treeForLayoutRow(
  rows: Array<Pick<MontageLayout, 'id' | 'name' | 'positions'>>,
  id: number,
  monitorIds: number[],
): LayoutNode | null {
  const row = rows.find((r) => r.id === id);
  if (!row) return null;
  const parsed = parsePositions(row.positions);
  if (parsed) return parsed.tree;
  const name = row.name.trim().toLowerCase();
  if (name === 'auto' || name === 'freeform') return autoLayout(monitorIds);
  const cols = presetColumnsFromName(row.name);
  if (cols == null || monitorIds.length === 0) return null;
  return gridLayout(cols, Math.ceil(monitorIds.length / cols), monitorIds);
}

/** Walk the tree and replace each leaf with the result of `f`. */
function mapLeaves(node: LayoutNode, f: (l: LayoutNode & { type: 'leaf' }) => LayoutNode): LayoutNode {
  if (node.type === 'leaf') return f(node);
  return {
    ...node,
    children: node.children.map((c) => mapLeaves(c, f)),
  };
}
