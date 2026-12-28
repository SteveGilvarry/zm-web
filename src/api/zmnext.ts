import { apiDelete, apiEventStream, apiGet, apiPost, apiPut, type ServerSentEvent } from './client';
import type { DaemonStatus } from '@/types';

/**
 * zm-next, the capture engine that runs beside zmc. A monitor runs on one or
 * the other. Ask these only about a monitor that `usesZmNext()`: an older
 * zm-api answers 404, and a zmc monitor has no worker to describe.
 */

/** The health of one of the worker's camera streams. */
export interface StreamHealth {
  state: 'streaming' | 'connection_failed' | 'capture_failed' | 'auth_failed' | string;
  error?: string | null;
  retry_in_sec?: number | null;
  /** Consecutive failed attempts. */
  attempt?: number | null;
  /** Unix milliseconds of the event that set this state. */
  since_ms: number;
}

/** What the worker last reported over its socket. */
export interface WorkerLiveStatus {
  /** `unconfigured | configuring | running | stopping | failed`. `failed` is a process that stayed up without its pipeline. */
  state?: string | null;
  reason?: string | null;
  zm_next_version?: string | null;
  /**
   * By stream id. A stream is listed once it has failed or recovered, so a
   * camera that connected first time has no entry.
   */
  streams: Record<string, StreamHealth>;
  /** Component → effect, for each part the worker is running without. */
  degraded: Record<string, string>;
}

/** The worker's process, as zm-api supervises it. */
export interface WorkerProcess extends DaemonStatus {
  last_exit_code?: number | null;
  /** Why zm-api stopped restarting it. It stays stopped until started again. */
  failure_reason?: string | null;
}

export interface ZmNextStatus {
  monitor_id: number;
  use_zmnext: boolean;
  /** False when zm-api does not control the daemons on this server. */
  supervised: boolean;
  /** Absent when the worker was never started. */
  worker?: WorkerProcess | null;
  /** Absent until zm-api has read from the worker's socket. */
  live?: WorkerLiveStatus | null;
}

export async function getZmNextStatus(monitorId: number): Promise<ZmNextStatus> {
  return apiGet<ZmNextStatus>(`/monitors/${monitorId}/zmnext`);
}

/**
 * The worker's status changes. The first event, `status`, carries a
 * {@link WorkerLiveStatus}; each later one is named after what changed.
 */
export async function streamMonitorEvents(
  monitorId: number,
  signal: AbortSignal,
  onEvent: (event: ServerSentEvent) => void,
): Promise<void> {
  return apiEventStream(`/monitors/${monitorId}/events`, signal, onEvent);
}

/** One box, as fractions (0 to 1) of the frame from its top left corner. */
export interface LiveBox {
  /** The object's class. Absent for a motion region. */
  label?: string | null;
  /** 0 to 1. Absent for a motion region. */
  confidence?: number | null;
  x: number;
  y: number;
  w: number;
  h: number;
  track_id?: number | null;
}

/** What was found in one analysed frame. */
export interface LiveDetections {
  monitor_id: number;
  kind: 'detection' | 'motion' | string;
  boxes: LiveBox[];
}

/**
 * The boxes the detector finds, as it finds them: `detection` and `motion`
 * events carrying {@link LiveDetections}. A frame with nothing in it sends
 * nothing.
 */
export async function streamMonitorDetections(
  monitorId: number,
  signal: AbortSignal,
  onEvent: (event: ServerSentEvent) => void,
): Promise<void> {
  return apiEventStream(`/monitors/${monitorId}/detections`, signal, onEvent);
}

/** The processing stages a monitor's worker runs. */
export interface MonitorPipeline {
  monitor_id: number;
  /** `{ plugins: [{ id, kind, cfg, children }, …] }`. */
  graph: unknown;
  /**
   * False: nothing is stored, and `graph` is what zm-api makes from the
   * monitor's settings. Absent on a zm-api that only returns stored ones.
   */
  stored?: boolean;
}

