import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { getMonitor, getAllMonitors, updateMonitor, getLiveStats, controlMonitorAlarm, getMonitorSnapshotUrl } from '@/api/monitors';
import { getAuthToken } from '@/api/client';
import { discardBody } from '@/api/base';
import { useAuthStore } from '@/stores/auth';
import { usePerms } from '@/features/auth/usePerms';
import { useToast } from '@/components/common/toastStore';
import { useRouteSearch, searchFlag, searchString } from './useRouteSearch';
import { displayDimensions } from './orientation';
import { DEFAULT_STAGE_SIZE, stageStyle, type StageSize } from './watchStage';
import { useWebRtcStream, type StreamHookResult } from '@/hooks/useWebRtcStream';
import { useHlsStream } from '@/hooks/useHlsStream';
import { usePtzCapabilities, type PtzState } from '@/features/ptz/usePtz';
import { useMonitorStatus, type MonitorRuntime } from './useMonitorStatuses';
import { useViewingTimeout, type ViewingTimeoutState } from './useViewingTimeout';
import { useZmConfig } from '@/features/config/useZmConfig';
import { useBandwidthConfig } from '@/features/config/useBandwidthConfig';
import { useWebSiteReload } from './useWebSiteReload';
import { useDocumentVisible } from '@/hooks/useDocumentVisible';
import { useWatchPrefsStore } from '@/stores/watchPrefs';
import { useViewingFps } from './useViewingFps';
import { useMonitorAlarmState } from '@/features/alarms/useMonitorAlarmState';
import { useAlarmSound } from '@/features/alarms/useAlarmSound';
import type { AlarmState } from '@/features/alarms/alarmWatch';
import { useManualActions, type ManualActionsState } from '@/features/ptz/useManualActions';
import { watchCycleMonitors } from '@/features/cycle/useWatchCycle';
import type { LiveStats, Monitor, StreamProtocol } from '@/types';

export interface WatchModeUpdate {
  capturing?: string;
  analysing?: string;
  recording?: string;
}

/**
 * Force Alarm / Cancel — the legacy watch buttons, backed by
 * `PATCH /monitors/{id}/alarm`. On load the hook issues `action: 'status'`;
 * the backend answers with the monitor record (it logs the shared-memory
 * alarm state server-side but does not return it — backend ticket), so the
 * call tells us the endpoint works for this monitor, not whether an alarm
 * is currently forced. `forced` therefore tracks what this session did
 * until the live alarm state arrives (`/monitor-status/{id}`): legacy
 * flips the button to Cancel whenever the stream is in Alarm or Alert
 * (`MonitorStream.js:1474`), whoever raised it.
 */
export interface WatchAlarmState {
  /** The alarm endpoint answered for this monitor. */
  available: boolean;
  /** This session forced an alarm and has not cancelled it. */
  forced: boolean;
  isPending: boolean;
  error: string | null;
  force: () => void;
  cancel: () => void;
}

/**
 * The monitor's live alarm state and legacy's Enable/Disable Alarms bell
 * (watch.js `cmdAlarm`, MonitorStream.js:1458-1471), from
 * `GET /monitor-status/{id}` and `PATCH /monitors/{id}/alarm`
 * (`disable_alarms` / `enable_alarms`, zm-api#139).
 */
export interface WatchLiveAlarm {
  /** `idle | prealarm | alarm | alert`, or null when zmc does not report it. */
  state: AlarmState | null;
  /** Alarms switched off (`zmu -n`); null when unknown. */
  alarmsDisabled: boolean | null;
  /**
   * The bell is greyed (legacy class `disabled`): analysis is off or alarms
   * are switched off. A click on a greyed bell enables alarms; otherwise it
   * disables them.
   */
  greyed: boolean;
  /** The status has arrived; legacy keeps the bell disabled until it does. */
  ready: boolean;
  isPending: boolean;
  toggle: () => void;
}

/** Legacy `Stream | Stills` toggle: live video or a refreshing snapshot. */
export type WatchViewMode = 'stream' | 'stills';

/** The legacy Width / Height / Scale selects and the style they produce. */
export interface WatchStageState {
  size: StageSize;
  setWidth: (v: string) => void;
  setHeight: (v: string) => void;
  setScale: (v: string) => void;
  /** Report the height left below the stage, so Auto can fit it exactly. */
  setAvailableHeight: (px: number) => void;
  /** Inline style for the stage box (aspect ratio from the monitor). */
  style: CSSProperties;
}

