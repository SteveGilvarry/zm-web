import { useCallback, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getZmNextStatus, streamMonitorEvents, type WorkerLiveStatus, type ZmNextStatus } from '@/api/zmnext';
import { useEventStream } from '@/hooks/useEventStream';
import type { ServerSentEvent } from '@/api/client';
import type { Monitor } from '@/types';
import { usesZmNext } from './engine';
import { workerHealth, type WorkerHealth } from './workerHealth';

/** The stream reports what the worker says; this catches a process that never spoke. */
export const ZMNEXT_STATUS_POLL_MS = 30_000;
/** A failing camera sends several changes at once; one read covers them. */
const REFETCH_DELAY_MS = 500;

export interface ZmNextStatusState {
  /** The monitor runs on zm-next. False means: show nothing. */
  active: boolean;
  /** Undefined while loading, or when it could not be read. */
  health: WorkerHealth | undefined;
  isError: boolean;
  refetch: () => void;
}

/**
 * The zm-next worker behind a monitor, kept current by zm-api's status
 * stream. For a monitor that is not on zm-next it asks for nothing.
 */
export function useZmNextStatus(monitor: Monitor | undefined): ZmNextStatusState {
  const active = usesZmNext(monitor);
  const id = monitor?.id ?? 0;
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['zmnext', id],
    queryFn: () => getZmNextStatus(id),
    enabled: active,
    refetchInterval: ZMNEXT_STATUS_POLL_MS,
  });

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, [id]);

  const onEvent = useCallback((event: ServerSentEvent) => {
    const key = ['zmnext', id];
    if (event.event === 'status') {
      // The whole of `live`, sent on connecting: no need to ask again.
      try {
        const live = JSON.parse(event.data) as WorkerLiveStatus;
        qc.setQueryData<ZmNextStatus>(key, (old) => (old ? { ...old, live } : old));
      } catch { /* the poll has it */ }
      return;
    }
    timer.current ??= setTimeout(() => {
      timer.current = null;
      void qc.invalidateQueries({ queryKey: key });
    }, REFETCH_DELAY_MS);
  }, [qc, id]);

  useEventStream(`monitor-events-${id}`, active, (signal, emit) => streamMonitorEvents(id, signal, emit), onEvent);

  const { refetch } = q;
  return {
    active,
    health: active && q.data ? workerHealth(q.data) : undefined,
    isError: q.isError,
    refetch: () => { void refetch(); },
  };
}
