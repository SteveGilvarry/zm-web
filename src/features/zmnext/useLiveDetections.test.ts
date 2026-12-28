import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ApiClientError, type ServerSentEvent } from '@/api/client';
import { BOXES_CLEAR_MS, useLiveDetections } from './useLiveDetections';

const { stream } = vi.hoisted(() => ({
  stream: { refuse: (() => {}) as (e: unknown) => void, emit: (() => {}) as (e: { event: string; data: string }) => void, signal: undefined as AbortSignal | undefined },
}));
vi.mock('@/api/zmnext', () => ({
  streamMonitorDetections: (_id: number, signal: AbortSignal, emit: (e: ServerSentEvent) => void) => {
    stream.emit = emit;
    stream.signal = signal;
    return new Promise<void>((_, reject) => { stream.refuse = reject; });
  },
}));

const person = { label: 'person', confidence: 0.9, x: 0.1, y: 0.2, w: 0.1, h: 0.3 };
const region = { x: 0.5, y: 0.5, w: 0.2, h: 0.2 };
const send = (event: string, boxes: unknown) => act(() => stream.emit({ event, data: JSON.stringify({ monitor_id: 1, kind: event, boxes }) }));
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('useLiveDetections', () => {
  it('keeps objects and motion apart, and clears each after its own silence', () => {
    const { result } = renderHook(() => useLiveDetections(1));
    expect(result.current).toEqual({ detection: [], motion: [] });
    send('detection', [person]);
    advance(BOXES_CLEAR_MS - 200);
    send('motion', [region]);
    expect(result.current).toEqual({ detection: [person], motion: [region] });
    advance(200);
    expect(result.current).toEqual({ detection: [], motion: [region] });
    advance(BOXES_CLEAR_MS);
    expect(result.current).toEqual({ detection: [], motion: [] });
  });

  it('a new report replaces the last and holds the boxes longer', () => {
    const { result } = renderHook(() => useLiveDetections(1));
    send('detection', [person]);
    advance(BOXES_CLEAR_MS - 1);
    const moved = { ...person, x: 0.2 };
    send('detection', [moved]);
    advance(BOXES_CLEAR_MS - 1);
    expect(result.current.detection).toEqual([moved]);
  });

  it('says when zm-api refuses them, until it sends some', async () => {
    const { result } = renderHook(() => useLiveDetections(1));
    await act(async () => { stream.refuse(new ApiClientError('live streaming is off', 503)); });
    expect(result.current).toEqual({ detection: [], motion: [], refused: true });
    send('detection', [person]);
    expect(result.current.refused).toBeFalsy();
  });

  it('ignores other events and broken data', () => {
    const { result } = renderHook(() => useLiveDetections(1));
    send('lagged', 3);
    act(() => stream.emit({ event: 'detection', data: '{' }));
    expect(result.current).toEqual({ detection: [], motion: [] });
  });

  it('closes the stream when the overlay goes away', () => {
    const { unmount } = renderHook(() => useLiveDetections(1));
    unmount();
    expect(stream.signal?.aborted).toBe(true);
  });
});

it('opens no stream while disabled', () => {
  stream.signal = undefined;
  renderHook(() => useLiveDetections(1, false));
  expect(stream.signal).toBeUndefined();
});