export interface WatchPageState {
  monitorId: number;
  isAuthenticated: boolean;
  monitor: Monitor | undefined;
  monitorLoading: boolean;
  /**
   * The user may view events (legacy `canView('Events')`). Without it the
   * page asks for none and shows no events controls.
   */
  canViewEvents: boolean;
  /** HLS packet stats; only polled while an HLS stream is connected. */
  liveStats: LiveStats | undefined;
  /** Capture-process state + fps from the shared 5 s `/monitor-status` poll. */
  runtime: MonitorRuntime | undefined;
  protocol: StreamProtocol;
  /**
   * The player the operator picked by hand (`zmWatchPlayer`), or null for
   * Auto: WebRTC first, HLS if it fails.
   */
  playerPick: StreamProtocol | null;
  /** The stream hook for the selected protocol. Both are always mounted. */
  activeStream: StreamHookResult;
  isStreaming: boolean;
  isConnecting: boolean;
  /** Stream is anything other than idle. */
  isActive: boolean;
  /** WebRTC gave up and the page moved itself to HLS. */
  fellBackToHls: boolean;
  ptzState: PtzState;
  alarm: WatchAlarmState;
  liveAlarm: WatchLiveAlarm;
  /** Enabled `Manual` monitor actions for the control panel (zm-api#179). */
  monitorActions: ManualActionsState;
  isMuted: boolean;
  /** Output volume, 0–1. Independent of `isMuted`, as on any player. */
  volume: number;
  setVolume: (v: number) => void;
  isFullscreen: boolean;
  /**
   * Attach to the page's content area (legacy `#content`: stage, PTZ panel
   * and events table). `toggleFullscreen` fullscreens that element; with
   * nothing attached it falls back to the video's container.
   */
  contentRef: RefObject<HTMLDivElement | null>;
  /** Viewport is at least 1024px wide. */
  isWide: boolean;
  editorOpen: boolean;
  /**
   * The editor was opened from this page (not by a `?edit=true` load), so
   * its Back has the watch page to return to whatever the history holds.
   */
  editorOpenedHere: boolean;
  openEditor: () => void;
  closeEditor: () => void;
  /** Legacy `?tab=`: the editor tab in the URL, and a setter that keeps it there. */
  editorTab: string | undefined;
  setEditorTab: (tab: string) => void;
  updateModes: (data: WatchModeUpdate) => void;
  isUpdating: boolean;
  /** Play: starts a stopped stream, or resumes a paused one. */
  startStream: () => void;
  stopStream: () => void;
  /** Legacy Pause: freezes the picture without tearing the session down. */
  pauseStream: () => void;
  /** The `<video>` is paused (the session is still up). */
  isPaused: boolean;
  /**
   * Frames per second the browser is painting (legacy "Viewing FPS"), or
   * null when nothing is playing or the browser cannot count frames.
   */
  viewingFps: number | null;
  /**
   * The tab has been hidden for 15 s, so the stream was let go (legacy
   * `stopPage`). It comes back on its own when the tab returns.
   */
  tabHidden: boolean;
  /** A player picked by hand, or `auto` to drop the stored pick. */
  changeProtocol: (next: StreamProtocol | 'auto') => void;
  toggleFullscreen: () => void;
  /**
   * Fullscreen just the picture (legacy hover block's fullscreen and the
   * double-click on the stream), as opposed to the whole content area.
   */
  toggleStageFullscreen: (stage: HTMLElement | null) => void;
  toggleMute: () => void;
  retry: () => void;
  /** Refetch the monitor and its recent events. */
  refresh: () => void;
  viewMode: WatchViewMode;
  setViewMode: (mode: WatchViewMode) => void;
  stage: WatchStageState;
  /** Legacy "Download Image": save the current snapshot as a JPEG. */
  downloadImage: () => void;
  isDownloading: boolean;
  /**
   * Move between cameras without going back to the console — the legacy
   * Watch page's monitor nav. `siblings` is every monitor in list order.
   * `cycleMonitors` is what legacy's nav and cycle walk: the capturing,
   * undeleted ones, plus this monitor when it is not one of them.
   * `siblingIndex` is this monitor's place in `cycleMonitors`;
   * `prevMonitorId` / `nextMonitorId` step through it and wrap, and are null
   * while the list is loading or when this is the only monitor in it.
   */
  siblings: Monitor[];
  cycleMonitors: Monitor[];
  siblingIndex: number;
  prevMonitorId: number | null;
  nextMonitorId: number | null;
  /**
   * `ZM_WEB_VIEWING_TIMEOUT`: the stream stops itself after that long with no
   * input and `idle.prompted` asks "Are you still watching?".
   */
  idle: ViewingTimeoutState;
  /** Legacy `cycle=true`: open the cycle sidebar with the rotation running. */
  cycleRequested: boolean;
  /**
   * A `WebSite` monitor: no stream, the page frames `monitor.path` instead
   * and reloads it every `monitor.refresh` seconds (watch.js `reloadWebSite`).
   */
  isWebSite: boolean;
  /** Bumped on each reload tick; use it as the iframe's `key`. */
  webSiteReloadKey: number;
}

