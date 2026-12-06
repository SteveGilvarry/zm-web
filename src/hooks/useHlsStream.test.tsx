import { describe, expect, it, vi, beforeAll, afterEach, afterAll } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { useAuthStore } from '@/stores/auth';
import { noteRateLimited, resetRateLimitGate } from '@/api/client';

/**
 * useHlsStream wraps hls.js + the `/api/v3/live/{id}/start` lifecycle.
 *
 * Strategy:
 *  - Mock `hls.js` with a controllable mock instance whose `on()` captures
 *    event handlers we then invoke synchronously to simulate MANIFEST_PARSED
 *    / ERROR.
 *  - MSW serves `/api/v3/live/{id}/start` + `/stop` so `startLiveStream`
 *    resolves and the hook proceeds into the hls.js path.
 *  - We use real timers (MSW + fake timers don't compose) and rely on
 *    `waitFor` for the 2 s loadSource delay in the hook.
 */

// --- hls.js mock ------------------------------------------------------------
// All state lives inside the factory and is exposed back via a module-level
// `__instances` getter so vi.mock's hoisting can't break the reference.

vi.mock('hls.js', () => {
  type HlsEvent = string;
  type HlsHandler = (event: HlsEvent, data: unknown) => void;
  const instances: Array<{
    loadSource: ReturnType<typeof vi.fn>;
    attachMedia: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    startLoad: ReturnType<typeof vi.fn>;
    stopLoad: ReturnType<typeof vi.fn>;
    recoverMediaError: ReturnType<typeof vi.fn>;
    swapAudioCodec: ReturnType<typeof vi.fn>;
    on: (event: HlsEvent, cb: HlsHandler) => void;
    fire: (event: HlsEvent, data?: unknown) => void;
  }> = [];

  function HlsCtor() {
    const handlers = new Map<HlsEvent, HlsHandler>();
    const inst = {
      loadSource: vi.fn(),
      attachMedia: vi.fn(),
      destroy: vi.fn(),
      startLoad: vi.fn(),
      stopLoad: vi.fn(),
      recoverMediaError: vi.fn(),
      swapAudioCodec: vi.fn(),
      on: (event: HlsEvent, cb: HlsHandler) => { handlers.set(event, cb); },
      fire: (event: HlsEvent, data?: unknown) => {
        const cb = handlers.get(event);
        if (cb) cb(event, data);
      },
    };
    instances.push(inst);
    return inst;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HlsCtor as any).isSupported = () => true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HlsCtor as any).DefaultConfig = { loader: class BaseLoader { load() {} abort() {} destroy() {} } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HlsCtor as any).Events = {
    MANIFEST_PARSED: 'hlsManifestParsed',
    ERROR: 'hlsError',
    FRAG_BUFFERED: 'hlsFragBuffered',
    LEVEL_LOADED: 'hlsLevelLoaded',
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HlsCtor as any).ErrorDetails = { LEVEL_LOAD_ERROR: 'levelLoadError' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HlsCtor as any).ErrorTypes = {
    NETWORK_ERROR: 'networkError',
    MEDIA_ERROR: 'mediaError',
    OTHER_ERROR: 'otherError',
  };

  return {
    default: HlsCtor,
    __instances: instances,
    __reset: () => { instances.length = 0; },
  };
});

// Import the hook AFTER vi.mock so the mocked hls.js wins.
import { useHlsStream } from './useHlsStream';

// Pull __instances + __reset off the mocked module namespace.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const hlsModuleNs = (await import('hls.js')) as any;
const instances: Array<{
  loadSource: ReturnType<typeof vi.fn>;
  attachMedia: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  startLoad: ReturnType<typeof vi.fn>;
  stopLoad: ReturnType<typeof vi.fn>;
  recoverMediaError: ReturnType<typeof vi.fn>;
  swapAudioCodec: ReturnType<typeof vi.fn>;
  on: (event: string, cb: (event: string, data: unknown) => void) => void;
  fire: (event: string, data?: unknown) => void;
}> = hlsModuleNs.__instances;
const resetInstances: () => void = hlsModuleNs.__reset;

