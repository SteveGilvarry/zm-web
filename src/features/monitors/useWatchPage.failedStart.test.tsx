import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useWatchPrefsStore } from '@/stores/watchPrefs';

/**
 * Row 21 (watch): with `/live/{id}/start` failing, the page used to sit on
 * "Loading" for about a minute, because WebRTC spent five backed-off
 * retries (31 s) before the page fell back to HLS, which spent five more.
 * This file runs the real WebRTC manager and the real HLS hook under
 * `useWatchPage`, with hls.js mocked and MSW answering `/start`.
 */
vi.mock('@tanstack/react-router', () => ({ useSearch: () => ({}), useNavigate: () => vi.fn() }));
vi.mock('@/features/ptz/usePtz', () => ({ usePtzCapabilities: () => ({ status: 'no-ptz', message: '' }) }));
vi.mock('hls.js', () => {
  function HlsCtor() {
    return { loadSource: vi.fn(), attachMedia: vi.fn(), destroy: vi.fn(), startLoad: vi.fn(), stopLoad: vi.fn(), on: vi.fn() };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const H = HlsCtor as any;
  H.isSupported = () => true;
  H.DefaultConfig = { loader: class { load() {} abort() {} destroy() {} } };
  H.Events = { MANIFEST_PARSED: 'm', ERROR: 'e', FRAG_BUFFERED: 'f', LEVEL_LOADED: 'l' };
  H.ErrorDetails = { LEVEL_LOAD_ERROR: 'levelLoadError' };
  H.ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError', OTHER_ERROR: 'otherError' };
  return { default: HlsCtor };
});
import { useWatchPage } from './useWatchPage';
import { webrtcManager } from '@/streaming/webrtcManager';

const starts: string[] = [];
let startOk = false;
const monitorRow = { id: 7, name: 'Cam', capturing: 'Always', analysing: 'None', recording: 'None', width: 1920, height: 1080, orientation: 'ROTATE_0', type: 'Ffmpeg', enabled: 1 };
const page = <T,>(items: T[]) => ({ items, total: items.length, per_page: 1000, current_page: 1, last_page: 1 });
const server = setupServer(
  http.post('/api/v3/live/:id/start', async ({ request }) => {
    starts.push(JSON.stringify(await request.json()));
    return startOk ? HttpResponse.json({ monitor_id: 7, status: 'started' }) : HttpResponse.error();
  }),
  http.get('/api/v3/me', () => HttpResponse.json({ user: 'admin' })),
  http.get('/api/v3/monitors/:id/actions', () => HttpResponse.json([])),
  http.get('/api/v3/monitors/:id', () => HttpResponse.json(monitorRow)),
  http.get('/api/v3/monitors', () => HttpResponse.json(page([monitorRow]))),
  http.get('/api/v3/monitor-status/:id', () => HttpResponse.json({ monitor_id: 7, status: 'Connected' })),
  http.get('/api/v3/monitor-status', () => HttpResponse.json(page([]))),
  http.get('/api/v3/configs', () => HttpResponse.json(page([]))),
  http.get('/api/v3/events', () => HttpResponse.json(page([]))),
  http.patch('/api/v3/monitors/:id/alarm', () => HttpResponse.json({})),
);
beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', { writable: true, value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) });
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', user: null, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { webrtcManager.stopHard(7); server.resetHandlers(); starts.length = 0; startOk = false; vi.useRealTimers(); useWatchPrefsStore.setState(useWatchPrefsStore.getInitialState()); });
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return createElement(QueryClientProvider, { client }, children);
}

const WEBRTC = JSON.stringify({ enable_webrtc: true });
const HLS = JSON.stringify({ enable_hls: true });

async function tick(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

describe('useWatchPage — a live start that fails', () => {
  it('tries WebRTC three times, then HLS three times, then fails with the message', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const { result, unmount } = renderHook(() => useWatchPage(7), { wrapper });
    result.current.activeStream.videoRef.current = document.createElement('video');

    // Auto-start (150 ms), WebRTC attempts at 0, 1 s and 3 s, fallback,
    // HLS attempts 1 s and 2 s apart: the error is up inside ten seconds.
    for (let s = 0; s < 10 && result.current.activeStream.state !== 'failed'; s++) await tick(1000);
    // The first pass may catch WebRTC's own failed state; let the fallback run.
    for (let s = 0; s < 10 && !(result.current.protocol === 'hls' && result.current.activeStream.state === 'failed'); s++) await tick(1000);

    expect(result.current.protocol).toBe('hls');
    expect(result.current.fellBackToHls).toBe(true);
    expect(result.current.activeStream.state).toBe('failed');
    expect(result.current.activeStream.error).toBe('Cannot reach the server.');
    expect(starts).toEqual([WEBRTC, WEBRTC, WEBRTC, HLS, HLS, HLS]);

    // Nothing keeps trying behind the error.
    await tick(120_000);
    expect(starts).toHaveLength(6);
    unmount();
  });

  it('Retry starts again from WebRTC, which now plays', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const { result, unmount } = renderHook(() => useWatchPage(7), { wrapper });
    result.current.activeStream.videoRef.current = document.createElement('video');
    for (let s = 0; s < 20 && !(result.current.protocol === 'hls' && result.current.activeStream.state === 'failed'); s++) await tick(1000);
    expect(result.current.activeStream.state).toBe('failed');

    startOk = true;
    starts.length = 0;
    act(() => result.current.retry());
    await tick(1000);

    expect(result.current.protocol).toBe('webrtc');
    expect(result.current.fellBackToHls).toBe(false);
    expect(starts).toEqual([WEBRTC]);
    expect(result.current.activeStream.state).not.toBe('failed');
    unmount();
  });

  it('picking WebRTC by hand right after a fallback tries WebRTC, not the old failure', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const { result, unmount } = renderHook(() => useWatchPage(7), { wrapper });
    result.current.activeStream.videoRef.current = document.createElement('video');
    // Stop as soon as the page has fallen back: the failed WebRTC session
    // is still inside the manager's grace period.
    for (let s = 0; s < 40 && !result.current.fellBackToHls; s++) await tick(250);
    expect(result.current.protocol).toBe('hls');
    // Let the HLS player's own auto-start run, as it has by the time anyone clicks.
    await tick(500);

    startOk = true;
    starts.length = 0;
    act(() => result.current.changeProtocol('webrtc'));
    await tick(1000);

    expect(result.current.protocol).toBe('webrtc');
    expect(result.current.fellBackToHls).toBe(false);
    expect(starts).toContain(WEBRTC);
    unmount();
  });

  it('Retry on a player that never fell back restarts that player, and unmount cancels a pending restart', async () => {
    useWatchPrefsStore.setState({ player: 'hls' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const { result, unmount } = renderHook(() => useWatchPage(7), { wrapper });
    result.current.activeStream.videoRef.current = document.createElement('video');
    for (let s = 0; s < 10 && result.current.activeStream.state !== 'failed'; s++) await tick(1000);
    expect(starts).toEqual([HLS, HLS, HLS]);

    act(() => result.current.retry());
    await tick(300);
    expect(result.current.protocol).toBe('hls');
    expect(starts).toHaveLength(4);

    // A Retry pressed just before leaving the page does nothing afterwards.
    for (let s = 0; s < 10 && result.current.activeStream.state !== 'failed'; s++) await tick(1000);
    act(() => result.current.retry());
    unmount();
    await tick(5000);
    expect(starts).toHaveLength(6);
  });
});
