import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from 'react';
import { clsx } from 'clsx';
import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, AlertTriangle, RefreshCw, PauseCircle } from 'lucide-react';
import { useWebRtcStream } from '@/hooks/useWebRtcStream';
import { useHlsStream } from '@/hooks/useHlsStream';
import { useInViewport } from '@/hooks/useInViewport';
import { useDocumentVisible } from '@/hooks/useDocumentVisible';
import { useViewingFps } from '@/features/monitors/useViewingFps';
import { liveTileBudget } from '@/streaming/liveTileBudget';
import { useUiStore } from '@/stores/ui';
import type { StreamProtocol } from '@/types';
import { getOrientationStyle, isOrientationRotated } from '@/types';
import type { StreamHookResult } from '@/hooks/useWebRtcStream';

/**
 * Style for a rotated live stream. Live feeds come from the camera in their
 * raw orientation (landscape), so a ROTATE_90 monitor needs the displayed
 * element rotated 90° to fill its post-rotation (portrait) container.
 *
 * The math: parent container has aspectRatio matching the post-rotation
 * shape (e.g. 9:16 for ROTATE_90 of a 16:9 sensor). To fill that portrait
 * box with a rotated landscape video, the underlying <video> element needs
 * to be sized to a *landscape* shape whose dimensions, when rotated 90°,
 * exactly fit the container:
 *
 *   element width  = container_height  (in percentage of container_width)
 *   element height = container_width   (in percentage of container_height)
 *
 * Container's aspect is W:H where (W < H) for portrait. So:
 *   width-pct  = (H / W) * 100   → > 100%, element wider than container
 *   height-pct = (W / H) * 100   → < 100%, element shorter than container
 *
 * After translate(-50%, -50%) rotate(90°) the element's footprint becomes
 * W × H — exactly the container shape, no letterboxing.
 */
function rotatedStreamStyle(rotationDeg: 90 | 270): CSSProperties {
  // Without runtime measurement we assume the parent's aspect is the
  // post-rotation shape (it is, in every call site we have today).
  // The element gets the SWAPPED aspect inline via percentages, scaled
  // relative to the container, then rotated to land back on the container.
  return {
    position: 'absolute',
    top: '50%',
    left: '50%',
    // For an unknown container aspect we can't compute exact percentages,
    // so fall back to a 16:9 element rotated to fill a 9:16 container.
    // This matches every camera in this codebase (all 16:9 sensors).
    width: '177.7778%',
    height: '56.25%',
    maxWidth: 'none',
    maxHeight: 'none',
    transform: `translate(-50%, -50%) rotate(${rotationDeg}deg)`,
    transformOrigin: 'center',
  };
}

/** What a running tile can say about its own stream. */
export interface StreamStats {
  /** The player in use, after any fallback. */
  protocol: StreamProtocol;
  /** Frames painted per second; null until measured. */
  viewingFps: number | null;
}

interface StreamCellProps {
  protocol: StreamProtocol;
  monitorId: number;
  monitorName?: string;
  /** Runtime caption shown beside the name, e.g. `Connected · 10.9 fps`. */
  statusText?: string;
  /** Force the name overlay on/off; defaults to on for non-compact cells. */
  showName?: boolean;
  orientation?: string | null;
  autoStart?: boolean;
  /**
   * Wall mode: the tile only runs while it is in (or near) the viewport, the
   * tab is in the foreground and the live-tile budget (`useUiStore.
   * maxLiveTiles`) has a slot for it. Off for a single stage (Watch, Cycle).
   */
  gated?: boolean;
  /**
   * Wall tiles that should let go of the stream at once, as legacy montage
   * stops a monitor that scrolls out of view: when the gate closes or the
   * tile unmounts, a stream this tile started is torn down instead of
   * lingering through the WebRTC grace period. Off by default; only use it
   * where each monitor has one tile.
   */
  releaseNow?: boolean;
  /** Drop to HLS when WebRTC gives up (no TURN story yet). Default on. */
  hlsFallback?: boolean;
  compact?: boolean;
  showControls?: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
  /**
   * Rotation strategy for rotated cameras:
   *  - 'auto' (default): measure the container's actual aspect at
   *    runtime via ResizeObserver and pick 'fill' when the container
   *    is portrait-shaped (matches the camera's post-rotation aspect),
   *    'fit' when it isn't. Lets operators drag dividers to coax a
   *    portrait camera into filling its cell without cropping.
   *  - 'fill': always swap-dimensions + rotate, assuming the parent's
   *    aspect matches the post-rotation shape. Use when you know the
   *    container is purpose-built around the camera.
   *  - 'fit': always rotate + scale(9/16), letterboxed inside a
   *    landscape container. Use when the container is constrained to
   *    a different aspect than the camera.
   */
  rotationFit?: 'auto' | 'fill' | 'fit';
  /** Reports the player and its frame rate, for a caption drawn by the caller. */
  onStats?: (stats: StreamStats) => void;
}

