// ============================================
// API Response Types
// ============================================

export interface ApiError {
  /** zm-api's error envelope field ({kind, error_message, code, details}). */
  error_message?: string;
  error: string;
  message: string;
  details?: Record<string, string>[];
}

// ============================================
// Auth Types
// ============================================

export interface LoginRequest {
  username: string;
  password: string;
}

/** Response from POST /api/v3/auth/login and /auth/refresh.
 *  Matches the backend `TokenResponse` schema (single object, not an array). */
export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  /** Token lifetime in seconds. Wire field is `expire_in` (not `expires_in`). */
  expire_in: number;
}

/** @deprecated Use {@link TokenResponse}. Kept as an alias for back-compat. */
export type LoginResponse = TokenResponse;

/** Per-feature permission columns on ZoneMinder's `Users` table, as the
 *  JWT `perms` claim spells them (lower-case keys). */
export type PermFeature =
  | 'stream'
  | 'events'
  | 'control'
  | 'monitors'
  | 'groups'
  | 'devices'
  | 'snapshots'
  | 'system';

/** Permission level, ordered `None < View < Edit < Create`. zm-api folds
 *  ZoneMinder's `Monitors=Create` into `Edit` today; `Create` is accepted so a
 *  backend that starts emitting it needs no frontend change. `Stream` has no
 *  `Edit` level in ZoneMinder. */
export type PermLevel = 'None' | 'View' | 'Edit' | 'Create';

export type UserPerms = Record<PermFeature, PermLevel>;

export interface UserClaims {
  iat: number;
  exp: number;
  user: string;
  /** Numeric ZoneMinder user id (`uid` claim). Backend populates this on
   *  successful auth; older tokens may lack it, hence optional. */
  uid?: number;
  /** `access` | `refresh`. Newer zm-api builds only. */
  typ?: 'access' | 'refresh';
  /** RBAC snapshot taken at login. Absent on tokens from builds that predate
   *  RBAC; see `src/features/auth/perms.ts` for how that is treated. */
  perms?: Partial<UserPerms>;
}

// ============================================
// Monitor Types
// ============================================

// Granular monitor mode types (ZM 1.38+)
export type CapturingMode = 'None' | 'Ondemand' | 'Always';
export type AnalysingMode = 'None' | 'Always';
export type RecordingMode = 'None' | 'OnMotion' | 'Always';

export type MonitorStatus =
  | 'Unknown'
  | 'NotRunning'
  | 'Running'
  | 'Connected'
  | 'Signal';