const EMPTY_MONITORS: Monitor[] = [];

/**
 * Volume and mute are DOM properties of the <video>, but the element itself
 * sits in a ref that `useHlsStream`/`useWebRtcStream` own and return. Setting
 * them through plain functions that take the element keeps the hook result
 * itself untouched — which is the truth of it: only the element changes.
 */
function applyVolume(video: HTMLVideoElement | null, volume: number) {
  if (video) video.volume = volume;
}

/** Flips the element's mute and reports the new value, or null if unmounted. */
function flipMuted(video: HTMLVideoElement | null): boolean | null {
  if (!video) return null;
  video.muted = !video.muted;
  return video.muted;
}

/**
 * The monitor `step` places from `currentId` in `list`, wrapping, so the
 * last camera's Next is the first: an operator stepping through a wall
 * should not hit a dead end at either end. Null when there is nowhere to go.
 */
export function neighbourMonitorId(list: Monitor[], currentId: number, step: number): number | null {
  const at = list.findIndex((m) => m.id === currentId);
  if (at < 0 || list.length < 2) return null;
  return list[(at + step + list.length) % list.length].id;
}

/**
 * Everything the Watch page needs for one monitor: the monitor record,
 * both stream hooks (only the selected protocol is started), PTZ
 * capabilities, runtime status, alarm control, recent events, mode
 * mutations, and the transport handlers. Both skins render from this.
 */