export function StreamCell({
  protocol,
  monitorId,
  monitorName,
  statusText,
  showName,
  orientation,
  autoStart = false,
  gated = false,
  releaseNow = false,
  hlsFallback = true,
  compact = false,
  showControls = false,
  onClick,
  onDoubleClick,
  rotationFit = 'auto',
  onStats,
}: StreamCellProps) {
  // WebRTC that ends in `failed` (ICE never completed, retries exhausted)
  // falls back to HLS for this cell. A new `protocol` prop clears it.
  const [fallback, setFallback] = useState(false);
  const [seenProtocol, setSeenProtocol] = useState(protocol);
  if (seenProtocol !== protocol) {
    setSeenProtocol(protocol);
    setFallback(false);
  }
  const effective: StreamProtocol = fallback ? 'hls' : protocol;

  const inner: StreamInnerProps = {
    monitorId,
    monitorName,
    statusText,
    showName,
    orientation,
    autoStart,
    gated,
    releaseNow,
    compact,
    showControls,
    onClick,
    onDoubleClick,
    rotationFit,
    fallback,
    onStats,
  };

  // Conditionally render inner component based on protocol.
  // When protocol changes, React unmounts the old and mounts the new,
  // triggering hook cleanup (closing connections).
  if (effective === 'webrtc') {
    return (
      <WebRtcStreamInner
        {...inner}
        onFailed={hlsFallback ? () => setFallback(true) : undefined}
      />
    );
  }
  return <HlsStreamInner {...inner} />;
}

interface StreamInnerProps {
  monitorId: number;
  monitorName?: string;
  statusText?: string;
  showName?: boolean;
  orientation?: string | null;
  autoStart: boolean;
  gated: boolean;
  releaseNow: boolean;
  compact: boolean;
  showControls: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
  rotationFit: 'auto' | 'fill' | 'fit';
  /** This cell is on HLS because WebRTC failed. */
  fallback: boolean;
  onStats?: (stats: StreamStats) => void;
}

function WebRtcStreamInner({ onFailed, ...props }: StreamInnerProps & { onFailed?: () => void }) {
  const stream = useWebRtcStream(props.monitorId);
  const failed = stream.state === 'failed';
  const notifyFailed = useEffectEvent(() => onFailed?.());
  useEffect(() => {
    if (failed) notifyFailed();
  }, [failed]);
  return <StreamVideo stream={stream} protocol="webrtc" {...props} />;
}

function HlsStreamInner(props: StreamInnerProps) {
  const stream = useHlsStream(props.monitorId);
  return <StreamVideo stream={stream} protocol="hls" {...props} />;
}

interface StreamVideoProps extends StreamInnerProps {
  stream: StreamHookResult;
  protocol: StreamProtocol;
}

const NO_GATE = { inView: true, tabVisible: true } as const;