// Monitor response from API - all fields match OpenAPI spec
export interface Monitor {
  id: number;
  name: string;
  /** Soft-delete flag. Newer zm-api builds serialise this as a JSON boolean;
   *  older ones sent 0/1 — use `isDeleted()` rather than comparing directly. */
  deleted: boolean | number;
  notes?: string | null;
  server_id?: number | null;
  storage_id: number;
  manufacturer_id?: number | null;
  model_id?: number | null;
  type: string;
  function: string; // API returns string, cast to MonitorFunction for display
  capturing: string;
  decoding_enabled: number; // 0 or 1
  decoding: string;
  rtsp2_web_enabled: number;
  rtsp2_web_type: string;
  janus_enabled: number;
  janus_audio_enabled: number;
  janus_profile_override?: string | null;
  /** Janus pulls from the RTSP restream instead of the camera (ZM `Janus_Use_RTSP_Restream`). 0/1. */
  restream: number;
  /** User id Janus authenticates to the RTSP server as (ZM `Janus_RTSP_User`). */
  rtsp_user?: number | null;
  janus_rtsp_session_timeout?: number | null;
  linked_monitors?: string | null;
  triggers: string;
  event_start_command: string;
  event_end_command: string;
  onvif_url: string;
  onvif_events_path: string;
  onvif_username: string;
  /** Write-only: newer zm-api builds never echo camera secrets back. */
  onvif_password?: string;
  onvif_options: string;
  onvif_event_listener: number;
  onvif_alarm_text?: string | null;
  /** 0 or 1 — tag ONVIF alarms with the object class the camera names (ZoneMinder 1.39.57). */
  onvif_event_tags?: number;
  /** Worker threads stay on the CPUs that share a cache with the capture thread. Absent before ZoneMinder 1.39.62. */
  cpu_affinity?: number;
  use_amcrest_api: number;
  device: string;
  channel: number;
  format: number;
  v4l_multi_buffer?: number | null;
  v4l_captures_per_frame?: number | null;
  protocol?: string | null;
  method?: string | null;
  host?: string | null;
  port: string;
  sub_path: string;
  path?: string | null;
  second_path?: string | null;
  options?: string | null;
  user?: string | null;
  pass?: string | null;
  width: number;
  height: number;
  colours: number;
  palette: number;
  orientation: string;
  deinterlacing: number;
  decoder?: string | null;
  decoder_hw_accel_name?: string | null;
  decoder_hw_accel_device?: string | null;
  save_jpe_gs: number;
  video_writer: number;
  output_codec?: number | null;
  encoder?: string | null;
  output_container?: string | null;
  encoder_parameters?: string | null;
  record_audio: number;
  /** `Camera` or `Speaker` (ZM 1.39.30). */
  device_class: string;
  /** Audio-level alarm detection (ZM 1.39.31): on/off, trigger level, alarm score. */
  audio_detection: number;
  audio_threshold: number;
  audio_alarm_score: number;
  recording_source: string;
  rtsp_describe?: number | null;
  brightness?: number | null;
  contrast?: number | null;
  hue?: number | null;
  colour?: number | null;
  event_prefix: string;
  label_format?: string | null;
  label_x: number;
  label_y: number;
  label_size: number;
  image_buffer_count: number;
  max_image_buffer_count: number;
  warmup_count: number;
  pre_event_count: number;
  post_event_count: number;
  stream_replay_buffer: number;
  alarm_frame_count: number;
  section_length: number;
  section_length_warn: number;
  event_close_mode: string;
  min_section_length: number;
  motion_frame_skip: number;
  analysis_fps_limit?: number | null;
  analysis_update_delay: number;
  max_fps?: number | null;
  alarm_max_fps?: number | null;
  fps_report_interval: number;
  ref_blend_perc: number;
  alarm_ref_blend_perc: number;
  controllable: number;
  control_id?: number | null;
  control_device?: string | null;
  control_address?: string | null;
  auto_stop_timeout?: number | null;
  track_motion: number;
  track_delay?: number | null;
  return_location: number;
  return_delay?: number | null;
  modect_during_ptz: number;
  default_rate: number;
  default_scale: string;
  default_codec: string;
  signal_check_points: number;
  signal_check_colour: string;
  web_colour: string;
  exif: number;
  sequence?: number | null;
  zone_count: number;
  refresh?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  rtsp_server: number;
  rtsp_stream_name: string;
  soap_wsa_compl: number;
  importance: string;
  mqtt_enabled: number;
  mqtt_subscriptions: string;
  startup_delay: number;
  analysing: string;
  analysis_source: string;
  analysis_image: string;
  recording: string;
  /** 0 or 1 — the monitor is enabled at all. */
  enabled?: number;
  /** 0 or 1 — burn wall-clock time into the frame. */
  wall_clock_timestamps?: number;
  /** Legacy display selector for the montage caption. */
  what_display?: string;
  /** Sub-stream channel for the live view, blank for the default. */
  stream_channel?: string;
  /** 0 or 1 — serve this monitor through go2rtc. */
  go2rtc_enabled?: number;
  /** 0 or 1 — add `#backchannel=0` to the go2rtc RTSP sources (ZoneMinder 1.39.45, default on). */
  go2rtc_disable_back_channel?: number;
  /** Legacy's preferred live player (`''` = Auto, `zms`, `go2rtc_webrtc`, `janus`…). Response-only. */
  default_player?: string | null;
  /** 0–100, how strongly the analysis image blends over the frame. */
  analysis_image_opacity?: number;
  /** Object-detection mode. */
  object_detection?: string;
  /** Model name, blank when detection is off. */
  object_detection_model?: string;
  /** Non-maximum-suppression threshold, 0–1. */
  object_detection_nms_threshold?: number;
  /** Confidence threshold, 0–1. */
  object_detection_object_threshold?: number;
  /**
   * Which capture engine runs this monitor. Absent on a zm-api without
   * zm-next support; read it through `usesZmNext()`.
   */
  capture_engine?: string | null;
  /**
   * This monitor could be switched to zm-next now. Absent on an older zm-api,
   * and for a monitor another server runs.
   */
  zmnext_available?: boolean | null;
}

