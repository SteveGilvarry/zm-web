import { describe, expect, it } from 'vitest';
import type { ZmNextStatus } from '@/api/zmnext';
import { workerHealth } from './workerHealth';

function status(over: Partial<ZmNextStatus> = {}): ZmNextStatus {
  return {
    monitor_id: 1,
    use_zmnext: true,
    supervised: true,
    worker: { id: 'zmnext_1', name: 'zm-core -m 1', state: 'running', restart_count: 0 },
    live: { state: 'running', zm_next_version: '0.4.0', streams: {}, degraded: {} },
    ...over,
  };
}
const worker = (state: string, over = {}) => ({ id: 'zmnext_1', name: 'zm-core', state, restart_count: 0, ...over });
const live = (state: string | null, over = {}) => ({ state, streams: {}, degraded: {}, ...over });

describe('workerHealth', () => {
  it('reads a healthy worker as running with nothing to report', () => {
    expect(workerHealth(status())).toEqual({
      state: 'running', reason: null, streams: [], degraded: [], restarts: 0, version: '0.4.0',
    });
  });

  it.each([
    ['starting', 'starting'],
    ['restarting', 'starting'],
    ['stopping', 'stopping'],
    ['stopped', 'stopped'],
    ['failed', 'stopped'],
  ])('process %s is %s', (process, expected) => {
    expect(workerHealth(status({ worker: worker(process), live: null })).state).toBe(expected);
  });

  it('a worker never started is stopped', () => {
    expect(workerHealth(status({ worker: null, live: null })).state).toBe('stopped');
  });

  it.each([
    ['configuring', 'starting'],
    ['unconfigured', 'starting'],
    ['stopping', 'stopping'],
    ['failed', 'failed'],
    [null, 'running'],
  ])('a running process whose pipeline says %s is %s', (pipeline, expected) => {
    expect(workerHealth(status({ live: live(pipeline) })).state).toBe(expected);
  });

  it('leaves out the code a worker gives for a state that is no fault', () => {
    expect(workerHealth(status({ live: live('unconfigured', { reason: 'command_line' }) })).reason).toBeNull();
    expect(workerHealth(status({ live: live('running', { reason: 'configured' }) })).reason).toBeNull();
  });

  it('says why the pipeline would not start in a process that stayed up', () => {
    expect(workerHealth(status({ live: live('failed', { reason: 'no recorder started' }) })))
      .toMatchObject({ state: 'failed', reason: 'no recorder started' });
  });

  it('says why zm-api gave up, and drops what the dead worker said last', () => {
    const health = workerHealth(status({
      worker: worker('failed', { failure_reason: 'exited 5 times in 60 s', restart_count: 5 }),
      live: live('running', {
        streams: { 0: { state: 'auth_failed', since_ms: 1 } },
        degraded: { 'zm-infer': 'detections_dropped' },
      }),
    }));
    expect(health).toMatchObject({
      state: 'gaveUp', reason: 'exited 5 times in 60 s', restarts: 5, streams: [], degraded: [],
    });
  });

  it('a server whose daemons zm-api does not control runs no worker', () => {
    expect(workerHealth(status({ supervised: false, worker: null, live: null })).state).toBe('unsupervised');
  });

  it('lists failed streams and missing parts', () => {
    const health = workerHealth(status({
      live: live('running', {
        streams: { 0: { state: 'connection_failed', error: 'timeout', attempt: 3, since_ms: 1 } },
        degraded: { 'zm-infer': 'detections_dropped' },
      }),
    }));
    expect(health.streams).toEqual([{ id: '0', state: 'connection_failed', error: 'timeout', attempt: 3, since_ms: 1 }]);
    expect(health.degraded).toEqual([{ component: 'zm-infer', effect: 'detections_dropped' }]);
  });
});