// --- MSW for the start/stop endpoints --------------------------------------

const server = setupServer(
  http.post('/api/v3/live/:id/start', () =>
    HttpResponse.json({ session_id: 'sess-1', hls_url: 'unused' }),
  ),
  http.delete('/api/v3/live/:id/stop', () => new HttpResponse(null, { status: 204 })),
);

beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', user: null, isAuthenticated: true,
  });
  server.listen({ onUnhandledFrame: 'warn' });
});

afterEach(() => {
  server.resetHandlers();
  resetInstances();
});

afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

// Attach a real <video> element with a stubbed .play() so the MANIFEST_PARSED
// handler in the hook doesn't crash on jsdom's missing HTMLMediaElement.play.
function attachVideo(ref: React.RefObject<HTMLVideoElement | null>) {
  const video = document.createElement('video');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (video as any).play = vi.fn(() => Promise.resolve());
  (ref as { current: HTMLVideoElement | null }).current = video;
}

describe('useHlsStream — initial state', () => {
  it('starts in state="idle" with a React ref and no error', () => {
    const { result } = renderHook(() => useHlsStream(1));
    expect(result.current.state).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.hasAudio).toBe(false);
    expect(result.current.videoRef).toBeDefined();
    expect('current' in result.current.videoRef).toBe(true);
    expect(typeof result.current.start).toBe('function');
    expect(typeof result.current.stop).toBe('function');
  });
});

describe('useHlsStream — start() lifecycle', () => {
  it('flips state to "connecting" synchronously when start() is called', async () => {
    const { result, unmount } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);
    act(() => { result.current.start(); });
    expect(result.current.state).toBe('connecting');
    // Drain the pending fetch so it can't leak an Hls instance into the next test.
    await waitFor(() => expect(instances.length).toBeGreaterThanOrEqual(1));
    unmount();
  });

  it('transitions to "connected" after MANIFEST_PARSED fires', async () => {
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);

    act(() => { result.current.start(); });

    // Wait for the hook to create THIS test's Hls instance (fetch resolves,
    // then `new Hls()` runs synchronously inside the .then). The 2 s
    // loadSource delay doesn't gate instance creation.
    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    const inst = instances[instances.length - 1];

    act(() => {
      inst.fire('hlsManifestParsed', { levels: [{ audioCodec: undefined }] });
    });
    expect(result.current.state).toBe('connected');
  });
});

describe('useHlsStream — /start answers 409', () => {
  it('connects anyway: a stream already running is the one we want', async () => {
    // Routine on a montage wall — no client ever sends DELETE /stop, so the
    // backend session outlives any one tile and re-requests get a Conflict.
    server.use(
      http.post('/api/v3/live/:id/start', () =>
        HttpResponse.json(
          { error_message: 'Live stream already exists for monitor 1' },
          { status: 409 },
        ),
      ),
    );
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);

    act(() => { result.current.start(); });

    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    const inst = instances[instances.length - 1];
    act(() => { inst.fire('hlsManifestParsed', { levels: [{ audioCodec: undefined }] }); });

    expect(result.current.state).toBe('connected');
    expect(result.current.error).toBeNull();
  });
});

describe('useHlsStream — stop() resets state to idle', () => {
  it('clears state to "idle" and destroys the hls instance', async () => {
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);

    act(() => { result.current.start(); });
    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    const inst = instances[instances.length - 1];
    act(() => {
      inst.fire('hlsManifestParsed', { levels: [] });
    });
    expect(result.current.state).toBe('connected');

    act(() => { result.current.stop(); });
    expect(result.current.state).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(inst.destroy).toHaveBeenCalled();
  });
});