export interface MonitorRuntimeStatus {
  monitor_id: number;
  status: string;
  capturing_fps?: number;
  analysing_fps?: number;
  capturing?: boolean;
}

// ============================================
// Event Types
// ============================================

export interface ZmEvent {
  id: number;
  monitor_id: number;
  storage_id: number;
  secondary_storage_id?: number | null;
  name: string;
  cause?: string | null;
  start_date_time?: string | null; // ISO8601 datetime
  end_date_time?: string | null; // ISO8601 datetime
  width: number;
  height: number;
  /** Duration in seconds. The API serialises the DECIMAL column as a string ("579.93"); use `eventDurationSeconds()`. */
  length: string | number;
  frames: number;
  alarm_frames: number;
  default_video: string;
  save_jpe_gs?: number | null;
  tot_score: number;
  avg_score?: number | null;
  max_score?: number | null;
  archived: number; // 0 or 1
  videoed: number; // 0 or 1
  uploaded: number; // 0 or 1
  emailed: number; // 0 or 1
  messaged: number; // 0 or 1
  executed: number; // 0 or 1
  notes?: string | null;
  state_id: number;
  orientation: string;
  disk_space?: number | null;
  scheme: string;
  locked: number; // 0 or 1
  tags?: Array<{ id: number; name: string }> | null;
  /** Frame number of the highest-scoring frame (zm-api#176); legacy's Max link. */
  max_score_frame_id?: number | null;
  /** The event's directory on its storage area (zm-api#140); legacy's Path row. */
  path?: string | null;
}

// ============================================
// Daemon Types
// ============================================

export interface DaemonStatus {
  id: string;
  name: string;
  /** Backend returns this as 'state', not 'status'. */
  state: 'running' | 'stopped' | 'unknown' | string;
  pid?: number | null;
  uptime_seconds?: number | null;
  restart_count?: number | null;
  monitor_id?: number | null;
}

export interface SystemStatus {
  load: number[];
  disk_usage: DiskUsage[];
  memory: MemoryStatus;
  uptime: number;
  version: string;
}

export interface DiskUsage {
  path: string;
  total: number;
  used: number;
  free: number;
  percent: number;
}

export interface MemoryStatus {
  total: number;
  used: number;
  free: number;
  percent: number;
}

// ============================================
// Live Streaming Types
// ============================================

export interface StartLiveRequest {
  enable_hls?: boolean;
  enable_webrtc?: boolean;
  enable_mse?: boolean;
}

export interface StartLiveResponse {
  monitor_id: number;
  status: string;
  hls_playlist?: string;
  webrtc_signaling?: string;
  mse_websocket?: string;
}

export interface LiveStats {
  monitor_id: number;
  status: string;
  packets_processed: number;
  errors: number;
  uptime_seconds: number;
  protocols: {
    hls: boolean;
    webrtc: boolean;
    mse: boolean;
  };
}

// ============================================
// Streaming Protocol Types
// ============================================

export type StreamProtocol = 'webrtc' | 'hls';

export type GridLayout = '1x1' | '2x2' | '3x3' | '4x4';

export type StreamConnectionState = 'idle' | 'connecting' | 'signaling' | 'connected' | 'failed';

