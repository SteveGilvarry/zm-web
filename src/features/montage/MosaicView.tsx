import {
  useCallback,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { SplitSquareHorizontal, SplitSquareVertical, X, Camera, GripVertical } from 'lucide-react';
import {
  type LayoutNode,
  type Path,
  type DropZone,
  moveLeafTo,
  resizeAt,
} from './mosaic';

const DRAG_MIME = 'application/x-mosaic-path';

interface MosaicViewProps {
  tree: LayoutNode;
  onChange: (next: LayoutNode) => void;
  renderCell: (monitorId: number | null, path: Path) => ReactNode;
  /** Called when the operator clicks split / close on a cell. */
  onSplit: (path: Path, direction: 'row' | 'column') => void;
  onClose: (path: Path) => void;
  /** Called when the operator wants to assign a monitor to a vacant cell. */
  onChooseMonitor?: (path: Path) => void;
}

function makeMoveHandler(
  tree: LayoutNode,
  onChange: (next: LayoutNode) => void,
) {
  return (fromPath: Path, toPath: Path, zone: DropZone) => {
    onChange(moveLeafTo(tree, fromPath, toPath, zone));
  };
}

/**
 * Recursive renderer for the layout tree. Internal split nodes render
 * as flex containers; leaves render via the provided renderCell. Every
 * adjacent pair of children in a split is separated by a draggable
 * Divider that updates the split's sizes in real time.
 *
 * Edit controls (split horizontal / split vertical / close) appear on
 * cell hover so they don't clutter normal viewing.
 */
export function MosaicView({
  tree,
  onChange,
  renderCell,
  onSplit,
  onClose,
  onChooseMonitor,
}: MosaicViewProps) {
  const onMove = makeMoveHandler(tree, onChange);
  return (
    <div dir="ltr" className="flex flex-col w-full h-full flex-1 min-h-0">
      <MosaicNode
        tree={tree}
        node={tree}
        path={[]}
        onChange={onChange}
        renderCell={renderCell}
        onSplit={onSplit}
        onClose={onClose}
        onChooseMonitor={onChooseMonitor}
        onMove={onMove}
      />
    </div>
  );
}

interface MosaicNodeProps {
  tree: LayoutNode;
  node: LayoutNode;
  path: Path;
  onChange: (next: LayoutNode) => void;
  renderCell: (monitorId: number | null, path: Path) => ReactNode;
  onSplit: (path: Path, direction: 'row' | 'column') => void;
  onClose: (path: Path) => void;
  onChooseMonitor?: (path: Path) => void;
  onMove: (fromPath: Path, toPath: Path, zone: DropZone) => void;
}

function MosaicNode(props: MosaicNodeProps) {
  const { node, path, renderCell, onSplit, onClose, onChooseMonitor, onMove } = props;

  if (node.type === 'leaf') {
    return (
      <Cell
        monitorId={node.monitorId}
        path={path}
        renderCell={renderCell}
        onSplit={onSplit}
        onClose={onClose}
        onChooseMonitor={onChooseMonitor}
        onMove={onMove}
      />
    );
  }

  const isRow = node.direction === 'row';

  return (
    <div
      className={clsx(
        'flex flex-1 min-w-0 min-h-0',
        isRow ? 'flex-row' : 'flex-col',
      )}
    >
      {node.children.flatMap((child, i) => {
        const flex = node.sizes[i] ?? 1 / node.children.length;
        const slotKey = `slot-${i}`;
        const childEl = (
          <div
            key={slotKey}
            className="flex min-w-0 min-h-0"
            style={{ flex: `${flex} ${flex} 0` }}
          >
            <MosaicNode {...props} node={child} path={[...path, i]} />
          </div>
        );
        if (i === node.children.length - 1) return [childEl];
        return [
          childEl,
          <Divider
            key={`div-${i}`}
            splitPath={path}
            splitDirection={node.direction}
            boundaryIndex={i}
            currentSizes={node.sizes}
            tree={props.tree}
            onChange={props.onChange}
          />,
        ];
      })}
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  Divider                                                                 */
/* ------------------------------------------------------------------------ */

interface DividerProps {
  splitPath: Path;
  splitDirection: 'row' | 'column';
  boundaryIndex: number;
  currentSizes: number[];
  tree: LayoutNode;
  onChange: (next: LayoutNode) => void;
}

/**
 * Draggable bar between two siblings in a split. Updates the parent
 * split's sizes by transferring share from the left/top sibling to
 * the right/bottom sibling (or vice versa) based on the pointer's
 * movement, measured against the split's own bounding box so the
 * math is independent of viewport size.
 */
function Divider({
  splitPath,
  splitDirection,
  boundaryIndex,
  currentSizes,
  tree,
  onChange,
}: DividerProps) {
  const dragState = useRef<{
    parentRect: DOMRect;
    startSizes: number[];
  } | null>(null);

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const splitEl = e.currentTarget.parentElement;
      if (!splitEl) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      dragState.current = {
        parentRect: splitEl.getBoundingClientRect(),
        startSizes: currentSizes.slice(),
      };
    },
    [currentSizes],
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const st = dragState.current;
      if (!st) return;
      const isRow = splitDirection === 'row';
      const totalPx = isRow ? st.parentRect.width : st.parentRect.height;
      if (totalPx <= 0) return;
      // Cursor position within the split, normalised to 0..1.
      const cursorPx = isRow
        ? e.clientX - st.parentRect.left
        : e.clientY - st.parentRect.top;
      const cursorRatio = Math.max(0.05, Math.min(0.95, cursorPx / totalPx));

      // Boundary is between children[boundaryIndex] and children[boundaryIndex+1].
      // The cursor's normalised position becomes the cumulative size up to
      // and including children[boundaryIndex]. Distribute the diff between
      // the two affected siblings only (preserving every other sibling's
      // share).
      const cumBefore = st.startSizes
        .slice(0, boundaryIndex + 1)
        .reduce((s, v) => s + v, 0);
      const cumWithNext = cumBefore + st.startSizes[boundaryIndex + 1];
      // Clamp so neither sibling collapses past a 5% minimum.
      const minShare = 0.05;
      const minCum = cumBefore - st.startSizes[boundaryIndex] + minShare;
      const maxCum = cumWithNext - minShare;
      const clampedCursor = Math.max(minCum, Math.min(maxCum, cursorRatio));

      const next = st.startSizes.slice();
      const delta = clampedCursor - cumBefore;
      next[boundaryIndex] = st.startSizes[boundaryIndex] + delta;
      next[boundaryIndex + 1] = st.startSizes[boundaryIndex + 1] - delta;
      onChange(resizeAt(tree, splitPath, next));
    },
    [splitDirection, boundaryIndex, tree, onChange, splitPath],
  );

  const handlePointerUp = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.releasePointerCapture(e.pointerId);
    dragState.current = null;
  }, []);

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={clsx(
        'flex-shrink-0 relative group/divider',
        splitDirection === 'row'
          ? 'w-1 h-full cursor-col-resize'
          : 'h-1 w-full cursor-row-resize',
      )}
      style={{ touchAction: 'none' }}
    >
      {/* Visual: a thin accent-on-hover line; bigger hit area than the
          visible line so dragging is forgiving. */}
      <div
        className={clsx(
          'absolute inset-0 transition-colors',
          'bg-border-subtle/40 group-hover/divider:bg-accent/60',
        )}
      />
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/*  Cell                                                                    */
/* ------------------------------------------------------------------------ */

