import type { Monitor } from '@/types';
import type { WorkerHealth } from '../workerHealth';

/** Whether a monitor is detecting, as the one thing most worth saying. */
export type Working =
  | { kind: 'captureOff' | 'analysisOff' | 'onDemand' | 'loading'; tone: 'idle' }
  | { kind: 'unknown' | 'starting'; tone: 'warn' }
  | { kind: 'unsupervised'; tone: 'danger' }
  | { kind: 'down'; tone: 'danger'; reason: string | null }
  | { kind: 'camera'; tone: 'danger'; stream: WorkerHealth['streams'][number] }
  | { kind: 'degraded'; tone: 'warn'; part: WorkerHealth['degraded'][number] }
  | { kind: 'ok'; tone: 'ok' };

/**
 * The first that applies, from what stops everything to what stops a part.
 * `failed`: the status could not be read. `stored`: the monitor runs a
 * pipeline of its own, which doesn't follow Analysing.
 */
export function workingState(
  monitor: Pick<Monitor, 'capturing' | 'analysing'>,
  health: WorkerHealth | undefined,
  { failed, stored }: { failed: boolean; stored: boolean },
): Working {
  if (monitor.capturing === 'None') return { kind: 'captureOff', tone: 'idle' };
  if (monitor.analysing === 'None' && !stored) return { kind: 'analysisOff', tone: 'idle' };
  if (!health) return failed ? { kind: 'unknown', tone: 'warn' } : { kind: 'loading', tone: 'idle' };
  if (health.state === 'unsupervised') return { kind: 'unsupervised', tone: 'danger' };
  if (health.state === 'stopped' && monitor.capturing === 'Ondemand') return { kind: 'onDemand', tone: 'idle' };
  if (health.state === 'starting' || health.state === 'stopping') return { kind: 'starting', tone: 'warn' };
  if (health.state !== 'running') return { kind: 'down', tone: 'danger', reason: health.reason };
  const stream = health.streams.find((s) => s.state !== 'streaming');
  if (stream) return { kind: 'camera', tone: 'danger', stream };
  if (health.degraded.length > 0) return { kind: 'degraded', tone: 'warn', part: health.degraded[0] };
  return { kind: 'ok', tone: 'ok' };
}