describe('useHlsStream — the monitor changes under a mounted hook', () => {
  it('drops the old player and goes idle, so start() serves the new monitor', async () => {
    const before = instances.length;
    const { result, rerender } = renderHook(({ id }) => useHlsStream(id), { initialProps: { id: 1 } });
    attachVideo(result.current.videoRef);
    act(() => { result.current.start(); });
    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    const inst = instances[instances.length - 1];
    act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });
    expect(result.current.state).toBe('connected');

    rerender({ id: 2 });
    expect(inst.destroy).toHaveBeenCalled();
    expect(result.current.state).toBe('idle');

    act(() => { result.current.start(); });
    expect(result.current.state).toBe('connecting');
    await waitFor(() => expect(instances.length).toBeGreaterThan(before + 1));
  });
});

describe('useHlsStream — fatal errors surface as "failed"', () => {
  it('a fatal non-network/non-media ERROR sets state="failed" with an error message', async () => {
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);

    act(() => { result.current.start(); });
    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    const inst = instances[instances.length - 1];

    act(() => {
      inst.fire('hlsError', { fatal: true, type: 'otherError' });
    });
    expect(result.current.state).toBe('failed');
    expect(result.current.error).toBeTruthy();
  });

  it('a failed POST /start propagates to state="failed" with the error message', async () => {
    server.use(
      http.post('/api/v3/live/:id/start', () =>
        // 403 is not transient; a 500 or 429 would be retried instead.
        HttpResponse.json({ error: 'X', message: 'start failed' }, { status: 403 }),
      ),
    );

    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);

    act(() => { result.current.start(); });

    await waitFor(() => expect(result.current.state).toBe('failed'));
    expect(result.current.error).toBeTruthy();
  });
});

describe('useHlsStream — hasAudio detection', () => {
  it('sets hasAudio=true when any level reports an audioCodec', async () => {
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);

    act(() => { result.current.start(); });
    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    const inst = instances[instances.length - 1];

    act(() => {
      inst.fire('hlsManifestParsed', {
        levels: [{ audioCodec: 'mp4a.40.2' }, { audioCodec: undefined }],
      });
    });
    expect(result.current.hasAudio).toBe(true);
  });

  it('sets hasAudio=false when no level reports an audioCodec', async () => {
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);

    act(() => { result.current.start(); });
    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    const inst = instances[instances.length - 1];

    act(() => {
      inst.fire('hlsManifestParsed', {
        levels: [{ audioCodec: undefined }, { audioCodec: null }],
      });
    });
    expect(result.current.hasAudio).toBe(false);
  });
});

describe('useHlsStream — never stops the shared backend session', () => {
  it('stop() and unmount do not DELETE /live/{id}/stop', async () => {
    let stopHits = 0;
    server.use(
      http.delete('/api/v3/live/:id/stop', () => {
        stopHits += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const before = instances.length;
    const { result, unmount } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);
    act(() => { result.current.start(); });
    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    act(() => { result.current.stop(); });
    unmount();
    await new Promise((r) => setTimeout(r, 30));
    expect(stopHits).toBe(0);
  });
});

describe('useHlsStream — start() guard', () => {
  it('a second start() while connected does not build a second Hls', async () => {
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);
    act(() => { result.current.start(); });
    await waitFor(() => expect(instances.length).toBe(before + 1));
    act(() => { instances[instances.length - 1].fire('hlsManifestParsed', { levels: [] }); });
    act(() => { result.current.start(); });
    await new Promise((r) => setTimeout(r, 30));
    expect(instances.length).toBe(before + 1);
  });

  it('start() keeps one identity across state changes', async () => {
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(1));
    attachVideo(result.current.videoRef);
    const first = result.current.start;
    act(() => { result.current.start(); });
    await waitFor(() => expect(instances.length).toBeGreaterThan(before));
    expect(result.current.start).toBe(first);
  });
});