export function useWatchPage(monitorId: number): WatchPageState {
  const { t } = useTranslation();
  const { isAuthenticated } = useAuthStore();
  const queryClient = useQueryClient();
  const toast = useToast();
  const search = useRouteSearch();
  const navigate = useNavigate();
  const { can } = usePerms();
  const canViewEvents = can('events', 'View');
  const id = monitorId;

  const prefs = useWatchPrefsStore();
  // `zmWatchPlayer`: the last player picked by hand.
  const [protocol, setProtocol] = useState<StreamProtocol>(() => useWatchPrefsStore.getState().player ?? 'webrtc');
  const [availableHeight, setAvailableHeight] = useState(0);
  const [fellBackToHls, setFellBackToHls] = useState(false);
  // `zmWatchMuted` / `zmWatchVolume`. Kept in the prefs store rather than
  // read off the element, so the slider stays put across a protocol switch
  // (the <video> is re-attached) and across a reload.
  const isMuted = prefs.muted;
  const setIsMuted = prefs.setMuted;
  const volume = prefs.volume;
  const { setVolume: storeVolume, setMuted: storeMuted } = prefs;
  const setVolume = useCallback((v: number) => {
    const clamped = Math.min(1, Math.max(0, v));
    storeVolume(clamped);
    // Nudging the slider off zero is the same gesture as unmuting: a slider
    // that moves while nothing comes out is a broken-feeling control.
    if (clamped > 0) storeMuted(false);
  }, [storeVolume, storeMuted]);
  const [isPaused, setIsPaused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);
  // `?edit=true` (legacy `?view=monitor&mid=`) opens the editor on load.
  const [editorOpen, setEditorOpen] = useState(() => searchFlag(search, 'edit'));
  const [editorOpenedHere, setEditorOpenedHere] = useState(false);
  const [viewMode, setViewModeState] = useState<WatchViewMode>('stream');
  const [stageDims, setStageDims] = useState<Pick<StageSize, 'width' | 'height'>>(DEFAULT_STAGE_SIZE);
  // `zmWatchScaleNew<mid>`: the Scale select is remembered per monitor.
  const stageSize: StageSize = { ...stageDims, scale: prefs.scaleByMonitor[String(monitorId)] ?? DEFAULT_STAGE_SIZE.scale };
  const [isDownloading, setIsDownloading] = useState(false);

  // Track fullscreen so the rotated-video styling can switch between the
  // portrait-container fit (inline) and the 16:9-screen fit (fullscreen).
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Viewport width — side-by-side layout is only meaningful at desktop width.
  const isWide = useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia('(min-width: 1024px)');
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia('(min-width: 1024px)').matches,
    () => true,
  );

  // Streaming hooks — both always mounted, only active one gets start() called
  const webrtc = useWebRtcStream(id);
  const hls = useHlsStream(id);
  const runtime = useMonitorStatus(id, isAuthenticated && !isNaN(id));

  // WebRTC gave up (its /start was refused three times, or ICE never
  // completed): move to HLS once, automatically, the way legacy's
  // MonitorStream moves to its next player. Decided during render, so the
  // WebRTC failure never commits: the stage never flashes its error and the
  // cycle never skips a monitor HLS has not tried. The failed WebRTC
  // session is let go so it does not sit acquired under the HLS player. A
  // manual protocol pick clears the flag.
  if (protocol === 'webrtc' && webrtc.state === 'failed' && !fellBackToHls) {
    setFellBackToHls(true);
    setProtocol('hls');
  }
  const activeStream = protocol === 'webrtc' ? webrtc : hls;
  const isStreaming = activeStream.state === 'connected';
  const isConnecting = activeStream.state === 'connecting' || activeStream.state === 'signaling';
  const isActive = activeStream.state !== 'idle';
  // A paused <video> is only meaningful while the session is up.
  if (isPaused && !isActive) setIsPaused(false);

  // The route reuses this component when only `$monitorId` changes (the
  // cycle advancing, Next/Prev, a cycle pill), so state that belongs to one
  // monitor is reset here rather than by a remount, which would also throw
  // away the cycle and the protocol choice.
  const [stateFor, setStateFor] = useState(id);
  const monitorChanged = stateFor !== id;
  if (monitorChanged) {
    setStateFor(id);
    setIsPaused(false);
  }
  const viewingFps = useViewingFps(activeStream.videoRef, isStreaming && !isPaused);

  // Fetch monitor details
  const { data: monitor, isLoading: monitorLoading } = useQuery({
    queryKey: ['monitor', id],
    queryFn: () => getMonitor(id),
    enabled: isAuthenticated && !isNaN(id),
    refetchInterval: 30000,
  });

  // Only controllable cameras have capabilities to fetch; asking for the rest
  // is a guaranteed 400 on every watch page load.
  const ptzState = usePtzCapabilities(
    id,
    isAuthenticated && !isNaN(id),
    monitor ? monitor.controllable === 1 : null,
  );

  // Fetch live stats when streaming
  const { data: liveStats } = useQuery({
    queryKey: ['liveStats', id],
    queryFn: () => getLiveStats(id),
    enabled: isAuthenticated && isStreaming && protocol === 'hls',
    refetchInterval: 5000,
  });

  // Auto-start the stream once monitor data confirms it's capturing. Re-arms
  // when the protocol changes so a switch after auto-start plays too.
  const autoStarted = useRef<StreamProtocol | null>(null);
  const isWebSite = monitor?.type === 'WebSite';
  // A new monitor needs its own start. Declared before the auto-start effect
  // so it runs first in the commit that brings the new id.
  useEffect(() => {
    autoStarted.current = null;
  }, [id]);
  useEffect(() => {
    if (!monitor || autoStarted.current === protocol || viewMode !== 'stream') return;
    if (monitor.type === 'WebSite') return;
    const isCapturing = monitor.capturing !== 'None';
    if (isCapturing) {
      // Always call start() so this view registers as a stream consumer —
      // even when the shared WebRTC stream is already running (navigated in
      // from the console). start() is reference-counted and idempotent.
      const timer = setTimeout(() => {
        autoStarted.current = protocol;
        activeStream.start();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [monitor, activeStream, protocol, viewMode]);

  const releaseWebRtc = webrtc.pause;
  useEffect(() => {
    if (fellBackToHls) releaseWebRtc();
  }, [fellBackToHls, releaseWebRtc]);

  // Update monitor mutation
  const updateMonitorMutation = useMutation({
    mutationFn: (data: WatchModeUpdate) => updateMonitor(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['monitor', id] });
      queryClient.invalidateQueries({ queryKey: ['monitors'] });
    },
    onError: toast.apiError,
  });

  /* ----- Alarm control -------------------------------------------------- */
  const alarmStatusQ = useQuery({
    queryKey: ['monitorAlarmStatus', id],
    queryFn: () => controlMonitorAlarm(id, { action: 'status' }),
    enabled: isAuthenticated && !!monitor && monitor.capturing !== 'None',
    retry: false,
    staleTime: 60_000,
  });
  const [alarmForced, setAlarmForced] = useState(false);
  const [alarmError, setAlarmError] = useState<string | null>(null);
  if (monitorChanged) {
    setAlarmForced(false);
    setAlarmError(null);
  }
  const alarmMutation = useMutation({
    mutationFn: (action: 'on' | 'cancel') =>
      controlMonitorAlarm(id, action === 'on'
        ? { action: 'on', cause: 'API', score: 100 }
        : { action: 'cancel' }),
    onMutate: () => setAlarmError(null),
    onSuccess: (_data, action) => setAlarmForced(action === 'on'),
    onError: (err: unknown, action) => {
      setAlarmError(err instanceof Error
        ? err.message
        : action === 'on' ? t('Failed to force alarm') : t('Failed to cancel alarm'));
      toast.apiError(err);
    },
  });
  // MonitorStream.js `setAlarmState`: on the way into an alarm, legacy plays
  // `ZM_WEB_ALARM_SOUND` from `ZM_DIR_SOUNDS` when `ZM_WEB_SOUND_ON_ALARM`
  // is on, raises the window when `ZM_WEB_POPUP_ON_ALARM` is on, and
  // refreshes the events table at the start and at the end.
  const popupOnAlarm = useZmConfig('ZM_WEB_POPUP_ON_ALARM', false);
  const soundOnAlarm = useZmConfig('ZM_WEB_SOUND_ON_ALARM', false);
  const alarmSoundFile = useZmConfig('ZM_WEB_ALARM_SOUND', '');
  const playAlarmSound = useAlarmSound(soundOnAlarm ? alarmSoundFile : '');
  const refreshEvents = () => {
    void queryClient.invalidateQueries({ queryKey: ['monitorEvents', id] });
  };
  const alarmStatus = useMonitorAlarmState(
    id,
    isAuthenticated && !isNaN(id) && !!monitor && monitor.capturing !== 'None' && monitor.type !== 'WebSite',
    {
      onStart: () => {
        playAlarmSound();
        if (popupOnAlarm) window.focus();
        refreshEvents();
      },
      onEnd: refreshEvents,
    },
    monitor?.analysing,
  );
  const alarmsGreyed = alarmStatus.analysing === false || alarmStatus.alarmsDisabled === true;
  const alarmsToggle = useMutation({
    mutationFn: (action: 'enable_alarms' | 'disable_alarms') => controlMonitorAlarm(id, { action }),
    onSuccess: () => alarmStatus.refetch(),
    onError: toast.apiError,
  });
  const liveAlarm: WatchLiveAlarm = {
    state: alarmStatus.state,
    alarmsDisabled: alarmStatus.alarmsDisabled,
    greyed: alarmsGreyed,
    ready: alarmStatus.analysing != null || alarmStatus.alarmsDisabled != null,
    isPending: alarmsToggle.isPending,
    toggle: () => alarmsToggle.mutate(alarmsGreyed ? 'enable_alarms' : 'disable_alarms'),
  };

  const alarm: WatchAlarmState = {
    available: alarmStatusQ.isSuccess,
    forced: alarmStatus.state != null
      ? alarmStatus.state === 'alarm' || alarmStatus.state === 'alert'
      : alarmForced,
    isPending: alarmMutation.isPending,
    error: alarmError,
    force: () => alarmMutation.mutate('on'),
    cancel: () => alarmMutation.mutate('cancel'),
  };

  const startStream = () => {
    if (isPaused && isActive) {
      setIsPaused(false);
      activeStream.videoRef.current?.play().catch(() => {});
      return;
    }
    activeStream.start();
  };

  // zm-api has no pause command (zm-api#138), so Pause freezes the local
  // player; the session keeps running and Play picks the live edge back up.
  const pauseStream = () => {
    const video = activeStream.videoRef.current;
    if (!video || !isActive) return;
    video.pause();
    setIsPaused(true);
  };

  const stopStream = () => {
    setIsPaused(false);
    activeStream.stop();
    queryClient.invalidateQueries({ queryKey: ['liveSessions'] });
  };

  const changeProtocol = (next: StreamProtocol | 'auto') => {
    // Auto is what the page does with no stored pick: WebRTC, then HLS.
    const newProtocol: StreamProtocol = next === 'auto' ? 'webrtc' : next;
    prefs.setPlayer(next === 'auto' ? null : next);
    if (newProtocol === protocol) return;
    // Stop current stream before switching
    if (isActive) {
      activeStream.stop();
      queryClient.invalidateQueries({ queryKey: ['liveSessions'] });
    }
    // A WebRTC session that failed lingers through the manager's grace
    // period; drop it, or picking WebRTC again would read that old failure
    // and fall straight back to HLS.
    if (newProtocol === 'webrtc') webrtc.stop();
    setFellBackToHls(false);
    setIsPaused(false);
    setProtocol(newProtocol);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
      return;
    }
    // Legacy fullscreens the whole content area (`watch.js` watchFullscreen:
    // `#content`), so the PTZ panel and events stay usable. Fall back to the
    // video's container — not the <video> itself — so the CSS rotation
    // transform survives: a fullscreened <video> goes through the native
    // player, which strips CSS.
    const video = activeStream.videoRef.current;
    const target = contentRef.current ?? video?.parentElement;
    if (target) target.requestFullscreen().catch(() => {});
  };

  const toggleStageFullscreen = (stageEl: HTMLElement | null) => {
    if (document.fullscreenElement) {
      document.exitFullscreen();
      return;
    }
    stageEl?.requestFullscreen().catch(() => {});
  };

  // The <video> is re-attached on a protocol switch, so the level is applied
  // from state rather than read back off the element.
  useEffect(() => {
    applyVolume(activeStream.videoRef.current, volume);
  }, [volume, activeStream, isMuted]);

  const toggleMute = () => {
    const muted = flipMuted(activeStream.videoRef.current);
    if (muted !== null) setIsMuted(muted);
  };

  const webSiteReloadKey = useWebSiteReload(isWebSite ? monitor?.refresh : 0);

  // Legacy stops playback and puts up the "are you still watching" modal
  // after `ZM_WEB_VIEWING_TIMEOUT` seconds of no input.
  // No `ZM_WEB_VIEWING_TIMEOUT` row exists; legacy builds it from the bandwidth profile.
  const viewingTimeoutS = useBandwidthConfig('VIEWING_TIMEOUT', 0);
  const idle = useViewingTimeout({
    enabled: isActive && viewMode === 'stream',
    timeoutS: viewingTimeoutS,
    onIdle: () => {
      activeStream.stop();
      queryClient.invalidateQueries({ queryKey: ['liveSessions'] });
    },
    onResume: () => activeStream.start(),
  });

  // Legacy `stopPage` / `startPage`: a tab hidden for 15 s lets go of the
  // stream (a paused one is left alone, as legacy leaves it), and the stream
  // comes back when the tab does — unless the idle prompt is up, which owns
  // the restart.
  const docVisible = useDocumentVisible(15_000);
  const resumeOnShow = useRef(false);
  useEffect(() => {
    if (!docVisible) {
      if (isActive && !isPaused) {
        resumeOnShow.current = true;
        activeStream.stop();
        queryClient.invalidateQueries({ queryKey: ['liveSessions'] });
      }
    } else if (resumeOnShow.current) {
      resumeOnShow.current = false;
      if (!idle.prompted) activeStream.start();
    }
  }, [docVisible, isActive, isPaused, activeStream, idle.prompted, queryClient]);

  // Retry after a failure starts over from the operator's player, as
  // legacy's Play clears every player's error count: if WebRTC had fallen
  // back to HLS, WebRTC gets its chance again (and falls back again if it
  // still fails). Otherwise the same player restarts after a short pause.
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Cancelled on unmount and when the monitor changes under the page, so a
  // pending restart never starts the previous monitor.
  useEffect(() => () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
  }, [id]);
  const retry = () => {
    setIsPaused(false);
    activeStream.stop();
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    if (fellBackToHls) {
      // Drop the failed WebRTC session now: a `failed` snapshot left in the
      // manager's grace period would send the page straight back to HLS.
      webrtc.stop();
      setFellBackToHls(false);
      setProtocol('webrtc');
      // The auto-start effect starts it on the next commit.
      autoStarted.current = null;
      return;
    }
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      activeStream.start();
    }, 200);
  };

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['monitor', id] });
    queryClient.invalidateQueries({ queryKey: ['monitorEvents', id] });
    queryClient.invalidateQueries({ queryKey: ['monitorStatuses'] });
  };

  // Stills: tear the stream down and let the page poll snapshots instead.
  const setViewMode = (mode: WatchViewMode) => {
    if (mode === viewMode) return;
    if (mode === 'stills' && isActive) {
      activeStream.stop();
      queryClient.invalidateQueries({ queryKey: ['liveSessions'] });
    }
    // Re-arm auto-start for the return trip.
    if (mode === 'stream') autoStarted.current = null;
    setViewModeState(mode);
  };

  const stage: WatchStageState = {
    size: stageSize,
    setWidth: (width) => setStageDims((s) => ({ ...s, width })),
    setHeight: (height) => setStageDims((s) => ({ ...s, height })),
    setScale: (scale) => prefs.setScale(monitorId, scale),
    setAvailableHeight,
    style: stageStyle(
      stageSize,
      monitor ? displayDimensions(monitor) : { width: 16, height: 9 },
      availableHeight,
    ),
  };

  // The snapshot endpoint needs the bearer token, so an `<a download>` is
  // not enough: fetch it, then hand the blob to the browser.
  const downloadImage = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const token = getAuthToken();
      const res = await fetch(getMonitorSnapshotUrl(id), {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        await discardBody(res);
        throw new Error(t('Snapshot unavailable ({{status}})', { status: res.status }));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      a.href = url;
      a.download = `${monitor?.name ?? `monitor-${id}`}-${stamp}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.apiError(err);
    } finally {
      setIsDownloading(false);
    }
  };

  // Monitor navigation: every monitor, walked page by page so a large
  // install is not cut off at one page. Its own key, since the shape (a plain
  // array) differs from the paged `['monitors']` entry other pages share.
  const { data: monitorList } = useQuery({
    queryKey: ['monitors', 'all'],
    queryFn: () => getAllMonitors(),
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
  const siblings = monitorList ?? EMPTY_MONITORS;
  // watch.php shows the control panel for a monitor with manual actions
  // even when it has no control of its own; `ZM_OPT_CONTROL` gates both.
  const controlEnabled = useZmConfig('ZM_OPT_CONTROL', true);
  const monitorActions = useManualActions(
    id,
    isAuthenticated && !isNaN(id) && controlEnabled && !!monitor && !isWebSite,
    siblings,
  );
  const cycleMonitors = watchCycleMonitors(siblings, siblings, id);
  const siblingIndex = cycleMonitors.findIndex((m) => m.id === id);
  const neighbour = (step: number) => neighbourMonitorId(cycleMonitors, id, step);

  return {
    monitorId: id,
    isAuthenticated,
    monitor,
    monitorLoading,
    canViewEvents,
    liveStats,
    runtime,
    protocol,
    playerPick: prefs.player,
    activeStream,
    isStreaming,
    isConnecting,
    isActive,
    fellBackToHls,
    ptzState,
    alarm,
    liveAlarm,
    monitorActions,
    isMuted,
    volume,
    setVolume,
    isFullscreen,
    contentRef,
    isWide,
    editorOpen,
    editorOpenedHere,
    openEditor: () => { setEditorOpenedHere(true); setEditorOpen(true); },
    closeEditor: () => setEditorOpen(false),
    editorTab: searchString(search, 'tab'),
    setEditorTab: (tab) => {
      void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...prev, tab }), replace: true });
    },
    updateModes: (data) => updateMonitorMutation.mutate(data),
    isUpdating: updateMonitorMutation.isPending,
    startStream,
    stopStream,
    pauseStream,
    isPaused,
    viewingFps,
    tabHidden: !docVisible,
    changeProtocol,
    toggleFullscreen,
    toggleStageFullscreen,
    toggleMute,
    retry,
    refresh,
    viewMode,
    setViewMode,
    stage,
    downloadImage: () => { void downloadImage(); },
    isDownloading,
    siblings,
    cycleMonitors,
    siblingIndex,
    prevMonitorId: neighbour(-1),
    nextMonitorId: neighbour(1),
    idle,
    cycleRequested: searchFlag(search, 'cycle'),
    isWebSite,
    webSiteReloadKey,
  };
}
