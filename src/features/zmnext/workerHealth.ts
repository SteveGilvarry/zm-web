import type { StreamHealth, ZmNextStatus } from '@/api/zmnext';

/**
 * - `failed`: the process is up, but its pipeline would not start.
 * - `gaveUp`: zm-api stopped restarting it, and says why.
 * - `unsupervised`: zm-api does not control the daemons, so nothing runs it.
 */
export type WorkerState = 'running' | 'starting' | 'stopping' | 'stopped' | 'failed' | 'gaveUp' | 'unsupervised';

export interface WorkerHealth {
  state: WorkerState;
  /**
   * Why it is not running, or why its pipeline would not start, as reported.
   * In any other state the worker's `reason` is a code such as `command_line`.
   */
  reason: string | null;
  /** Failed or recovered streams. Empty while the worker is down: what it said last is out of date. */
  streams: Array<StreamHealth & { id: string }>;
  /** Parts the worker is running without. */
  degraded: Array<{ component: string; effect: string }>;
  restarts: number;
  version: string | null;
}

function workerState(status: ZmNextStatus): WorkerState {
  if (!status.supervised) return 'unsupervised';
  if (status.worker?.failure_reason) return 'gaveUp';
  switch (status.worker?.state) {
    case 'running':
      // The process is up; its pipeline may still be loading. An older
      // zm-next never says, so no word counts as running.
      switch (status.live?.state) {
        case 'configuring':
        case 'unconfigured':
          return 'starting';
        case 'stopping':
          return 'stopping';
        case 'failed':
          return 'failed';
        default:
          return 'running';
      }
    case 'starting':
    case 'restarting':
      return 'starting';
    case 'stopping':
      return 'stopping';
    default:
      return 'stopped';
  }
}

export function workerHealth(status: ZmNextStatus): WorkerHealth {
  const state = workerState(status);
  const up = state === 'running' || state === 'starting' || state === 'failed';
  const live = up ? status.live : null;
  return {
    state,
    reason: status.worker?.failure_reason ?? (state === 'failed' ? live?.reason : null) ?? null,
    streams: Object.entries(live?.streams ?? {}).map(([id, stream]) => ({ ...stream, id })),
    degraded: Object.entries(live?.degraded ?? {}).map(([component, effect]) => ({ component, effect })),
    restarts: status.worker?.restart_count ?? 0,
    version: status.live?.zm_next_version ?? null,
  };
}