describe('useHlsStream — fatal network errors back off and give up', () => {
  it('retries with startLoad() up to the cap, then lands in failed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(1));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      const inst = instances[instances.length - 1];
      act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });

      for (let attempt = 1; attempt <= 5; attempt++) {
        act(() => { inst.fire('hlsError', { fatal: true, type: 'networkError' }); });
        expect(result.current.error).toContain(`(${attempt}/5)`);
        expect(result.current.state).toBe('connected');
        const delay = Math.min(1000 * 2 ** (attempt - 1), 16_000);
        expect(inst.startLoad).toHaveBeenCalledTimes(attempt - 1);
        await act(async () => { await vi.advanceTimersByTimeAsync(delay); });
        expect(inst.startLoad).toHaveBeenCalledTimes(attempt);
      }
      act(() => { inst.fire('hlsError', { fatal: true, type: 'networkError' }); });
      expect(result.current.state).toBe('failed');
      expect(result.current.error).toMatch(/gave up/);
      expect(inst.destroy).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useHlsStream — a reaped backend session is re-created on retry', () => {
  // zm-api reaps a live session 90 s after its last playlist fetch. From then
  // on live.m3u8 answers 404 until someone POSTs /start again, and hls.js
  // never retries a 4xx by itself. So every network retry must re-create the
  // session before it reloads, or a cell that lost its session polls a dead
  // playlist until it is remounted.
  it('POSTs /start again before startLoad() after a 404 on the playlist', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let starts = 0;
      server.use(http.post('/api/v3/live/:id/start', () => {
        starts += 1;
        return HttpResponse.json({ session_id: 'sess-2' });
      }));
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(7));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      const inst = instances[instances.length - 1];
      act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });
      expect(starts).toBe(1);

      act(() => {
        inst.fire('hlsError', { fatal: true, type: 'networkError', response: { code: 404 } });
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      await vi.waitFor(() => expect(inst.startLoad).toHaveBeenCalledTimes(1));
      expect(starts).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('still reloads when the re-created session answers 409', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let starts = 0;
      server.use(http.post('/api/v3/live/:id/start', () => {
        starts += 1;
        if (starts === 1) return HttpResponse.json({ session_id: 'sess-1' });
        return HttpResponse.json({ error: 'Live stream already exists' }, { status: 409 });
      }));
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(7));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      const inst = instances[instances.length - 1];
      act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });
      act(() => {
        inst.fire('hlsError', { fatal: true, type: 'networkError', response: { code: 404 } });
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      await vi.waitFor(() => expect(inst.startLoad).toHaveBeenCalledTimes(1));
      expect(starts).toBe(2);
      expect(result.current.state).toBe('connected');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useHlsStream — a retry waits out the shared rate-limit gate', () => {
  // The gated loader (src/streaming/gatedHlsLoader.ts) closes the API client's
  // 429 gate when hls.js is told to slow down. The hook's own retry must wait
  // for that gate too, not just its backoff, or it reloads into the penalty.
  it('does not reload until Retry-After has passed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      resetRateLimitGate();
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(8));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      const inst = instances[instances.length - 1];
      act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });

      noteRateLimited(6000);
      act(() => {
        inst.fire('hlsError', { fatal: true, type: 'networkError', response: { code: 429 } });
      });
      // The usual first backoff (1 s) must not reload yet.
      await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
      expect(inst.startLoad).not.toHaveBeenCalled();
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      await vi.waitFor(() => expect(inst.startLoad).toHaveBeenCalledTimes(1));
    } finally {
      resetRateLimitGate();
      vi.useRealTimers();
    }
  });
});

describe('useHlsStream — a 429 on the re-created session waits, it is not the end', () => {
  // The box's limiter can answer the retry's own POST /start with 429. The
  // retry waits out the gate and asks again without using up an attempt,
  // and never lands the cell in `failed`.
  it('schedules another attempt when POST /start answers 429', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      resetRateLimitGate();
      let starts = 0;
      server.use(http.post('/api/v3/live/:id/start', () => {
        starts += 1;
        if (starts === 2) return HttpResponse.json({ error: 'slow down' }, { status: 429, headers: { 'retry-after': '1' } });
        return HttpResponse.json({ session_id: 'sess' });
      }));
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(9));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      const inst = instances[instances.length - 1];
      act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });

      act(() => {
        inst.fire('hlsError', { fatal: true, type: 'networkError', response: { code: 404 } });
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      await vi.waitFor(() => expect(starts).toBe(2));
      // The 429 did not fail the cell, nor use up attempt 2 of 5.
      await vi.waitFor(() => expect(result.current.error).toContain('(1/5)'));
      expect(result.current.state).toBe('connected');
      expect(inst.startLoad).not.toHaveBeenCalled();
      // The wait is the gate's 1 s (plus its release spacing), then it starts again.
      await act(async () => { await vi.advanceTimersByTimeAsync(2100); });
      await vi.waitFor(() => expect(starts).toBe(3));
      await vi.waitFor(() => expect(inst.startLoad).toHaveBeenCalledTimes(1));
    } finally {
      resetRateLimitGate();
      vi.useRealTimers();
    }
  });
});