export async function getMonitorPipeline(monitorId: number): Promise<MonitorPipeline> {
  return apiGet<MonitorPipeline>(`/monitors/${monitorId}/pipeline`);
}

/**
 * Move a monitor to zm-next. Its capture process is replaced at once.
 * Refused with 503 where zm-next is off or not installed, and with 403 for a
 * user whose monitor access is restricted.
 */
export async function switchToZmNext(monitorId: number): Promise<void> {
  await apiPost<undefined, MonitorPipeline>(`/monitors/${monitorId}/zmnext`);
}

/** Move a monitor back to zmc. */
export async function switchToZmc(monitorId: number): Promise<void> {
  return apiDelete(`/monitors/${monitorId}/zmnext`);
}

/** What a monitor's detector is told. Keys are those of `decode_detect`'s schema. */
export interface MonitorDetection {
  /** Only what is set for this monitor. */
  settings: Record<string, unknown>;
  /** What the detector runs with: the server's configuration, the monitor's own columns, then `settings`. */
  effective: Record<string, unknown>;
  /** The same without `settings`. */
  defaults?: Record<string, unknown> | null;
  /** False while a stored pipeline is in charge, which `settings` don't change. */
  in_use: boolean;
  /** The settings this monitor's detector takes: fewer with privacy zones, which need another detector. Absent: all of them. */
  applies?: string[] | null;
}

export async function getMonitorDetection(monitorId: number): Promise<MonitorDetection> {
  return apiGet<MonitorDetection>(`/monitors/${monitorId}/detection`);
}

/** Replace everything set for this monitor. The worker takes it at once, and the old settings stay if it refuses. */
export async function saveMonitorDetection(monitorId: number, settings: Record<string, unknown>): Promise<MonitorDetection> {
  return apiPut<Record<string, unknown>, MonitorDetection>(`/monitors/${monitorId}/detection`, settings);
}

/** Go back to the server's configuration. */
export async function clearMonitorDetection(monitorId: number): Promise<MonitorDetection> {
  return apiDelete<MonitorDetection>(`/monitors/${monitorId}/detection`);
}

/** One kind of stage the installed zm-next can run, with the JSON Schema of its settings. */
export interface ZmNextPlugin {
  kind: string;
  version?: string | null;
  schema: unknown;
}

export async function getZmNextPlugins(): Promise<{ zm_next_version?: string | null; plugins: ZmNextPlugin[] }> {
  return apiGet('/zmnext/plugins');
}

/** A model a detector can load. Settings name it, never its path. */
export interface DetectionModel {
  name: string;
  /** Bytes. */
  size?: number | null;
  /** Side of the square picture it takes, when the model fixes it. */
  input_size?: number | null;
  /** In class id order, when the model carries them. */
  class_names?: string[] | null;
}

export async function getZmNextModels(): Promise<{ models: DetectionModel[] }> {
  return apiGet('/zmnext/models');
}

/** One thing wrong with a pipeline, and where: `plugins[0].children[1].cfg.iou_threshold`. */
export interface PipelineProblem {
  path: string;
  message: string;
}

export interface PipelineCheck {
  valid: boolean;
  errors: PipelineProblem[];
}

/** Whether zm-next would run this pipeline. Stores nothing. */
export async function checkMonitorPipeline(monitorId: number, graph: unknown): Promise<PipelineCheck> {
  return apiPost<unknown, PipelineCheck>(`/monitors/${monitorId}/pipeline/validate`, graph);
}

/** Store a pipeline and run it. The monitor's own detection settings stop applying. */
export async function saveMonitorPipeline(monitorId: number, graph: unknown): Promise<MonitorPipeline> {
  return apiPut<unknown, MonitorPipeline>(`/monitors/${monitorId}/pipeline`, graph);
}

/** Forget the stored pipeline, and run the one made from the monitor's settings. */
export async function clearMonitorPipeline(monitorId: number): Promise<void> {
  return apiDelete(`/monitors/${monitorId}/pipeline`);
}