// ============================================
// WebRTC Signaling Types
// ============================================

export interface WebRtcOffer {
  type: 'offer';
  session_id: string;
  sdp: string;
}

export interface WebRtcAnswer {
  type: 'answer';
  session_id: string;
  sdp: string;
}

export interface WebRtcIceCandidate {
  type: 'icecandidate';
  session_id: string;
  candidate: string;
  sdpMid: string;
  sdpMLineIndex: number;
}

export interface WebRtcReady {
  type: 'ready';
  session_id: string;
  monitor_id: number;
}

export interface WebRtcPing {
  type: 'ping';
}

export interface WebRtcPong {
  type: 'pong';
}

export interface WebRtcError {
  type: 'error';
  message: string;
}

export type WebRtcSignalMessage =
  | WebRtcOffer
  | WebRtcAnswer
  | WebRtcIceCandidate
  | WebRtcReady
  | WebRtcPing
  | WebRtcPong
  | WebRtcError;

// ============================================
// Pagination Types
// ============================================

export interface PaginationParams {
  page?: number;
  page_size?: number;
  [key: string]: string | number | undefined;
}

// Paginated response structure from zm-api
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  current_page: number;
  per_page: number;
  last_page: number;
}

// ============================================
// Helper functions for type conversion
// ============================================

// Convert API integer (0/1) to boolean
/** True when a monitor row is soft-deleted, whatever shape the API used. */
export function isDeleted(monitor: { deleted?: boolean | number | null }): boolean {
  return monitor.deleted === true || monitor.deleted === 1;
}

export function toBool(value: number | undefined | null): boolean {
  return value === 1;
}


// ============================================
// Config Types
// ============================================

export interface ZmConfig {
  id: number;
  name: string;
  value: string;
  type: string;
  category: string;
  readonly: number;
  private: number;
  system: number;
  default_value?: string | null;
  help?: string | null;
  hint?: string | null;
  prompt?: string | null;
  /** Perl `qr//` as a string, e.g. `(?^i:^([yn]))`. See `perlPatternToRegExp`. */
  pattern?: string | null;
  /** Perl snippet that normalises the value (`($1 =~ /^y/) ? 'yes' : 'no'`); display only. */
  format?: string | null;
  /** `Config.Requires`, raw clauses like `ZM_OPT_USE_AUTH=1;ZM_AUTH_RELAY=hashed`. */
  requires?: string | null;
  /** `db`, or `file` when zm.conf or a conf.d file sets the option. */
  source: string;
  /** The file that sets it, for `source: "file"`. */
  source_file?: string | null;
}

// ============================================
// Storage Types
// ============================================

export interface ZmStorage {
  id: number;
  name: string;
  path: string;
  type: string;
  enabled: number;

  /* Full row since zm-api#24. */
  /** Directory scheme: `Deep` | `Medium` | `Shallow`. */
  scheme?: string;
  /** Owning server; `0` on a single-node install. */
  server_id?: number | null;
  /** s3fs / remote URL, null for local storage. */
  url?: string | null;
  /** Bytes used by events on this store. */
  disk_space?: number | null;
  /** 0/1 — whether ZoneMinder may delete from this store. */
  do_delete?: number;
  /** Live filesystem numbers for the path (zm-api#145); null when the path is not mounted. */
  filesystem?: StorageFilesystem | null;
}

/** `StorageFilesystem`: what `df` says about a storage area's path. */
export interface StorageFilesystem {
  total_bytes: number;
  used_bytes: number;
  available_bytes: number;
  usage_percent: number;
}

// ============================================
// User Types
// ============================================

