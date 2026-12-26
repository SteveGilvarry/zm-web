import { useRef, useState, type CSSProperties } from 'react';
import { Link } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Play,
  Pause,
  Video,
  VideoOff,
  Settings,
  Maximize2,
  Volume2,
  VolumeX,
  RefreshCw,
  Activity,
  Info,
  AlertTriangle,
  ChevronRight,
  Loader2,
  Wifi,
  Radio,
  Joystick,
  Square,
  Pencil,
  Camera,
  Image as ImageIcon,
  ScanSearch, Search, ChevronLeft, Plus, Minus, Repeat, Layers, Filter, Download, ChevronDown,
} from 'lucide-react';
import { useWatchCycle, watchCycleMonitors, watchCyclePosition } from '@/features/cycle/useWatchCycle';
import { useMonitorFilter } from '@/features/monitors/useMonitorFilter';
import { MonitorFilterBar } from '@/features/monitors/MonitorFilterBar';
import { useMonitorEvents } from '@/features/monitors/useMonitorEvents';
import { ColumnChooser } from '@/features/events/ColumnChooser';
import { ExportMenu } from '@/components/common/ExportMenu';
import { useZmConfig } from '@/features/config/useZmConfig';
import { Row } from '../components/Row';
import { ToolbarDisclosure } from '../components/ToolbarDisclosure';
import { ZmNextPanel } from '../components/ZmNextPanel';
import { WatchEventsTable } from '../components/WatchEventsTable';
import { useWatchArrowKeys } from '@/features/monitors/useWatchArrowKeys';
import { ZonesOverlay } from '@/features/events/ZonesOverlay';
import { DetectionOverlay } from '@/features/zmnext/DetectionOverlay';
import { reportedFps, usesZmNext } from '@/features/zmnext/engine';
import { useIgnoredZoneSettings } from '@/features/zmnext/usePipeline';
import { usePerms } from '@/features/auth/usePerms';
import { useWatchPrefsStore } from '@/stores/watchPrefs';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { AppShell } from '@/skins/AppShell';
import { Panel } from '@/components/common/Panel';
import type { CapturingMode, AnalysingMode, RecordingMode } from '@/types';
import type { PagePropsMap } from '@/skins/types';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { MonitorPreview } from '@/components/monitors/MonitorPreview';
import { SCALE_VALUES } from '@/features/monitors/watchStage';
import { useMeasuredBox, stageFitStyle } from '@/features/monitors/useStageFit';
import { PtzControls } from '@/features/ptz/PtzControls';
import { MonitorActionButtons } from '@/features/ptz/MonitorActionButtons';
import type { AlarmState } from '@/features/alarms/alarmWatch';
import { usePinchZoom } from '@/features/events/usePinchZoom';
import { ZoneEditor } from '@/features/zones/ZoneEditor';
import { zoneViewDimensions } from '@/features/zones/useZonesPage';
import { MonitorEditor } from '@/features/monitors/editor/MonitorEditor';
import { useDateTimeFormat } from '@/features/config/useDateTimeFormat';
import { neighbourMonitorId, useWatchPage } from '@/features/monitors/useWatchPage';
import { formatFps } from '@/features/monitors/useMonitorStatuses';
import { displayDimensions, stageVideoClass, stageVideoStyle } from '@/features/monitors/orientation';
import { WatchLoading, WatchNotFound } from '../layouts/WatchStates';
import { useDocumentTitle } from '../layouts/useDocumentTitle';

const noop = () => {};
const toolBtn = 'p-1.5 rounded text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors disabled:opacity-50';
const segBtn = (active: boolean) =>
  clsx(
    'flex items-center justify-center gap-1 px-2 py-0.5 rounded text-xs transition-colors',
    active ? 'bg-accent/15 text-accent' : 'text-fg-dim hover:text-fg',
  );
const modeBtn = (active: boolean) =>
  clsx(
    'px-2 py-1 rounded border text-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
    active
      ? 'bg-accent/15 text-accent border-accent/40'
      : 'bg-surface text-fg-dim border-border-subtle hover:text-fg hover:border-border',
  );

/**
 * Watch — the modern skin.
 *
 * The camera gets the frame. One control line at the top carries the
 * breadcrumb and the verbs an operator reaches for while watching (view
 * mode, scale, snapshot, alarm, edit); everything descriptive lives in a
 * rail beside the picture that scrolls on its own, so the stage never ends
 * below the fold (docs/DESIGN.md).
 */
