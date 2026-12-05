import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useWatchPrefsStore } from '@/stores/watchPrefs';

/**
 * Switching monitor in place: the route component is reused when only
 * `$monitorId` changes (the cycle advancing, Next/Prev, a cycle pill), so
 * the page must let go of the old stream and start the new one without a
 * remount. This file runs the real `useHlsStream` under `useWatchPage`,
 * with hls.js mocked and MSW answering `/live/{id}/start`.
 */

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));
vi.mock('@/features/ptz/usePtz', () => ({
  usePtzCapabilities: () => ({ status: 'no-ptz', message: '' }),
}));
// WebRTC is never selected here; keep its manager out of the picture.
vi.mock('@/hooks/useWebRtcStream', () => ({
  useWebRtcStream: () => ({
    videoRef: { current: null }, state: 'idle', error: null,
    start: vi.fn(), stop: vi.fn(), pause: vi.fn(), hasAudio: false,
  }),
}));

vi.mock('hls.js', () => {
  const instances: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  function HlsCtor() {
    const inst = {
      loadSource: vi.fn(),
      attachMedia: vi.fn(),
      destroy: vi.fn(),
      startLoad: vi.fn(),
      stopLoad: vi.fn(),
      recoverMediaError: vi.fn(),
      swapAudioCodec: vi.fn(),
      on: vi.fn(),
    };
    instances.push(inst);
    return inst;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const H = HlsCtor as any;
  H.isSupported = () => true;
  H.DefaultConfig = { loader: class BaseLoader { load() {} abort() {} destroy() {} } };
  H.Events = { MANIFEST_PARSED: 'm', ERROR: 'e', FRAG_BUFFERED: 'f', LEVEL_LOADED: 'l' };
  H.ErrorDetails = { LEVEL_LOAD_ERROR: 'levelLoadError' };
  H.ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError', OTHER_ERROR: 'otherError' };
  return { default: HlsCtor, __instances: instances, __reset: () => { instances.length = 0; } };
});

import { useWatchPage } from './useWatchPage';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const hlsNs = (await import('hls.js')) as any;
const hlsInstances: Array<{ destroy: ReturnType<typeof vi.fn> }> = hlsNs.__instances;

const starts: number[] = [];
const monitorRow = (id: number) => ({
  id, name: `Cam ${id}`, capturing: 'Always', analysing: 'None', recording: 'None',
  width: 1920, height: 1080, orientation: 'ROTATE_0', type: 'Ffmpeg', enabled: 1,
});
const page = <T,>(items: T[]) => ({ items, total: items.length, per_page: 1000, current_page: 1, last_page: 1 });

const server = setupServer(
  http.post('/api/v3/live/:id/start', ({ params }) => {
    starts.push(Number(params.id));
    return HttpResponse.json({ session_id: `s-${String(params.id)}` });
  }),
  http.get('/api/v3/monitors/:id/actions', () => HttpResponse.json([])),
  http.get('/api/v3/monitors/:id', ({ params }) => HttpResponse.json(monitorRow(Number(params.id)))),
  http.get('/api/v3/monitors', () => HttpResponse.json(page([monitorRow(7), monitorRow(9)]))),
  http.patch('/api/v3/monitors/:id/alarm', ({ params }) => HttpResponse.json(monitorRow(Number(params.id)))),
  http.get('/api/v3/monitor-status/:id', ({ params }) => HttpResponse.json({ monitor_id: Number(params.id), status: 'Connected' })),
  http.get('/api/v3/monitor-status', () => HttpResponse.json(page([]))),
  http.get('/api/v3/configs', () => HttpResponse.json(page([]))),
  http.get('/api/v3/events', () => HttpResponse.json(page([]))),
);

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: true, media: query, onchange: null,
      addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
      dispatchEvent: () => false,
    }),
  });
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', user: null, isAuthenticated: true });
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  starts.length = 0;
  hlsNs.__reset();
  useWatchPrefsStore.setState(useWatchPrefsStore.getInitialState());
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return createElement(QueryClientProvider, { client }, children);
}

describe('useWatchPage — switching monitor in place', () => {
  it('drops the old HLS player and starts the new monitor', { timeout: 15_000 }, async () => {
    useWatchPrefsStore.setState({ player: 'hls' });
    const video = document.createElement('video');
    const { result, rerender } = renderHook(({ id }) => useWatchPage(id), {
      wrapper,
      initialProps: { id: 7 },
    });
    result.current.activeStream.videoRef.current = video;

    // Monitor 7 starts and gets a player; the session is still connecting.
    await waitFor(() => expect(starts).toEqual([7]));
    await waitFor(() => expect(hlsInstances).toHaveLength(1), { timeout: 4000 });
    expect(result.current.activeStream.state).toBe('connecting');

    rerender({ id: 9 });

    await waitFor(() => expect(starts).toEqual([7, 9]));
    expect(hlsInstances[0].destroy).toHaveBeenCalled();
    await waitFor(() => expect(result.current.monitor?.id).toBe(9));
  });

  it('clears a pause taken on the previous monitor', async () => {
    useWatchPrefsStore.setState({ player: 'hls' });
    const video = document.createElement('video');
    video.pause = vi.fn();
    const { result, rerender } = renderHook(({ id }) => useWatchPage(id), {
      wrapper,
      initialProps: { id: 7 },
    });
    result.current.activeStream.videoRef.current = video;
    await waitFor(() => expect(starts).toEqual([7]));
    await waitFor(() => expect(result.current.isActive).toBe(true));
    act(() => result.current.pauseStream());
    expect(result.current.isPaused).toBe(true);

    rerender({ id: 9 });

    expect(result.current.isPaused).toBe(false);
    await waitFor(() => expect(starts).toEqual([7, 9]));
  });
});