describe('useHlsStream — a 429 on the first POST /start is retried, not fatal', () => {
  // On a busy box the very first /start can be the request that trips the
  // limiter. That is the same transient the network retry handles, so the
  // hook must back off and start again rather than show the Retry button.
  it('backs off and POSTs /start again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      resetRateLimitGate();
      let starts = 0;
      server.use(http.post('/api/v3/live/:id/start', () => {
        starts += 1;
        if (starts === 1) return HttpResponse.json({ error: 'slow down' }, { status: 429, headers: { 'retry-after': '1' } });
        return HttpResponse.json({ session_id: 'sess' });
      }));
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(10));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(starts).toBe(1));
      expect(result.current.state).toBe('connecting');
      expect(result.current.error).toBeNull();
      await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
      await vi.waitFor(() => expect(starts).toBe(2));
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      expect(result.current.state).toBe('connecting');
    } finally {
      resetRateLimitGate();
      vi.useRealTimers();
    }
  });
});

describe('useHlsStream — the retry caption clears when the network is back', () => {
  // FRAG_BUFFERED is the signal for "really playing again", but a camera
  // with a long keyframe interval produces one fragment every 30 s, which
  // left "retrying" on screen for half a minute of good playback. A playlist
  // that loads is enough to say the network error is over.
  it('clears the error on LEVEL_LOADED but keeps the attempt count', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(11));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      const inst = instances[instances.length - 1];
      act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });
      act(() => { inst.fire('hlsError', { fatal: true, type: 'networkError', response: { code: 404 } }); });
      expect(result.current.error).toContain('(1/5)');
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      await vi.waitFor(() => expect(inst.startLoad).toHaveBeenCalledTimes(1));

      act(() => { inst.fire('hlsLevelLoaded', {}); });
      expect(result.current.error).toBeNull();
      // Not a full reset: the next failure is attempt 2, until a fragment buffers.
      act(() => { inst.fire('hlsError', { fatal: true, type: 'networkError', response: { code: 404 } }); });
      expect(result.current.error).toContain('(2/5)');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useHlsStream — a 404 or 429 playlist goes to the retry path at once', () => {
  // hls.js keeps reloading a single-variant live playlist on any status
  // until its own retry count runs out, because there is no other level to
  // switch to. A 404 means zm-api reaped the session and a 429 means stop
  // asking, so neither is worth that minute of polling: stop loading and
  // let the hook's retry re-create the session behind the gate.
  it.each([404, 429])('treats a non-fatal level load error with %i as a network retry', async (code) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      resetRateLimitGate();
      let starts = 0;
      server.use(http.post('/api/v3/live/:id/start', () => { starts += 1; return HttpResponse.json({ session_id: 's' }); }));
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(12));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      const inst = instances[instances.length - 1];
      act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });

      act(() => {
        inst.fire('hlsError', { fatal: false, type: 'networkError', details: 'levelLoadError', response: { code } });
      });
      expect(inst.stopLoad).toHaveBeenCalledTimes(1);
      // A reaped session is a counted retry; a 429 only waits.
      if (code === 404) expect(result.current.error).toContain('(1/5)');
      else expect(result.current.error).toBeNull();
      expect(result.current.state).toBe('connected');
      await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
      await vi.waitFor(() => expect(starts).toBe(2));
      await vi.waitFor(() => expect(inst.startLoad).toHaveBeenCalledTimes(1));
    } finally {
      resetRateLimitGate();
      vi.useRealTimers();
    }
  });

  it('leaves other non-fatal errors to hls.js', async () => {
    const before = instances.length;
    const { result } = renderHook(() => useHlsStream(13));
    attachVideo(result.current.videoRef);
    act(() => { result.current.start(); });
    await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
    const inst = instances[instances.length - 1];
    act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });
    act(() => {
      inst.fire('hlsError', { fatal: false, type: 'networkError', details: 'levelEmptyError', response: { code: 200 } });
    });
    expect(inst.stopLoad).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });
});

