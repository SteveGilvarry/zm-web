import { useEffect, useRef } from 'react';
import { ApiClientError, retryDelayForError, type ServerSentEvent } from '@/api/client';
import { useDocumentVisible } from './useDocumentVisible';

/**
 * First wait before reconnecting. It doubles up to the limit, and starts over
 * once a stream has stayed open that long.
 */
export const STREAM_RETRY_MS = 2_000;
export const STREAM_RETRY_MAX_MS = 60_000;

type OpenStream = (signal: AbortSignal, onEvent: (event: ServerSentEvent) => void) => Promise<void>;

/** A refusal that asking again will not change: no such route, no permission. */
function isRefused(error: unknown): boolean {
  return error instanceof ApiClientError
    && error.status >= 400 && error.status < 500 && error.status !== 429;
}

/**
 * Keep a server-sent event stream open while `enabled` and the tab is in
 * view. A dropped stream is reopened with a growing delay; a refused one is
 * left alone. A tab in the background closes its stream, because over HTTP/1.1 a browser
 * allows six connections to a server across all its tabs.
 *
 * `key` names what is being streamed: changing it closes the old stream.
 */
export function useEventStream(
  key: string,
  enabled: boolean,
  open: OpenStream,
  onEvent: (event: ServerSentEvent) => void,
): void {
  const visible = useDocumentVisible();
  const latest = useRef({ open, onEvent });
  useEffect(() => { latest.current = { open, onEvent }; });

  const active = enabled && visible;
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;

    const connect = async () => {
      const openedAt = Date.now();
      let wait: number | undefined;
      try {
        await latest.current.open(signal, (event) => latest.current.onEvent(event));
      } catch (error) {
        if (signal.aborted || isRefused(error)) return;
        if (error instanceof ApiClientError && error.status === 429) wait = retryDelayForError(failures, error);
      }
      if (signal.aborted) return;
      if (Date.now() - openedAt >= STREAM_RETRY_MAX_MS) failures = 0;
      wait ??= Math.min(STREAM_RETRY_MS * 2 ** failures, STREAM_RETRY_MAX_MS);
      failures += 1;
      timer = setTimeout(() => { void connect(); }, wait);
    };
    void connect();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, active]);
}