interface CellProps {
  monitorId: number | null;
  path: Path;
  renderCell: (monitorId: number | null, path: Path) => ReactNode;
  onSplit: (path: Path, direction: 'row' | 'column') => void;
  onClose: (path: Path) => void;
  onChooseMonitor?: (path: Path) => void;
  /** Drag-and-drop reorder. Provided by MosaicView so cells share state. */
  onMove: (fromPath: Path, toPath: Path, zone: DropZone) => void;
}

function Cell({
  monitorId,
  path,
  renderCell,
  onSplit,
  onClose,
  onChooseMonitor,
  onMove,
}: CellProps) {
  const { t } = useTranslation();
  // Hover-driven drop zone while another cell is being dragged onto us.
  const [dropZone, setDropZone] = useState<DropZone | null>(null);
  const cellRef = useRef<HTMLDivElement>(null);

  // Compute which of the 5 zones (top/right/bottom/left/center) the pointer
  // sits in, expressed as fractions of the cell's bounds.
  const zoneFor = (e: ReactDragEvent<HTMLDivElement>): DropZone => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    // Center square covers the middle 40% of each dimension.
    if (x > 0.3 && x < 0.7 && y > 0.3 && y < 0.7) return 'center';
    // Otherwise pick the edge nearest the pointer.
    const distLeft = x;
    const distRight = 1 - x;
    const distTop = y;
    const distBottom = 1 - y;
    const min = Math.min(distLeft, distRight, distTop, distBottom);
    if (min === distLeft) return 'left';
    if (min === distRight) return 'right';
    if (min === distTop) return 'top';
    return 'bottom';
  };

  const handleDragStart = (e: ReactDragEvent<HTMLDivElement>) => {
    if (monitorId == null) {
      // Don't drag a vacant cell.
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(path));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropZone(zoneFor(e));
  };

  const handleDragLeave = (e: ReactDragEvent<HTMLDivElement>) => {
    // Only clear if the pointer actually left the cell (not a child).
    if (cellRef.current && !cellRef.current.contains(e.relatedTarget as Node)) {
      setDropZone(null);
    }
  };

  const handleDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    const raw = e.dataTransfer.getData(DRAG_MIME);
    if (!raw) return;
    e.preventDefault();
    const fromPath = JSON.parse(raw) as Path;
    const zone = zoneFor(e);
    setDropZone(null);
    onMove(fromPath, path, zone);
  };

  return (
    <div
      ref={cellRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex-1 min-w-0 min-h-0 bg-bg-sunken border border-border-subtle rounded overflow-hidden group/cell"
    >
      {/* Content (live stream / vacant placeholder) */}
      <div className="absolute inset-0">{renderCell(monitorId, path)}</div>

      {/* Vacant slot: a centred 'Choose monitor' affordance */}
      {monitorId == null && onChooseMonitor && (
        <button
          onClick={() => onChooseMonitor(path)}
          className={clsx(
            'absolute inset-0 flex flex-col items-center justify-center gap-2',
            'text-fg-dim hover:text-fg hover:bg-surface transition-colors',
          )}
        >
          <Camera size={24} />
          <span className="text-xs font-medium">{t('Choose monitor')}</span>
        </button>
      )}

      {/* Drag handle — appears top-left on hover. Draggable=true on the
          handle keeps the rest of the cell clickable for normal use. */}
      {monitorId != null && (
        <div
          draggable
          onDragStart={handleDragStart}
          // `img`: a bare div may not carry an accessible name.
          role="img"
          aria-label={t('Drag tile')}
          title={t('Drag to reorder')}
          className={clsx(
            'absolute top-1 left-1 flex items-center justify-center',
            'w-5 h-5 rounded border border-white/20 bg-black/50',
            'text-white/70 hover:text-white cursor-grab active:cursor-grabbing',
            'opacity-0 group-hover/cell:opacity-100 transition-opacity z-10',
          )}
        >
          <GripVertical size={11} />
        </div>
      )}

      {/* Hover controls — split / close in the top-right of every cell. */}
      <div className="absolute top-1 end-1 flex items-center gap-1 opacity-0 group-hover/cell:opacity-100 transition-opacity z-10">
        <IconBtn
          aria-label={t('Split horizontally')}
          title={t('Split horizontally')}
          onClick={() => onSplit(path, 'row')}
        >
          <SplitSquareHorizontal size={12} />
        </IconBtn>
        <IconBtn
          aria-label={t('Split vertically')}
          title={t('Split vertically')}
          onClick={() => onSplit(path, 'column')}
        >
          <SplitSquareVertical size={12} />
        </IconBtn>
        <IconBtn
          aria-label={t('Remove tile')}
          title={t('Remove tile')}
          tone="danger"
          onClick={() => onClose(path)}
        >
          <X size={12} />
        </IconBtn>
      </div>

      {/* Drop-zone overlay shown while a tile is being dragged onto us */}
      {dropZone && <DropZoneOverlay zone={dropZone} />}
    </div>
  );
}