export default function MonitorWatchPage({ monitorId }: PagePropsMap['monitors.watch']) {
  const { t, i18n } = useTranslation();
  const page = useWatchPage(monitorId);
  const { formatDateTime } = useDateTimeFormat();
  // Digital zoom on the live picture; the camera is not moved.
  // Double-click fullscreens the picture, as legacy's does on the stream.
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const {
    ref: zoomRef, style: zoomStyle, zoomed, scale: zoomScale, reset: resetZoom, zoomIn, zoomOut,
  } = usePinchZoom<HTMLDivElement>(true, false, {
    onDoubleClick: () => page.toggleStageFullscreen(stageBoxRef.current),
  });
  const {
    monitor, monitorLoading, liveStats, runtime, protocol, activeStream,
    isStreaming, isConnecting, isActive, fellBackToHls, ptzState, alarm, liveAlarm, monitorActions,
    isMuted, volume, setVolume,
    isFullscreen, isWide,
    editorOpen, openEditor, closeEditor, editorTab, setEditorTab, updateModes, isUpdating,
    startStream, stopStream, pauseStream, isPaused, viewingFps, changeProtocol, toggleFullscreen,
    toggleMute, retry, viewMode, setViewMode, stage, downloadImage, isDownloading, contentRef, idle,
  } = page;
  const id = monitorId;
  const { can } = usePerms();
  const [stageRef, box] = useMeasuredBox<HTMLDivElement>();
  // Legacy's watch page filters the monitors it walks with the console's
  // filter bar (watch.php:257-272). Here the bar sits behind a disclosure
  // and the page applies the shared selections whether it is open or not,
  // so prev/next, the pick list, the cycle and the arrow keys all walk the
  // filtered list. Capturing monitors only, plus the one on screen.
  const monitorFilter = useMonitorFilter(page.siblings);
  const cycleMonitors = watchCycleMonitors(monitorFilter.filtered, page.siblings, monitorId);
  const cyclePosition = watchCyclePosition(monitorFilter.filtered, monitorId);
  const prevMonitorId = neighbourMonitorId(cycleMonitors, monitorId, -1);
  const nextMonitorId = neighbourMonitorId(cycleMonitors, monitorId, 1);
  // Legacy `#eventList`: the newest 20 events, only with `canView('Events')`
  // and never for a WebSite monitor, which records nothing.
  const showEvents = page.canViewEvents && !page.isWebSite;
  const events = useMonitorEvents(monitorId, page.isAuthenticated && !!monitor && showEvents);
  const animateThumbs = useZmConfig('ZM_WEB_ANIMATE_THUMBS', true);
  // Rotation through the capturing cameras — legacy's cycle sidebar, here a
  // cluster in the control line. Opens running only with `?cycle=true`.
  const [cycleOn, setCycleOn] = useState(page.cycleRequested);
  const cycle = useWatchCycle(
    monitorId,
    cycleMonitors,
    cycleOn,
    {
      autoStart: page.cycleRequested,
      playing: isStreaming && !isPaused,
      failed: activeStream.state === 'failed',
    },
  );
  const ptzShow = useWatchPrefsStore((s) => s.ptzShow);
  const togglePtzShow = useWatchPrefsStore((s) => s.togglePtzShow);
  // `zmWatchShowZones`: zones over the picture, for System viewers.
  const showZones = useWatchPrefsStore((s) => s.showZones);
  const toggleShowZones = useWatchPrefsStore((s) => s.toggleShowZones);
  const showDetections = useWatchPrefsStore((s) => s.showDetections);
  const toggleShowDetections = useWatchPrefsStore((s) => s.toggleShowDetections);
  const canViewSystem = can('system', 'View');
  const ignoredZoneSettings = useIgnoredZoneSettings(monitor);
  // Left and Right step through the same list as the prev/next links.
  useWatchArrowKeys(monitorId, cycleMonitors, !editorOpen);
  // Display labels for the capture/analysis/recording wire values. The
  // values themselves are sent to the API untranslated.
  const modeLabel = (mode: string): string => {
    switch (mode) {
      case 'None': return t('None');
      case 'Ondemand': return t('On Demand');
      case 'Always': return t('Always');
      case 'OnMotion': return t('On Motion');
      default: return mode;
    }
  };
  // Read the stream fields once; the hook result carries the video ref, and
  // reading through it inside JSX trips the refs-during-render lint.
  const { videoRef, state: streamState, error: streamError, hasAudio } = activeStream;
  useDocumentTitle(monitor?.name ?? t('Watch'));

  if (!page.isAuthenticated) return null;

  if (monitorLoading) return <WatchLoading />;

  if (!monitor) return <WatchNotFound />;

  const isEnabled = monitor.capturing !== 'None';
  const stills = viewMode === 'stills';
  // Only constrain the stage when a legacy Scale was picked; otherwise the
  // measured fit sizes it to the frame.
  const stageSized = stage.size.scale !== '0';
  const scaleLabel = (v: string): string => {
    switch (v) {
      case '0': return t('Auto');
      case '100': return t('Actual');
      case 'fit_to_width': return t('Fit to width');
      default: return t('Max {{size}}', { size: v });
    }
  };

  // Effective dimensions after orientation, used to drive the layout.
  const { width: effW, height: effH } = displayDimensions(monitor);
  const aspect = effW > 0 && effH > 0 ? effW / effH : 16 / 9;
  // A portrait camera on a wide screen leaves the stage narrow, so its
  // overlay drops the Capture/Analysis pair for the fps alone.
  const narrowStage = aspect <= 0.9 && isWide;

  // Rotated cameras: swapped-dimension rotation inline (the container has
  // the camera's displayed aspect), plain rotate + scale in fullscreen where
  // the container is screen-shaped. See features/monitors/orientation.ts.
  const videoClassName = clsx(
    stageVideoClass(monitor, isFullscreen),
    (stills || !(isActive || isStreaming)) && 'hidden',
  );
  const videoElementStyle = stageVideoStyle(monitor, isFullscreen);
  const protocolLabel = protocol === 'webrtc' ? 'WebRTC' : fellBackToHls ? t('HLS · fallback') : 'HLS';

  // HLS plays seconds behind the detector, so a box would mark where someone
  // is by then and not where the picture has them.
  const boxesPossible = usesZmNext(monitor) && protocol === 'webrtc';

  const stageStyle: CSSProperties = stageSized
    ? { ...stage.style, maxHeight: '100%' }
    : stageFitStyle(box, effW, effH);

  // The live alarm state, when zmc reports it: the word, and its tone.
  const alarmLabel = (s: AlarmState): string => {
    switch (s) {
      case 'idle': return t('Idle');
      case 'prealarm': return t('Prealarm');
      case 'alarm': return t('Alarm');
      case 'alert': return t('Alert');
    }
  };
  const captureFps = runtime ? reportedFps(monitor, runtime.captureFps) : null;
  const analysisFps = runtime ? reportedFps(monitor, runtime.analysisFps) : null;
  const alarmTone: 'danger' | 'warn' | undefined = liveAlarm.state === 'alarm'
    ? 'danger'
    : liveAlarm.state === 'alert' || liveAlarm.state === 'prealarm' ? 'warn' : undefined;

  // What the footer under the picture says about the stream. Colour is the
  // state: red dot for live (recording colour, as the console's tiles), the
  // danger colour once the start has failed for good.
  const streamStateMark: { label: string; dot: string; text: string } = streamState === 'failed'
    ? { label: t('Failed'), dot: 'bg-danger', text: 'text-danger' }
    : isConnecting
      ? { label: t('Connecting'), dot: 'bg-warn', text: 'text-white' }
      : isPaused
        ? { label: t('Paused'), dot: 'bg-fg-dim', text: 'text-white' }
        : { label: t('LIVE'), dot: 'bg-recording', text: 'text-white' };

  const videoPanel = (
    <div
      data-alarm-state={liveAlarm.state ?? undefined}
      className={clsx(
        'relative h-full w-full bg-bg-sunken rounded border overflow-hidden',
        // The frame is the one place the picture says it is in alarm.
        liveAlarm.state === 'alarm' ? 'border-alarm ring-1 ring-alarm'
          : liveAlarm.state === 'alert' ? 'border-warn ring-1 ring-warn'
            : 'border-border-subtle',
      )}
    >
      {/* Pinch, trackpad-pinch or drag to inspect a corner of the frame
          without touching the camera. This is digital zoom on the received
          picture — PTZ moves the camera itself and lives in the rail. */}
      <div ref={zoomRef} style={zoomStyle} className="absolute inset-0">
        {/* Video element — always rendered so ref is available for HLS attachment */}
        <video
          ref={videoRef}
          className={videoClassName}
          style={videoElementStyle}
          autoPlay
          muted={isMuted}
          playsInline
        />
        {/* Inside the zoom box, so the zones follow the picture. */}
        {canViewSystem && showZones && !page.isWebSite && (
          <ZonesOverlay
            monitorId={monitor.id}
            monitorWidth={zoneViewDimensions(monitor).width}
            monitorHeight={zoneViewDimensions(monitor).height}
          />
        )}
        {boxesPossible && showDetections && isStreaming && !isPaused && !stills && (
          <DetectionOverlay monitor={monitor} videoRef={videoRef} fullscreen={isFullscreen} />
        )}
      </div>

      {page.isWebSite && (
        <iframe
          key={page.webSiteReloadKey}
          src={monitor.path ?? undefined}
          title={monitor.name}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          referrerPolicy="no-referrer"
          className="absolute inset-0 z-30 w-full h-full bg-surface border-0"
        />
      )}

      {stills && isEnabled && (
        <MonitorPreview
          monitorId={monitor.id}
          monitorName={monitor.name}
          orientation={monitor.orientation}
          isActive
          rotationFit="fit"
        />
      )}

      {/* Digital zoom steps: legacy's Zoom IN / Zoom OUT over the picture.
          Out of the way until the pointer is over the stage. */}
      {!stills && (
        <div
          data-testid="watch-zoom-buttons"
          className="absolute top-2 start-2 z-20 flex items-center gap-0.5 rounded bg-black/60 p-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
        >
          <button
            type="button"
            onClick={zoomOut}
            disabled={!zoomed}
            aria-label={t('Zoom out')}
            title={t('Zoom out')}
            className="p-1 rounded text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-colors"
          >
            <Minus size={14} aria-hidden />
          </button>
          <button
            type="button"
            onClick={zoomIn}
            aria-label={t('Zoom in')}
            title={t('Zoom in')}
            className="p-1 rounded text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Plus size={14} aria-hidden />
          </button>
        </div>
      )}

      {zoomed && (
        <button
          type="button"
          onClick={resetZoom}
          aria-label={t('Reset zoom')}
          className="absolute top-2 end-2 z-20 flex items-center gap-1.5 px-2 py-1 rounded bg-black/60 text-xs text-white hover:bg-black/80 transition-colors"
        >
          <Search size={12} aria-hidden />
          <span className="font-mono tabular-nums">{zoomScale.toFixed(1)}×</span>
          {t('Reset')}
        </button>
      )}

      {/* Connecting overlay */}
      {!stills && isConnecting && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60">
          <div className="text-center">
            <Loader2 size={32} className="mx-auto mb-3 text-white animate-spin" aria-hidden />
            <p className="text-sm text-white">
              {streamState === 'signaling' ? t('Negotiating...') : t('Connecting...')}
            </p>
            <p className="text-xs text-white/70 mt-1">
              {t('{{protocol}} stream', { protocol: protocol === 'webrtc' ? 'WebRTC' : 'HLS' })}
            </p>
          </div>
        </div>
      )}

      {/* Stream controls overlay */}
      {!stills && (isActive || isStreaming) && (
        <div className="absolute inset-x-0 bottom-0 px-2 py-1.5 bg-black/55 z-10">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 shrink-0" data-testid="watch-stream-state">
              <span aria-hidden className={clsx('w-1.5 h-1.5 rounded-full', streamStateMark.dot)} />
              <span className={clsx('text-xs font-medium', streamStateMark.text)}>
                {streamStateMark.label} {isStreaming && <>&middot; {protocolLabel}</>}
              </span>
            </span>

            {/* Runtime: capture-process state + fps (legacy State / Capturing FPS readout) */}
            {runtime && (
              <span className="text-xs font-mono tabular-nums text-white/70 whitespace-nowrap" data-testid="watch-runtime">
                {liveAlarm.state ? (
                  <span
                    data-testid="watch-state"
                    className={alarmTone === 'danger' ? 'text-alarm font-medium' : alarmTone === 'warn' ? 'text-warn font-medium' : undefined}
                  >
                    {alarmLabel(liveAlarm.state)}
                  </span>
                ) : runtime.status}
                {viewingFps != null && (
                  <>
                    {' · '}
                    <span title={t('Viewing FPS')}>{t('View: {{fps}}', { fps: formatFps(viewingFps, i18n.language) })}</span>
                  </>
                )}
                {captureFps != null && (
                  <>
                    {' · '}
                    {narrowStage
                      ? formatFps(captureFps, i18n.language)
                      : t('Capture: {{fps}}', { fps: formatFps(captureFps, i18n.language) })}
                  </>
                )}
                {analysisFps != null && !narrowStage && (
                  <>
                    {' · '}
                    {t('Analysis: {{fps}}', { fps: formatFps(analysisFps, i18n.language) })}
                  </>
                )}
              </span>
            )}

            {liveStats && (
              <span className="text-xs font-mono tabular-nums text-white/70 whitespace-nowrap">
                {t('{{count}} packets', { count: liveStats.packets_processed })}
              </span>
            )}

            <div className="ms-auto flex items-center gap-1 shrink-0">
              {hasAudio && (
                <>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  aria-label={t('Volume')}
                  className="w-16 h-1 accent-white/80 cursor-pointer"
                />
                <button
                  onClick={toggleMute}
                  aria-label={isMuted ? t('Unmute') : t('Mute')}
                  className="p-1.5 rounded text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                >
                  {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
                </>
              )}
              <button
                onClick={toggleFullscreen}
                aria-label={t('Fullscreen')}
                className="p-1.5 rounded text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <Maximize2 size={14} />
              </button>
              {isPaused ? (
                <button
                  type="button"
                  onClick={startStream}
                  aria-label={t('Play')}
                  title={t('Play')}
                  className="p-1.5 rounded text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <Play size={14} aria-hidden />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={pauseStream}
                  disabled={!isStreaming}
                  aria-label={t('Pause')}
                  title={t('Pause')}
                  className="p-1.5 rounded text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-40 transition-colors"
                >
                  <Pause size={14} aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={stopStream}
                className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <Square size={12} aria-hidden />
                {t('Stop')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error overlay */}
      {!stills && streamError && streamState === 'failed' && (
        <div
          role="alert"
          data-testid="stream-error"
          className="absolute inset-0 flex items-center justify-center bg-black/60"
        >
          <div className="text-center">
            <AlertTriangle size={24} className="mx-auto mb-2 text-danger" aria-hidden />
            <p className="text-sm text-white mb-3">{streamError}</p>
            <button
              onClick={retry}
              className="flex items-center gap-2 px-3 py-1.5 mx-auto rounded bg-accent text-accent-fg text-sm hover:bg-accent-dim transition-colors"
            >
              <RefreshCw size={14} aria-hidden />
              {t('Retry')}
            </button>
          </div>
        </div>
      )}

      {/* Non-fatal error toast */}
      {!stills && streamError && streamState !== 'failed' && (
        <div className="absolute top-2 start-1/2 -translate-x-1/2 rtl:translate-x-1/2">
          <span className="flex items-center gap-2 px-2 py-1 rounded bg-warn text-warn-fg text-xs">
            <AlertTriangle size={12} aria-hidden />
            {streamError}
          </span>
        </div>
      )}

      {/* Not streaming placeholder */}
      {(stills ? !isEnabled : !(isActive || isStreaming)) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {isEnabled ? (
            <>
              <Video size={40} className="mb-3 text-fg-faint" aria-hidden />
              <p className="text-sm text-fg-dim mb-4">{t('Stream not active')}</p>
              <button
                onClick={startStream}
                className="flex items-center gap-2 px-3 py-1.5 rounded bg-accent text-accent-fg text-sm hover:bg-accent-dim transition-colors"
              >
                <Play size={14} aria-hidden />
                {t('Start Stream')}
              </button>
            </>
          ) : (
            <>
              <VideoOff size={40} className="mb-3 text-fg-faint" aria-hidden />
              <p className="text-sm text-fg-dim">{t('Monitor is disabled')}</p>
            </>
          )}
        </div>
      )}
    </div>
  );

  const detailsPanel = (
    <Panel title={t('Details')} icon={<Info size={16} />}>
      <dl className="space-y-1.5 text-sm">
        <Row label={t('Resolution')} value={`${monitor.width}x${monitor.height}`} mono />
        <Row label={t('Colour depth')} value={t('{{bits}} bit color', { bits: monitor.colours })} />
        <Row label={t('Type')} value={monitor.type || t('Unknown')} />
        <Row
          label={t('Source')}
          value={`${monitor.protocol || t('N/A')} / ${monitor.method || t('N/A')}`}
        />
        <Row label={t('Storage')} value={t('ID: {{id}}', { id: monitor.storage_id || t('Default') })} />
        <Row label={t('Server')} value={t('Server: {{server}}', { server: monitor.server_id || t('Local') })} />
      </dl>
    </Panel>
  );

  const controlsPanel = (
    <Panel title={t('Controls')} icon={<Settings size={16} />}>
      <div className="space-y-4">
        {/* Stream Protocol Toggle. A WebSite monitor is a page in a frame:
            there is no stream to pick a transport for. */}
        {!page.isWebSite && (
        <div>
          <label className="text-xs text-fg-dim mb-1.5 block">{t('Stream Protocol')}</label>
          {/* data-visual-mask: the player falls back from WebRTC to HLS on its own when a stream fails. */}
          <div className="grid grid-cols-2 gap-2" data-visual-mask>
            <button
              type="button"
              aria-pressed={protocol === 'webrtc'}
              onClick={() => changeProtocol('webrtc')}
              className={clsx(modeBtn(protocol === 'webrtc'), 'flex items-center justify-center gap-1.5')}
            >
              <Wifi size={12} aria-hidden />
              WebRTC
            </button>
            <button
              type="button"
              aria-pressed={protocol === 'hls'}
              onClick={() => changeProtocol('hls')}
              className={clsx(modeBtn(protocol === 'hls'), 'flex items-center justify-center gap-1.5')}
            >
              <Radio size={12} aria-hidden />
              HLS
            </button>
          </div>
          <p className="text-xs text-fg-dim mt-1.5" data-visual-mask>
            {protocol === 'webrtc'
              ? t('Low latency (~500ms)')
              : t('Universal compatibility (~3-6s delay)')}
          </p>
        </div>
        )}

        {/* Capturing */}
        <div>
          <label className="text-xs text-fg-dim mb-1.5 block">{t('Capturing')}</label>
          <div className="grid grid-cols-3 gap-2">
            {(['None', 'Ondemand', 'Always'] as CapturingMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={monitor.capturing === mode}
                onClick={() => updateModes({ capturing: mode })}
                disabled={isUpdating}
                className={modeBtn(monitor.capturing === mode)}
              >
                {modeLabel(mode)}
              </button>
            ))}
          </div>
        </div>

        {/* Analysing */}
        <div>
          <label className="text-xs text-fg-dim mb-1.5 block">{t('Analysing')}</label>
          <div className="grid grid-cols-2 gap-2">
            {(['None', 'Always'] as AnalysingMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={monitor.analysing === mode}
                onClick={() => updateModes({ analysing: mode })}
                disabled={isUpdating}
                className={modeBtn(monitor.analysing === mode)}
              >
                {modeLabel(mode)}
              </button>
            ))}
          </div>
        </div>

        {/* Recording */}
        <div>
          <label className="text-xs text-fg-dim mb-1.5 block">{t('Recording')}</label>
          <div className="grid grid-cols-3 gap-2">
            {(['None', 'OnMotion', 'Always'] as RecordingMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={monitor.recording === mode}
                onClick={() => updateModes({ recording: mode })}
                disabled={isUpdating}
                className={modeBtn(monitor.recording === mode)}
              >
                {modeLabel(mode)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Panel>
  );

  const statusPanel = (
    <Panel title={t('Status')} icon={<Activity size={16} />}>
      <dl className="space-y-1.5 text-sm">
        {/* Colour is state: a camera that is recording says so in red, a
            capture process that is up says so in green. Everything else is
            grey on purpose. */}
        <Row
          label={t('Capturing')}
          value={modeLabel(monitor.capturing || 'None')}
          tone={monitor.capturing === 'Always' ? 'ok' : undefined}
        />
        <Row label={t('Analysing')} value={modeLabel(monitor.analysing || 'None')} />
        {liveAlarm.state && (
          <Row label={t('State')} value={alarmLabel(liveAlarm.state)} tone={alarmTone} />
        )}
        {liveAlarm.alarmsDisabled != null && (
          <Row
            label={t('Alarms')}
            value={liveAlarm.alarmsDisabled ? t('Disabled') : t('Enabled')}
            tone={liveAlarm.alarmsDisabled ? 'warn' : undefined}
          />
        )}
        <Row
          label={t('Recording')}
          value={modeLabel(monitor.recording || 'None')}
          tone={monitor.recording === 'Always' ? 'danger' : undefined}
        />
        <Row
          label={t('Decoding')}
          value={monitor.decoding_enabled === 1 ? t('Enabled') : t('Disabled')}
        />
        {monitor.event_prefix && (
          <Row label={t('Event Prefix')} value={monitor.event_prefix} mono />
        )}
      </dl>
    </Panel>
  );

  const connectionPanel = (
    <Panel title={t('Connection')} icon={<Activity size={16} />}>
      <dl className="space-y-1.5 text-sm">
        {monitor.host && <Row label={t('Host')} value={monitor.host} mono truncate />}
        {monitor.port && <Row label={t('Port')} value={String(monitor.port)} mono />}
        {monitor.path && <Row label={t('Path')} value={monitor.path} mono truncate />}
        {monitor.user && <Row label={t('User')} value={monitor.user} mono />}
      </dl>
    </Panel>
  );

  // The events table under the stage (legacy `#eventList`).
  const canDeleteEvents = can('events', 'Edit');
  const eventsSection = !showEvents ? null : (
    <section aria-labelledby="watch-events-heading" className="border-t border-border-subtle bg-surface">
      <div className="flex items-center gap-2 px-3 h-11 border-b border-border-subtle">
        <h2 id="watch-events-heading" className="text-sm font-medium text-fg">{t('Events')}</h2>
        <span className="text-xs font-mono tabular-nums text-fg-faint">{events.events.length}</span>
        <Link
          to="/events"
          search={{ monitor_id: id }}
          className="text-xs text-accent hover:underline"
        >
          {t('All events')}
        </Link>
        <div className="ms-auto flex items-center gap-1">
          <ColumnChooser variant="modern" source={events.columnSource} />
          <ExportMenu
            label={t('Export data')}
            onExport={(format) => events.exportTable(format, monitor.name, { formatTime: formatDateTime })}
            disabled={events.events.length === 0}
            triggerClassName={clsx(toolBtn, 'inline-flex items-center gap-0.5')}
          >
            <Download size={16} aria-hidden />
            <ChevronDown size={12} aria-hidden />
          </ExportMenu>
          <button type="button" onClick={events.refetch} className={toolBtn} aria-label={t('Refresh events')} title={t('Refresh events')}>
            <RefreshCw size={16} aria-hidden />
          </button>
        </div>
      </div>
      {events.isError ? (
        <div role="alert" className="flex items-center gap-2 px-3 py-3 text-sm text-danger">
          <AlertTriangle size={14} aria-hidden />
          {t('Could not load the events.')}
          <Button size="sm" onClick={events.refetch}>{t('Retry')}</Button>
        </div>
      ) : events.isLoading ? (
        <p className="px-3 py-3 text-sm text-fg-dim">{t('Loading…')}</p>
      ) : events.events.length === 0 ? (
        <p className="px-3 py-3 text-sm text-fg-dim">{t('No events for this monitor')}</p>
      ) : (
        // Wide on a phone: the table scrolls sideways inside its own box.
        <div className="overflow-x-auto">
          <WatchEventsTable
            events={events.events}
            columns={events.columns}
            formatTime={formatDateTime}
            onDelete={canDeleteEvents ? events.deleteOne : undefined}
            showThumbs={events.showThumbs}
            thumbWidth={events.thumbWidth}
            animateThumbs={animateThumbs}
            token={events.accessToken}
            labelledBy="watch-events-heading"
          />
        </div>
      )}
    </section>
  );

  // Motion-detection polygons. Drawn in ZoneMinder's view space, so rotated
  // cameras get swapped dimensions.
  const zoneView = zoneViewDimensions(monitor);
  const zonesPanel = zoneView.width && zoneView.height ? (
    <Panel title={t('Motion zones')} icon={<Square size={16} />}>
      <RequirePerm feature="monitors" level="Edit" fallback="message">
        <div dir="ltr">
          <ZoneEditor
            monitorId={monitor.id}
            width={zoneView.width}
            height={zoneView.height}
            ignored={ignoredZoneSettings}
          />
        </div>
      </RequirePerm>
    </Panel>
  ) : null;

  // Only mount the PTZ panel when the backend reports real capabilities;
  // non-PTZ monitors get no empty panel at all. Viewing the panel needs
  // Control View, as legacy's `canView('Control')` does.
  // A monitor with manual actions gets the panel too: they drive other
  // devices, so it needs no control of its own (watch.php).
  const ptzReady = ptzState.status === 'ready';
  const hasActions = monitorActions.actions.length > 0;
  const ptzAvailable = (ptzReady || hasActions) && !page.isWebSite && can('control', 'View');
  const ptzPanel = (ptzReady || hasActions) && !page.isWebSite && ptzShow ? (
    <RequirePerm feature="control" level="View">
      <Panel
        title={t('Camera control')}
        icon={<Joystick size={16} />}
        action={
          ptzReady && ptzState.capabilities.protocol ? (
            <span className="text-xs font-mono text-fg-dim">
              {ptzState.capabilities.protocol}
            </span>
          ) : undefined
        }
      >
        <div className="space-y-4">
          <MonitorActionButtons state={monitorActions} />
          {ptzReady && <PtzControls monitorId={id} capabilities={ptzState.capabilities} />}
        </div>
      </Panel>
    </RequirePerm>
  ) : null;

  return (
    <AppShell title={monitor.name}>
      <main className="flex-1 min-h-0 min-w-0 flex flex-col">
        {/* One control line: where you are, and what you do while watching. */}
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 min-h-11 shrink-0 border-b border-border-subtle bg-surface">
          <Link
            to="/monitors"
            className="flex items-center gap-1 shrink-0 text-sm text-fg-dim hover:text-fg transition-colors"
          >
            <ArrowLeft size={14} className="rtl:-scale-x-100" aria-hidden />
            {t('Monitors')}
          </Link>
          <ChevronRight size={12} className="shrink-0 text-fg-faint rtl:-scale-x-100" aria-hidden />
          <span className="text-sm text-fg truncate min-w-0">{monitor.name}</span>

          {/* Step between cameras without going back to the console. Real
              links, so middle-click and the keyboard behave; they wrap, and
              they are absent entirely when there is only one monitor. */}
          {prevMonitorId !== null && nextMonitorId !== null && (
            <div className="flex items-center gap-0.5 shrink-0">
              <Link
                to="/monitors/$monitorId"
                params={{ monitorId: String(prevMonitorId) }}
                aria-label={t('Previous monitor')}
                title={t('Previous monitor')}
                className="p-1 rounded text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors"
              >
                <ChevronLeft size={14} className="rtl:-scale-x-100" aria-hidden />
              </Link>
              <span className="text-xs font-mono tabular-nums text-fg-faint">
                {cyclePosition.index === null ? '–' : cyclePosition.index + 1}/{cyclePosition.count}
              </span>
              <Link
                to="/monitors/$monitorId"
                params={{ monitorId: String(nextMonitorId) }}
                aria-label={t('Next monitor')}
                title={t('Next monitor')}
                className="p-1 rounded text-fg-dim hover:text-fg hover:bg-surface-2 transition-colors"
              >
                <ChevronRight size={14} className="rtl:-scale-x-100" aria-hidden />
              </Link>
            </div>
          )}

          {/* The monitor filter and the list it leaves (legacy's filter bar
              and cycle sidebar), one click away. */}
          <ToolbarDisclosure label={t('Filters')} icon={Filter} count={monitorFilter.activeCount} className="shrink-0">
            <div className="space-y-3">
              <MonitorFilterBar monitors={page.siblings} onChange={noop} />
              <div>
                <h3 id="watch-monitor-list" className="text-xs text-fg-dim mb-1">{t('Monitors')}</h3>
                <ul aria-labelledby="watch-monitor-list" className="max-h-64 overflow-auto">
                  {cycleMonitors.map((m) => (
                    <li key={m.id}>
                      <Link
                        to="/monitors/$monitorId"
                        params={{ monitorId: String(m.id) }}
                        aria-current={m.id === monitorId ? 'page' : undefined}
                        // Picking a camera is the operator's choice: the rotation stops, as legacy's does.
                        onClick={cycle.pause}
                        className={clsx(
                          'block px-2 py-1 rounded text-sm transition-colors',
                          m.id === monitorId ? 'bg-accent/15 text-accent' : 'text-fg hover:bg-surface-2',
                        )}
                      >
                        {m.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </ToolbarDisclosure>

          {prevMonitorId !== null && (
            <div className="flex items-center gap-1 shrink-0" role="group" aria-label={t('Cycle')}>
              <button
                type="button"
                onClick={() => setCycleOn((v) => !v)}
                aria-pressed={cycleOn}
                aria-label={t('Cycle through monitors')}
                title={t('Cycle through monitors')}
                className={clsx(toolBtn, cycleOn && 'text-accent')}
              >
                <Repeat size={14} aria-hidden />
              </button>
              {cycleOn && (
                <>
                  <select
                    aria-label={t('Cycle period')}
                    value={String(cycle.intervalS)}
                    onChange={(e) => cycle.setInterval(Number(e.target.value))}
                    className="px-1.5 py-1 rounded border border-border-subtle bg-surface text-fg text-xs cursor-pointer focus:outline-none focus:border-accent"
                  >
                    {cycle.periods.map((secs) => (
                      <option key={secs} value={secs}>
                        {secs < 60 || secs % 60 !== 0
                          ? t('{{count}} s', { count: secs })
                          : t('{{count}} min', { count: secs / 60 })}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={cycle.togglePause}
                    aria-label={cycle.isPaused ? t('Play Cycle') : t('Pause Cycle')}
                    title={cycle.isPaused ? t('Play Cycle') : t('Pause Cycle')}
                    className={toolBtn}
                  >
                    {cycle.isPaused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
                  </button>
                  {!cycle.isPaused && (
                    <span className="w-6 text-xs font-mono tabular-nums text-fg-dim" data-testid="seconds-to-cycle">
                      {cycle.countdown}
                    </span>
                  )}
                </>
              )}
            </div>
          )}

          <div className="ms-auto flex items-center gap-2 shrink-0">
            {canViewSystem && !page.isWebSite && (
              <button
                type="button"
                onClick={toggleShowZones}
                aria-pressed={showZones}
                aria-label={showZones ? t('Hide Zones') : t('Show Zones')}
                title={showZones ? t('Hide Zones') : t('Show Zones')}
                className={clsx(toolBtn, showZones && 'text-accent')}
              >
                <Layers size={16} aria-hidden />
              </button>
            )}
            {usesZmNext(monitor) && (
              <button
                type="button"
                onClick={toggleShowDetections}
                disabled={!boxesPossible}
                aria-pressed={showDetections}
                aria-label={showDetections ? t('Hide Detection Boxes') : t('Show Detection Boxes')}
                title={!boxesPossible
                  ? t('Detection boxes need WebRTC. HLS plays a few seconds behind them.')
                  : showDetections ? t('Hide Detection Boxes') : t('Show Detection Boxes')}
                className={clsx(toolBtn, showDetections && boxesPossible && 'text-accent')}
              >
                <ScanSearch size={16} aria-hidden />
              </button>
            )}
            {ptzAvailable && (
              <button
                type="button"
                onClick={togglePtzShow}
                aria-pressed={ptzShow}
                aria-label={t('Toggle PTZ Controls')}
                title={t('Toggle PTZ Controls')}
                className={clsx(toolBtn, ptzShow && 'text-accent')}
              >
                <Joystick size={16} aria-hidden />
              </button>
            )}
            <div
              role="group"
              aria-label={t('View mode')}
              className="flex items-center gap-0.5 rounded border border-border-subtle p-0.5"
            >
              <button
                type="button"
                aria-pressed={!stills}
                onClick={() => setViewMode('stream')}
                className={segBtn(!stills)}
              >
                <Video size={12} aria-hidden />
                {t('Stream')}
              </button>
              <button
                type="button"
                aria-pressed={stills}
                onClick={() => setViewMode('stills')}
                className={segBtn(stills)}
              >
                <Camera size={12} aria-hidden />
                {t('Stills')}
              </button>
            </div>

            <select
              aria-label={t('Scale')}
              title={t('Scale')}
              value={stage.size.scale}
              onChange={(e) => stage.setScale(e.target.value)}
              className="px-1.5 py-1 rounded border border-border-subtle bg-surface text-fg text-xs cursor-pointer focus:outline-none focus:border-accent"
            >
              {SCALE_VALUES.map((v) => (
                <option key={v} value={v}>{scaleLabel(v)}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={page.refresh}
              aria-label={t('Refresh')}
              title={t('Refresh')}
              className={toolBtn}
            >
              <RefreshCw size={16} aria-hidden />
            </button>

            <button
              type="button"
              onClick={downloadImage}
              disabled={!isEnabled || isDownloading}
              aria-label={t('Download Image')}
              title={t('Download the current snapshot as a JPEG')}
              className={toolBtn}
            >
              {isDownloading
                ? <Loader2 size={16} className="animate-spin" aria-hidden />
                : <ImageIcon size={16} aria-hidden />}
            </button>

            <RequirePerm feature="monitors" level="Edit">
              <div className="flex items-center gap-2">
                {/* Enable / Disable Alarms (`zmu -c` / `-n`). Amber while
                    alarms are off, since that is a state worth noticing. */}
                {liveAlarm.ready && (
                  <button
                    type="button"
                    onClick={liveAlarm.toggle}
                    disabled={liveAlarm.isPending}
                    aria-pressed={liveAlarm.greyed}
                    data-testid="alarms-toggle"
                    className={clsx(
                      'flex items-center gap-1.5 px-2 py-1 rounded border text-xs transition-colors disabled:opacity-50',
                      liveAlarm.greyed
                        ? 'border-warn bg-warn/15 text-warn'
                        : 'border-border-subtle text-fg-dim hover:text-fg hover:border-border',
                    )}
                  >
                    {liveAlarm.greyed ? <BellOff size={12} aria-hidden /> : <Bell size={12} aria-hidden />}
                    {liveAlarm.greyed ? t('Enable Alarms') : t('Disable Alarms')}
                  </button>
                )}
                {/* Force Alarm / Cancel — legacy watch buttons. Shown once the
                    alarm endpoint has answered for this (capturing) monitor. */}
                {alarm.available && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(t('Force alarm on "{{name}}"? This creates an event right now.', { name: monitor.name }))) {
                          alarm.force();
                        }
                      }}
                      disabled={alarm.isPending}
                      className={clsx(
                        'flex items-center gap-1.5 px-2 py-1 rounded border text-xs transition-colors disabled:opacity-50',
                        alarm.forced
                          ? 'border-danger bg-danger/15 text-danger'
                          : 'border-border-subtle text-fg-dim hover:text-fg hover:border-border',
                      )}
                      title={t('Force alarm — creates an event immediately')}
                    >
                      <Bell size={12} aria-hidden />
                      {alarm.forced ? t('Alarm forced') : t('Force Alarm')}
                    </button>
                    <button
                      type="button"
                      onClick={alarm.cancel}
                      disabled={alarm.isPending}
                      className="flex items-center gap-1.5 px-2 py-1 rounded border border-border-subtle text-xs text-fg-dim hover:text-fg hover:border-border transition-colors disabled:opacity-50"
                      title={t('Cancel forced alarm')}
                    >
                      <BellOff size={12} aria-hidden />
                      {t('Cancel Alarm')}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={openEditor}
                  className="flex items-center gap-1.5 px-2 py-1 rounded bg-accent text-accent-fg text-xs hover:bg-accent-dim transition-colors"
                >
                  <Pencil size={12} aria-hidden />
                  {t('Edit configuration')}
                </button>
              </div>
            </RequirePerm>
          </div>
        </div>

        {alarm.error && (
          <div
            role="alert"
            className="flex items-center gap-2 px-3 py-1.5 shrink-0 border-b border-border-subtle bg-danger/10 text-danger text-xs"
          >
            <AlertTriangle size={12} aria-hidden />
            {alarm.error}
          </div>
        )}

        {/* The stage and rail fill the region exactly; the events table
            follows below them, so the picture never ends below the fold and
            the table is one scroll away, where legacy puts it. */}
        <div className="flex-1 min-h-0 overflow-y-auto" data-testid="watch-scroll">
        {/* Fullscreen takes this whole region, rail included, as legacy's
            Fullscreen takes `#content` with the PTZ panel. */}
        <div ref={contentRef} className="h-full flex bg-bg">
          {/* The picture takes the frame; the rail scrolls beside it. */}
          <section
            ref={stageRef}
            aria-label={t('Live view')}
            className="flex-1 min-w-0 min-h-0 p-2 flex items-center justify-center"
            dir="ltr"
          >
            <div ref={stageBoxRef} className="group relative max-w-full max-h-full" style={stageStyle} data-testid="watch-stage">
              {videoPanel}
            </div>
          </section>

          <aside
            aria-label={t('Monitor detail')}
            className="w-[22rem] xl:w-[26rem] shrink-0 min-h-0 overflow-auto border-s border-border-subtle p-3 space-y-3"
          >
            {ptzPanel}
            {detailsPanel}
            {controlsPanel}
            {statusPanel}
            <ZmNextPanel monitor={monitor} />
            {connectionPanel}
            {zonesPanel}
          </aside>
        </div>
        {eventsSection}
        </div>
      </main>

      {/* `ZM_WEB_VIEWING_TIMEOUT`: the stream stopped itself; offer it back. */}
      <Modal isOpen={idle.prompted} onClose={idle.resume} title={t('Are you still watching?')}>
        <p className="text-sm text-fg-muted mb-4">{t('Video paused. Continue watching?')}</p>
        <div className="flex justify-end">
          <Button variant="primary" onClick={idle.resume}>{t('Continue watching')}</Button>
        </div>
      </Modal>

      {/* Legacy `delconfirm`: the trash icon asks first; shift+click skips it. */}
      <Modal isOpen={events.pendingDeleteId != null} onClose={events.cancelDelete} title={t('Delete Confirmation')}>
        <p className="text-sm text-fg-muted mb-4">{t('Are you sure you wish to delete the selected events?')}</p>
        <div className="flex justify-end gap-2">
          <Button onClick={events.cancelDelete}>{t('Cancel')}</Button>
          <Button variant="danger" onClick={events.confirmDelete}>{t('Delete')}</Button>
        </div>
      </Modal>

      {editorOpen && (
        <MonitorEditor
          monitor={monitor}
          onClose={closeEditor}
          initialTab={editorTab}
          onTabChange={setEditorTab}
        />
      )}
    </AppShell>
  );
}