describe('useHlsStream — a /start the server keeps refusing', () => {
  // Legacy MonitorStream gives a player two tries, then shows its fatal
  // error. Five backed-off retries (31 s) left the stage on "Loading".
  it.each([
    ['a 500 with a message', () => HttpResponse.json({ error_message: 'Monitor 3 is not capturing' }, { status: 500 }), 'Monitor 3 is not capturing'],
    ['an unreachable server', () => HttpResponse.error(), 'Cannot reach the server.'],
  ])('fails after three attempts on %s, with the server message', async (_label, reply, message) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      resetRateLimitGate();
      let starts = 0;
      server.use(http.post('/api/v3/live/:id/start', () => { starts += 1; return reply(); }));
      const { result } = renderHook(() => useHlsStream(21));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(starts).toBe(1));
      await vi.waitFor(() => expect(result.current.error).toContain('(1/2)'));
      expect(result.current.state).toBe('connecting');
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      await vi.waitFor(() => expect(starts).toBe(2));
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      await vi.waitFor(() => expect(starts).toBe(3));
      await vi.waitFor(() => expect(result.current.state).toBe('failed'));
      expect(result.current.error).toBe(message);
      // Nothing is left scheduled.
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(starts).toBe(3);
    } finally {
      resetRateLimitGate();
      vi.useRealTimers();
    }
  });

  it('a later start() tries again with a fresh budget', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let starts = 0;
      server.use(http.post('/api/v3/live/:id/start', () => { starts += 1; return HttpResponse.error(); }));
      const { result } = renderHook(() => useHlsStream(22));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      await vi.waitFor(() => expect(result.current.state).toBe('failed'));
      expect(starts).toBe(3);
      act(() => { result.current.start(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      await vi.waitFor(() => expect(starts).toBe(6));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useHlsStream — a 429 is never fatal', () => {
  it('keeps asking behind the gate while /start answers 429, then plays', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      resetRateLimitGate();
      let starts = 0;
      server.use(http.post('/api/v3/live/:id/start', () => {
        starts += 1;
        if (starts <= 8) return HttpResponse.json({ error: 'slow down' }, { status: 429, headers: { 'retry-after': '1' } });
        return HttpResponse.json({ session_id: 's' });
      }));
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(23));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      for (let i = 0; i < 12 && starts < 9; i++) {
        await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
        expect(result.current.state).toBe('connecting');
      }
      await vi.waitFor(() => expect(starts).toBe(9));
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      expect(result.current.state).toBe('connecting');
    } finally {
      resetRateLimitGate();
      vi.useRealTimers();
    }
  });

  it('a playlist that keeps answering 429 does not use up the network retries', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      resetRateLimitGate();
      const before = instances.length;
      const { result } = renderHook(() => useHlsStream(24));
      attachVideo(result.current.videoRef);
      act(() => { result.current.start(); });
      await vi.waitFor(() => expect(instances.length).toBeGreaterThan(before));
      const inst = instances[instances.length - 1];
      act(() => { inst.fire('hlsManifestParsed', { levels: [] }); });
      for (let i = 0; i < 8; i++) {
        act(() => { inst.fire('hlsError', { fatal: true, type: 'networkError', response: { code: 429 } }); });
        await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
        expect(result.current.state).toBe('connected');
      }
      // A real network failure still starts the count at 1.
      act(() => { inst.fire('hlsError', { fatal: true, type: 'networkError' }); });
      expect(result.current.error).toContain('(1/5)');
    } finally {
      resetRateLimitGate();
      vi.useRealTimers();
    }
  });
});