function DropZoneOverlay({ zone }: { zone: DropZone }) {
  // Render a translucent accent band on the side the operator's about to
  // drop into, or a centred square for swap.
  const bandClass = clsx(
    'absolute bg-accent/25 border-2 border-accent transition-all pointer-events-none',
    zone === 'left'   && 'top-0 start-0 bottom-0 w-1/2',
    zone === 'right'  && 'top-0 end-0 bottom-0 w-1/2',
    zone === 'top'    && 'top-0 start-0 end-0 h-1/2',
    zone === 'bottom' && 'bottom-0 start-0 end-0 h-1/2',
    zone === 'center' && 'inset-[15%] rounded',
  );
  return (
    <div className="absolute inset-0 pointer-events-none z-20">
      <div className={bandClass} />
    </div>
  );
}

function IconBtn({
  children,
  tone = 'accent',
  ...rest
}: {
  children: ReactNode;
  tone?: 'accent' | 'danger';
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      // These sit on top of live video, so the neutral tone is white-on-scrim
      // rather than a theme foreground; only the destructive one is coloured.
      className={clsx(
        'p-1 rounded border transition-colors',
        tone === 'danger'
          ? 'bg-black/50 border-danger/40 text-danger hover:bg-danger/20'
          : 'bg-black/50 border-white/20 text-white/70 hover:bg-black/70 hover:text-white',
      )}
    >
      {children}
    </button>
  );
}