function StreamVideo({
  stream,
  protocol,
  monitorId,
  monitorName,
  statusText,
  showName,
  orientation,
  autoStart,
  gated,
  releaseNow,
  compact,
  showControls,
  onClick,
  onDoubleClick,
  rotationFit,
  fallback,
  onStats,
}: StreamVideoProps) {
  const { t } = useTranslation();
  // Pull the ref out of the hook result up front. Reading `stream.videoRef`
  // inline taints the whole `stream` object as a ref for the React Compiler,
  // which then rejects every later `stream.state` / `stream.error` read.
  const { videoRef, state, error, start, stop, pause } = stream;
  const isConnecting = state === 'connecting' || state === 'signaling';
  const isConnected = state === 'connected';
  const isFailed = state === 'failed';
  const isIdle = state === 'idle';

  const viewingFps = useViewingFps(videoRef, isConnected && onStats != null);
  const reportStats = useEffectEvent((stats: StreamStats) => onStats?.(stats));
  useEffect(() => reportStats({ protocol, viewingFps }), [protocol, viewingFps]);

  const containerRef = useRef<HTMLDivElement>(null);

  /* ----- Wall gating: viewport × tab visibility × live-tile budget ----- */
  const inViewRaw = useInViewport(containerRef, '200px');
  const tabVisibleRaw = useDocumentVisible();
  const { inView, tabVisible } = gated ? { inView: inViewRaw, tabVisible: tabVisibleRaw } : NO_GATE;
  const instanceId = useId();
  const budgetKey = `${monitorId}:${instanceId}`;
  // Re-render on every budget change so a refused tile can ask again.
  const budgetVersion = useSyncExternalStore(liveTileBudget.subscribe, liveTileBudget.getVersion);
  const maxLiveTiles = useUiStore((s) => s.maxLiveTiles);
  useEffect(() => {
    liveTileBudget.setLiveTileLimit(maxLiveTiles);
  }, [maxLiveTiles]);

  const wantLive = autoStart && inView && tabVisible;
  useEffect(() => {
    if (!gated) return;
    if (wantLive) liveTileBudget.request(budgetKey);
    else liveTileBudget.release(budgetKey);
    // budgetVersion: a freed slot is the cue for a refused tile to retry.
  }, [gated, wantLive, budgetKey, budgetVersion]);
  useEffect(() => () => liveTileBudget.release(budgetKey), [budgetKey]);
  const hasSlot = !gated || liveTileBudget.hasSlot(budgetKey);
  const shouldRun = wantLive && hasSlot;
  const overBudget = gated && wantLive && !hasSlot;

  // Effect Events: the autostart timer must only re-arm when the gate
  // decision flips, never when `start`/`pause` change identity.
  // `started`: this tile asked for the stream, so `releaseNow` may tear it down.
  const started = useRef(false);
  const startStream = useEffectEvent(() => {
    started.current = true;
    start();
  });
  const pauseStream = useEffectEvent(() => {
    if (releaseNow && started.current) {
      started.current = false;
      stop();
    } else {
      pause();
    }
  });
  const stopOnUnmount = useEffectEvent(() => {
    if (releaseNow && started.current) {
      started.current = false;
      stop();
    }
  });
  useEffect(() => () => stopOnUnmount(), []);
  useEffect(() => {
    if (!autoStart) return;
    if (!shouldRun) {
      if (gated) pauseStream();
      return;
    }
    // Small delay to stagger many simultaneous connections (console/montage).
    // start() is reference-counted and idempotent per hook instance, so it is
    // safe to call even when the shared stream is already running.
    const timer = setTimeout(startStream, 100 + Math.random() * 500);
    return () => clearTimeout(timer);
  }, [autoStart, shouldRun, gated]);

  const handleRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    stop();
    setTimeout(() => start(), 200);
  };

  // Auto-resolve fit/fill from the container's actual aspect.
  // Cell aspect < 1 (portrait) → camera's post-rotation matches → fill.
  // Cell aspect >= 1 (landscape/square) → letterbox via 'fit'.
  const [containerIsPortrait, setContainerIsPortrait] = useState(false);
  useEffect(() => {
    if (rotationFit !== 'auto') return;
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setContainerIsPortrait(r.height > r.width);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rotationFit]);

  const effectiveFit: 'fill' | 'fit' =
    rotationFit === 'auto' ? (containerIsPortrait ? 'fill' : 'fit') : rotationFit;

  const nameVisible = !!monitorName && (showName ?? !compact);
  const protocolLabel = protocol === 'webrtc' ? 'WebRTC' : fallback ? t('HLS · fallback') : 'HLS';

  return (
    <div
      ref={containerRef}
      dir="ltr"
      className="relative w-full h-full bg-bg-sunken overflow-hidden"
      // A live tile: its video, state overlay and protocol label change as the
      // stream starts, retries or falls back, so visual baselines mask it.
      data-visual-mask
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      {/* Video element — always rendered so ref is available.
          Rotated cameras pick between two strategies via rotationFit:
            - 'fill' for parents whose aspect matches the post-rotation
              shape (Console / Monitors thumbnails). Uses swap-dimensions
              so the rotated content fills the container.
            - 'fit' for fixed landscape parents (Montage cells). Uses
              the simple rotate + scale(0.5625) so the rotated content
              shrinks to fit a 16:9 box with letterboxing on either side.
              Avoids the cropping we got from swap-dimensions in a
              non-matching container. */}
      <video
        ref={videoRef}
        className={clsx(
          isOrientationRotated(orientation) && effectiveFit === 'fill'
            ? 'object-contain bg-black'
            : 'w-full h-full object-contain bg-black',
          isIdle && 'hidden',
        )}
        style={
          isOrientationRotated(orientation) && effectiveFit === 'fill'
            ? rotatedStreamStyle(
                (orientation ?? '').replace(/[_\s]/g, '').toLowerCase() === 'rotate270'
                  ? 270
                  : 90,
              )
            : getOrientationStyle(orientation)
        }
        autoPlay
        muted
        playsInline
      />

      {/* Idle state */}
      {isIdle && !autoStart && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="text-fg-faint text-xs">{t('Offline')}</div>
        </div>
      )}

      {/* Over the live-tile budget: in view, wants to run, no slot. */}
      {overBudget && !isConnected && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-fg-faint"
          data-testid="stream-over-budget"
        >
          <PauseCircle size={compact ? 16 : 24} />
          {!compact && (
            <span className="text-xs">
              {t('Live tile limit ({{count}}) reached', { count: maxLiveTiles })}
            </span>
          )}
        </div>
      )}

      {/* Connecting overlay */}
      {isConnecting && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60">
          <div className="text-center">
            <Loader2
              size={compact ? 20 : 32}
              className="mx-auto text-fg-dim animate-spin"
            />
            {!compact && (
              <p className="text-xs text-white/80 mt-2">
                {state === 'signaling' ? t('Negotiating...') : t('Connecting...')}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Failed overlay */}
      {isFailed && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70">
          <div className="text-center">
            <AlertTriangle size={compact ? 16 : 24} className="mx-auto text-warn mb-1" aria-hidden />
            {!compact && (
              <p className="text-xs text-white/80 mb-2 max-w-[200px] mx-auto">
                {error || t('Stream failed')}
              </p>
            )}
            <button
              type="button"
              onClick={handleRetry}
              aria-label={t('Retry stream for {{name}}', { name: monitorName ?? String(monitorId) })}
              className={clsx(
                'flex items-center gap-1 mx-auto rounded',
                'text-xs font-medium text-white hover:text-white/80 transition-colors',
                compact ? 'px-2 py-1' : 'px-3 py-1.5 bg-white/10',
              )}
            >
              <RefreshCw size={12} />
              {t('Retry')}
            </button>
          </div>
        </div>
      )}

      {/* Live mark. On a wall where every tile is live, a pulsing badge on
          each one is sixteen animations competing with the video, so the
          compact form is a single dot with the label in its tooltip. */}
      {isConnected && (
        <div
          className={clsx(
            'absolute flex items-center gap-1 rounded',
            compact
              ? 'top-1 start-1'
              : 'top-1.5 start-1.5 px-1.5 py-0.5 bg-black/60',
          )}
          title={compact ? `${t('LIVE')} · ${protocolLabel}` : undefined}
        >
          <span
            className="inline-flex rounded-full h-1.5 w-1.5 bg-danger"
            aria-label={compact ? t('LIVE') : undefined}
          />
          {!compact && (
            <>
              <span className="text-xs font-mono text-white">{t('LIVE')}</span>
              <span className="text-xs font-mono text-white/70">
                &middot; {protocolLabel}
              </span>
            </>
          )}
        </div>
      )}

      {/* Monitor name + status overlay */}
      {nameVisible && (
        <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-black/55 flex items-baseline gap-2 min-w-0">
          <span className="text-xs text-white truncate">
            {monitorName}
          </span>
          {statusText && (
            <span className="ms-auto text-xs font-mono tabular-nums text-white/70 whitespace-nowrap" data-testid="stream-status">
              {statusText}
            </span>
          )}
        </div>
      )}

      {/* Controls overlay */}
      {showControls && isConnected && (
        <div className="absolute top-1.5 end-1.5 flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              stop();
            }}
            aria-label={t('Stop stream for {{name}}', { name: monitorName ?? String(monitorId) })}
            className="p-1 rounded bg-black/60 text-white/80 hover:text-danger transition-colors"
          >
            <span className="text-xs font-mono" aria-hidden>{t('Stop')}</span>
          </button>
        </div>
      )}

      {/* Non-fatal error toast */}
      {error && !isFailed && (
        <div className="absolute top-1.5 left-1/2 -translate-x-1/2">
          <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-warn text-accent-fg text-xs">
            <AlertTriangle size={10} aria-hidden />
            {error}
          </div>
        </div>
      )}

    </div>
  );
}