export interface User {
  id: number;
  username: string;
  name: string;
  email: string;
  enabled: number;
  system: string;
  stream: string;
  events: string;
  control: string;
  monitors: string;
  groups: string;
  devices: string;
  snapshots: string;
  /** Phone is optional in the API response — `UserResponse` omits it but
   *  the underlying `Users` table stores it. Treated as optional client-side. */
  phone?: string | null;
  /** 0 or 1 — may this user authenticate against the API at all. */
  api_enabled?: number;
  /** Route the operator lands on after signing in ('console', …). */
  home_view?: string;
  /** ZoneMinder language file (`en_gb`, …); null/empty means the site default. */
  language?: string | null;
  /** Bandwidth profile name; null when unset. Not edited here (see MEMORY.md). */
  max_bandwidth?: string | null;
  /** The role whose permissions add to the levels above (ZM 1.39, zm-api#143). */
  role_id?: number | null;
}

// Orientation values from the API. Since zm-api#59 these are the raw
// ZoneMinder DB strings; older builds sent CamelCase (`Rotate90`), which the
// helpers below still accept.
export type Orientation =
  | 'ROTATE_0' | 'ROTATE_90' | 'ROTATE_180' | 'ROTATE_270' | 'FLIP_HORI' | 'FLIP_VERT';

// Whether an orientation swaps the displayed width and height — i.e. a
// landscape sensor mounted sideways. Accepts both formats the API may
// return (Rotate90 / ROTATE_90).
export function isOrientationRotated(orientation?: string | null): boolean {
  if (!orientation) return false;
  const norm = orientation.replace(/[_\s]/g, '').toLowerCase();
  return norm === 'rotate90' || norm === 'rotate270';
}

// Get CSS transform for a monitor/event orientation.
// API returns UPPERCASE_UNDERSCORE format (ROTATE_90, FLIP_HORI, etc.).
// For 90°/270° rotation the video is scaled to fit within its 16:9 container
// (scale factor = 9/16 ≈ 0.5625) so the rotated content is fully visible
// with pillarboxing rather than being clipped.
export function getOrientationStyle(orientation?: string | null): React.CSSProperties | undefined {
  if (!orientation) return undefined;
  // Normalize: strip underscores/spaces and lowercase for matching
  const norm = orientation.replace(/[_\s]/g, '').toLowerCase();
  switch (norm) {
    case 'rotate90':
      return { transform: 'rotate(90deg) scale(0.5625)', transformOrigin: 'center center' };
    case 'rotate180':
      return { transform: 'rotate(180deg)' };
    case 'rotate270':
      return { transform: 'rotate(270deg) scale(0.5625)', transformOrigin: 'center center' };
    case 'fliphori':
    case 'fliphorizontal':
      return { transform: 'scaleX(-1)' };
    case 'flipvert':
    case 'flipvertical':
      return { transform: 'scaleY(-1)' };
    default:
      return undefined;
  }
}

/**
 * Swap-dimensions rotation style for video elements whose parent container
 * is already sized to the post-rotation (portrait) aspect — e.g. event
 * detail playback, where width/height in the event payload are already
 * the rotated dimensions. Returns absolute positioning that lays a
 * landscape video over a portrait container without letterboxing.
 *
 * Returns `undefined` for non-rotating orientations so callers can fall
 * through to `getOrientationStyle` for 180°/flip cases.
 */
export function getOrientationFillStyle(orientation?: string | null): React.CSSProperties | undefined {
  if (!orientation) return undefined;
  const norm = orientation.replace(/[_\s]/g, '').toLowerCase();
  const deg = norm === 'rotate90' ? 90 : norm === 'rotate270' ? 270 : null;
  if (deg == null) return undefined;
  return {
    position: 'absolute',
    top: '50%',
    left: '50%',
    // Underlying video is the camera's native 16:9 sensor; container is
    // 9:16 portrait. The element needs to be sized to the swapped aspect
    // (177.78% × 56.25%) so that after rotate(±90deg) it lands back on
    // the container's footprint.
    width: '177.7778%',
    height: '56.25%',
    maxWidth: 'none',
    maxHeight: 'none',
    transform: `translate(-50%, -50%) rotate(${deg}deg)`,
    transformOrigin: 'center',
  };
}
