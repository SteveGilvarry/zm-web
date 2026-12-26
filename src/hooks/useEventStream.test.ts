import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ApiClientError, type ServerSentEvent } from '@/api/client';
import { STREAM_RETRY_MAX_MS, STREAM_RETRY_MS, useEventStream } from './useEventStream';

interface Opened {
  signal: AbortSignal;
  emit: (event: ServerSentEvent) => void;
  end: () => void;
  fail: (error: unknown) => void;
}

let opened: Opened[];
const open = (signal: AbortSignal, emit: (event: ServerSentEvent) => void) =>
  new Promise<void>((resolve, reject) => { opened.push({ signal, emit, end: resolve, fail: reject }); });
const last = () => opened[opened.length - 1];
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => { opened = []; vi.useFakeTimers(); });
afterEach(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  vi.useRealTimers();
});

describe('useEventStream', () => {
  it('opens nothing while disabled', async () => {
    renderHook(() => useEventStream('a', false, open, () => {}));
    await advance(STREAM_RETRY_MAX_MS);
    expect(opened).toHaveLength(0);
  });

  it('passes events on and closes on unmount', () => {
    const onEvent = vi.fn();
    const { unmount } = renderHook(() => useEventStream('a', true, open, onEvent));
    last().emit({ event: 'status', data: '{}' });
    expect(onEvent).toHaveBeenCalledWith({ event: 'status', data: '{}' });
    unmount();
    expect(last().signal.aborted).toBe(true);
  });

  it('reopens a dropped stream, waiting longer each time', async () => {
    renderHook(() => useEventStream('a', true, open, () => {}));
    last().end();
    await advance(STREAM_RETRY_MS - 1);
    expect(opened).toHaveLength(1);
    await advance(1);
    expect(opened).toHaveLength(2);

    last().fail(new ApiClientError('down', 0));
    await advance(STREAM_RETRY_MS * 2 - 1);
    expect(opened).toHaveLength(2);
    await advance(1);
    expect(opened).toHaveLength(3);
  });

  it('starts the wait over after a stream that stayed open', async () => {
    renderHook(() => useEventStream('a', true, open, () => {}));
    last().end();
    await advance(STREAM_RETRY_MS);
    await advance(STREAM_RETRY_MAX_MS);
    last().end();
    await advance(STREAM_RETRY_MS);
    expect(opened).toHaveLength(3);
  });

  it.each([401, 403, 404])('leaves a stream refused with %i alone', async (status) => {
    renderHook(() => useEventStream('a', true, open, () => {}));
    last().fail(new ApiClientError('no', status));
    await advance(STREAM_RETRY_MAX_MS * 2);
    expect(opened).toHaveLength(1);
  });

  it('tries again after a 429', async () => {
    renderHook(() => useEventStream('a', true, open, () => {}));
    last().fail(new ApiClientError('slow down', 429));
    await advance(STREAM_RETRY_MAX_MS);
    expect(opened.length).toBeGreaterThan(1);
  });

  it('closes in a background tab and reopens on return', async () => {
    renderHook(() => useEventStream('a', true, open, () => {}));
    act(() => setVisibility('hidden'));
    await advance(10_000);
    expect(opened[0].signal.aborted).toBe(true);
    await advance(STREAM_RETRY_MAX_MS);
    expect(opened).toHaveLength(1);
    act(() => setVisibility('visible'));
    expect(opened).toHaveLength(2);
  });

  it('switches streams with the key', () => {
    const { rerender } = renderHook(({ id }) => useEventStream(id, true, open, () => {}), { initialProps: { id: 'a' } });
    rerender({ id: 'b' });
    expect(opened).toHaveLength(2);
    expect(opened[0].signal.aborted).toBe(true);
    expect(opened[1].signal.aborted).toBe(false);
  });
});
