import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import type { UserClaims } from '@/types';
import { useWatchPrefsStore } from '@/stores/watchPrefs';
import { useWatchPage } from './useWatchPage';
import { useMonitorEvents } from './useMonitorEvents';

/** The watch page with its events table mounted, as both skins render it. */
function useWatchWithEvents(id: number) {
  const page = useWatchPage(id);
  const table = useMonitorEvents(id, page.canViewEvents);
  return { ...page, events: table.events };
}

vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));

// Both stream hooks are always mounted; stub them with inert results whose
// start/stop we can observe.
const { webrtcStream, hlsStream } = vi.hoisted(() => {
  const mk = () => ({
    videoRef: { current: null as HTMLVideoElement | null },
    state: 'idle' as const,
    error: null,
    start: vi.fn(),
    stop: vi.fn(),
    pause: vi.fn(),
    hasAudio: false,
  });
  return { webrtcStream: mk(), hlsStream: mk() };
});
vi.mock('@/hooks/useWebRtcStream', () => ({ useWebRtcStream: () => webrtcStream }));
vi.mock('@/hooks/useHlsStream', () => ({ useHlsStream: () => hlsStream }));
vi.mock('@/features/ptz/usePtz', () => ({
  usePtzCapabilities: () => ({ status: 'no-ptz', message: 'Monitor 7 has no PTZ control configured' }),
}));

const server = setupServer();
beforeAll(() => {
  // jsdom has no matchMedia; the hook reads it for the wide-viewport flag.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }),
  });
  // A token with no perms claim reads as Edit everywhere, events included.
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', isAuthenticated: true,
    user: { iat: 0, exp: 0, user: 'admin' } as unknown as UserClaims,
  });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  live.value = {};
  configs.value = {};
  useWatchPrefsStore.setState(useWatchPrefsStore.getInitialState());
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

function makeWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

const monitor = {
  id: 7, name: 'Gate', capturing: 'Always', analysing: 'Always', recording: 'OnMotion',
  width: 1920, height: 1080, orientation: 'ROTATE_0', type: 'Ffmpeg', enabled: 1,
};

const alarmCalls: unknown[] = [];

/** What `GET /monitor-status/7` adds on top of the shared row (zm-api#139). */
const live: { value: Record<string, unknown> } = { value: {} };
const configs: { value: Record<string, string> } = { value: {} };
const eventFetches: { count: number } = { count: 0 };

function stubMonitor(overrides: Partial<typeof monitor> = {}) {
  alarmCalls.length = 0;
  eventFetches.count = 0;
  server.use(
    http.get('/api/v3/monitor-status/7', () => HttpResponse.json({
      monitor_id: 7, status: 'Connected', capture_fps: '12.50', analysis_fps: '1.00', capture_bandwidth: 2048, updated_on: 'x',
      ...live.value,
    })),
    http.get('/api/v3/monitors/7/actions', () => HttpResponse.json([])),
    http.get('/api/v3/configs', () => HttpResponse.json({
      items: Object.entries(configs.value).map(([name, value], i) => ({ id: i + 1, name, value })),
      total: 0, per_page: 1000, current_page: 1, last_page: 1,
    })),
    http.get('/api/v3/monitors/7', () => HttpResponse.json({ ...monitor, ...overrides })),
    http.get('/api/v3/monitor-status', () =>
      HttpResponse.json({
        items: [{ monitor_id: 7, status: 'Connected', capture_fps: '12.50', analysis_fps: '1.00', capture_bandwidth: 2048, updated_on: 'x' }],
        total: 1, per_page: 1000, current_page: 1, last_page: 1,
      }),
    ),
    http.patch('/api/v3/monitors/7/alarm', async ({ request }) => {
      const body = await request.json();
      alarmCalls.push(body);
      return HttpResponse.json({ ...monitor, ...overrides });
    }),
    http.get('/api/v3/events', () => {
      eventFetches.count += 1;
      return HttpResponse.json({
        items: [{ id: 101, name: 'Event-101', monitor_id: 7, start_date_time: '2026-08-21T01:00:00' }],
        total: 1, per_page: 5, current_page: 1, last_page: 1,
      });
    }),
    // The monitor list behind the page's prev/next navigation.
    http.get('/api/v3/monitors', () =>
      HttpResponse.json({
        items: [
          { ...monitor, id: 5, name: 'Drive' },
          { ...monitor, id: 7, name: 'Gate' },
          { ...monitor, id: 9, name: 'Yard' },
        ],
        total: 3, per_page: 1000, current_page: 1, last_page: 1,
      }),
    ),
  );
}

describe('useWatchPage', () => {
  it('loads the monitor, defaulting to WebRTC, and leaves the events to the table hook', async () => {
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    expect(result.current.monitorLoading).toBe(true);
    await waitFor(() => expect(result.current.monitor?.name).toBe('Gate'));
    await new Promise((r) => setTimeout(r, 50));
    expect(eventFetches.count).toBe(0);
    expect(result.current.protocol).toBe('webrtc');
    expect(result.current.activeStream).toBe(webrtcStream);
    expect(result.current.isActive).toBe(false);
    expect(result.current.isWide).toBe(true);
    expect(result.current.ptzState.status).toBe('no-ptz');
  });

  it('asks for no events and says so for a user without events:View', async () => {
    const saved = useAuthStore.getState().user;
    useAuthStore.setState({
      user: { iat: 0, exp: 0, user: 'noevents', perms: { stream: 'View', events: 'None', monitors: 'View' } } as unknown as UserClaims,
    });
    try {
      stubMonitor();
      const { result } = renderHook(() => useWatchWithEvents(7), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.monitor?.name).toBe('Gate'));
      expect(result.current.canViewEvents).toBe(false);
      expect(result.current.events).toEqual([]);
      await new Promise((r) => setTimeout(r, 50));
      expect(eventFetches.count).toBe(0);
    } finally {
      useAuthStore.setState({ user: saved });
    }
  });

  it('auto-starts the stream once a capturing monitor has loaded', async () => {
    stubMonitor();
    renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(webrtcStream.start).toHaveBeenCalledTimes(1));
    expect(hlsStream.start).not.toHaveBeenCalled();
  });

  it('starts the new monitor when the id changes in place, and resets per-monitor state', async () => {
    stubMonitor();
    server.use(
      http.get('/api/v3/monitors/9', () => HttpResponse.json({ ...monitor, id: 9, name: 'Yard' })),
      http.get('/api/v3/monitor-status/9', () => HttpResponse.json({ monitor_id: 9, status: 'Connected' })),
      http.get('/api/v3/monitors/9/actions', () => HttpResponse.json([])),
      http.patch('/api/v3/monitors/9/alarm', () => HttpResponse.json({ ...monitor, id: 9 })),
    );
    const { result, rerender } = renderHook(({ id }) => useWatchPage(id), {
      wrapper: makeWrapper(),
      initialProps: { id: 7 },
    });
    await waitFor(() => expect(webrtcStream.start).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.alarm.available).toBe(true));
    act(() => result.current.alarm.force());
    await waitFor(() => expect(result.current.alarm.forced).toBe(true));

    rerender({ id: 9 });

    // A forced alarm on 7 says nothing about 9.
    expect(result.current.alarm.forced).toBe(false);
    await waitFor(() => expect(result.current.monitor?.name).toBe('Yard'));
    await waitFor(() => expect(webrtcStream.start).toHaveBeenCalledTimes(2));
    // The protocol choice survives the switch.
    expect(result.current.protocol).toBe('webrtc');
  });

  it('does not auto-start when the monitor is not capturing', async () => {
    stubMonitor({ capturing: 'None' });
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());
    await new Promise((r) => setTimeout(r, 250));
    expect(webrtcStream.start).not.toHaveBeenCalled();
  });

  it('switches protocol and routes stop/start to the active stream', async () => {
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());

    act(() => result.current.stopStream());
    expect(webrtcStream.stop).toHaveBeenCalledTimes(1);

    act(() => result.current.changeProtocol('hls'));
    expect(result.current.protocol).toBe('hls');
    expect(result.current.activeStream).toBe(hlsStream);
    // Idle stream: switching does not call stop again.
    expect(webrtcStream.stop).toHaveBeenCalledTimes(1);

    act(() => result.current.startStream());
    expect(hlsStream.start).toHaveBeenCalled();
  });

  it('exposes runtime status from the shared /monitor-status poll', async () => {
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.runtime?.status).toBe('Connected'));
    expect(result.current.runtime?.captureFps).toBe(12.5);
  });

  it('reads no alarm state through the PATCH endpoint, then forces and cancels through it', async () => {
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.alarm.available).toBe(true));
    // The live state comes from GET /monitor-status/{id}; a PATCH to read it
    // answers 403 to a view-only grant.
    await new Promise((r) => setTimeout(r, 50));
    expect(alarmCalls).toEqual([]);
    expect(result.current.alarm.forced).toBe(false);

    act(() => result.current.alarm.force());
    await waitFor(() => expect(result.current.alarm.forced).toBe(true));
    expect(alarmCalls[0]).toEqual({ action: 'on', cause: 'API', score: 100 });

    act(() => result.current.alarm.cancel());
    await waitFor(() => expect(result.current.alarm.forced).toBe(false));
    expect(alarmCalls[1]).toEqual({ action: 'cancel' });
    expect(result.current.alarm.error).toBeNull();
  });

  it('surfaces an alarm failure instead of pretending it worked', async () => {
    stubMonitor();
    server.use(
      http.patch('/api/v3/monitors/7/alarm', async ({ request }) => {
        const body = (await request.json()) as { action: string };
        if (body.action === 'status') return HttpResponse.json(monitor);
        return HttpResponse.json({ error_message: 'shared memory unavailable' }, { status: 503 });
      }),
    );
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.alarm.available).toBe(true));
    act(() => result.current.alarm.force());
    await waitFor(() => expect(result.current.alarm.error).toBe('shared memory unavailable'));
    expect(result.current.alarm.forced).toBe(false);
  });

  it('offers no alarm control to a view-only grant and sends it no PATCH', async () => {
    const saved = useAuthStore.getState().user;
    useAuthStore.setState({
      user: { iat: 0, exp: 0, user: 'viewer', perms: { stream: 'View', events: 'View', monitors: 'View' } } as unknown as UserClaims,
    });
    try {
      stubMonitor();
      const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.monitor).toBeDefined());
      await new Promise((r) => setTimeout(r, 50));
      expect(alarmCalls).toEqual([]);
      expect(result.current.alarm.available).toBe(false);
    } finally {
      useAuthStore.setState({ user: saved });
    }
  });

  it('offers no alarm control on a WebSite monitor, which has no capture process', async () => {
    stubMonitor({ type: 'WebSite' });
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());
    expect(result.current.alarm.available).toBe(false);
  });

  it('does not probe the alarm endpoint for a monitor that is not capturing', async () => {
    stubMonitor({ capturing: 'None' });
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());
    await new Promise((r) => setTimeout(r, 50));
    expect(alarmCalls).toEqual([]);
    expect(result.current.alarm.available).toBe(false);
  });

  it('opens and closes the config editor', async () => {
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    expect(result.current.editorOpen).toBe(false);
    expect(result.current.editorOpenedHere).toBe(false);
    act(() => result.current.openEditor());
    expect(result.current.editorOpen).toBe(true);
    // Opened from the page, so the editor's Back has the watch page to return to.
    expect(result.current.editorOpenedHere).toBe(true);
    act(() => result.current.closeEditor());
    expect(result.current.editorOpen).toBe(false);
  });
  it('offers the neighbouring monitors in list order', async () => {
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.siblings).toHaveLength(3));
    expect(result.current.siblingIndex).toBe(1);
    expect(result.current.prevMonitorId).toBe(5);
    expect(result.current.nextMonitorId).toBe(9);
  });

  it('wraps at both ends, so stepping through a wall never dead-ends', async () => {
    stubMonitor({ id: 5 });
    server.use(http.get('/api/v3/monitors/5', () => HttpResponse.json({ ...monitor, id: 5, name: 'Drive' })));
    const { result } = renderHook(() => useWatchPage(5), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.siblingIndex).toBe(0));
    // First camera's Previous is the last one.
    expect(result.current.prevMonitorId).toBe(9);
    expect(result.current.nextMonitorId).toBe(7);
  });

  it('walks what legacy cycles: capturing, undeleted monitors, plus this one', async () => {
    stubMonitor();
    server.use(http.get('/api/v3/monitors', () => HttpResponse.json({
      items: [
        { ...monitor, id: 5, name: 'Drive' },
        { ...monitor, id: 6, name: 'Shed', capturing: 'None' },
        { ...monitor, id: 7, name: 'Gate' },
        { ...monitor, id: 8, name: 'Old', deleted: 1 },
        { ...monitor, id: 9, name: 'Yard' },
      ],
      total: 5, per_page: 1000, current_page: 1, last_page: 1,
    })));
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.siblings).toHaveLength(5));
    // The counter reads 2/3, not 3/5.
    expect(result.current.cycleMonitors.map((m) => m.id)).toEqual([5, 7, 9]);
    expect(result.current.siblingIndex).toBe(1);
    expect(result.current.prevMonitorId).toBe(5);
    expect(result.current.nextMonitorId).toBe(9);
  });

  it('offers no navigation when the monitor is the only one', async () => {
    stubMonitor();
    server.use(http.get('/api/v3/monitors', () =>
      HttpResponse.json({ items: [{ ...monitor }], total: 1, per_page: 1000, current_page: 1, last_page: 1 })));
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.siblings).toHaveLength(1));
    expect(result.current.prevMonitorId).toBeNull();
    expect(result.current.nextMonitorId).toBeNull();
  });
});

describe('useWatchPage — toggleFullscreen', () => {
  /** jsdom implements neither half of the Fullscreen API. */
  function stubFullscreen(element: Element | null) {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: element });
    const exit = vi.fn();
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
    return exit;
  }
  function fullscreenable<T extends HTMLElement>(el: T) {
    const request = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(el, 'requestFullscreen', { configurable: true, value: request });
    return request;
  }

  afterEach(() => {
    webrtcStream.videoRef.current = null;
  });

  it('fullscreens the content area, not the video container', async () => {
    stubFullscreen(null);
    stubMonitor();
    const content = document.createElement('div');
    const contentRequest = fullscreenable(content);

    const container = document.createElement('div');
    const containerRequest = fullscreenable(container);
    const video = document.createElement('video');
    container.appendChild(video);
    webrtcStream.videoRef.current = video;

    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());
    result.current.contentRef.current = content;

    act(() => result.current.toggleFullscreen());
    expect(contentRequest).toHaveBeenCalledTimes(1);
    // The video's parent is only the fallback; the PTZ panel and the events
    // table have to come along, so the content area wins.
    expect(containerRequest).not.toHaveBeenCalled();
  });

  it("falls back to the video's container when the content area is not mounted", async () => {
    stubFullscreen(null);
    stubMonitor();
    const container = document.createElement('div');
    const containerRequest = fullscreenable(container);
    const video = document.createElement('video');
    container.appendChild(video);
    webrtcStream.videoRef.current = video;

    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());
    result.current.contentRef.current = null;

    act(() => result.current.toggleFullscreen());
    expect(containerRequest).toHaveBeenCalledTimes(1);
  });

  it('exits instead of re-entering when something is already fullscreen', async () => {
    const content = document.createElement('div');
    const contentRequest = fullscreenable(content);
    const exit = stubFullscreen(content);
    stubMonitor();

    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());
    result.current.contentRef.current = content;

    act(() => result.current.toggleFullscreen());
    expect(exit).toHaveBeenCalledTimes(1);
    expect(contentRequest).not.toHaveBeenCalled();
  });
});

describe('useWatchPage — monitor list and preferences', () => {
  it('walks every page of the monitor list for prev/next', async () => {
    stubMonitor();
    server.use(
      http.get('/api/v3/monitors', ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get('page'));
        const items = page === 1
          ? [{ ...monitor, id: 5, name: 'Drive' }, { ...monitor, id: 7, name: 'Gate' }]
          : [{ ...monitor, id: 9, name: 'Yard' }];
        return HttpResponse.json({ items, total: 3, per_page: 2, current_page: page, last_page: 2 });
      }),
    );
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.siblings.map((m) => m.id)).toEqual([5, 7, 9]));
    expect(result.current.nextMonitorId).toBe(9);
    expect(result.current.prevMonitorId).toBe(5);
  });

  it('starts on the player picked last time, and a hand pick is remembered', async () => {
    useWatchPrefsStore.setState({ player: 'hls' });
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());
    expect(result.current.protocol).toBe('hls');
    act(() => result.current.changeProtocol('webrtc'));
    expect(useWatchPrefsStore.getState().player).toBe('webrtc');
    expect(result.current.playerPick).toBe('webrtc');
  });

  it('Auto drops the stored pick and plays WebRTC first', async () => {
    useWatchPrefsStore.setState({ player: 'hls' });
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.monitor).toBeDefined());
    act(() => result.current.changeProtocol('auto'));
    expect(useWatchPrefsStore.getState().player).toBeNull();
    expect(result.current.playerPick).toBeNull();
    expect(result.current.protocol).toBe('webrtc');
  });
});


describe('useWatchPage — live alarm state', () => {
  it('reads the shared-memory state and the bell from GET /monitor-status/7', async () => {
    live.value = { alarm_state: 'prealarm', alarms_disabled: false, analysing: true };
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('prealarm'));
    expect(result.current.liveAlarm.ready).toBe(true);
    expect(result.current.liveAlarm.greyed).toBe(false);
    expect(result.current.liveAlarm.alarmsDisabled).toBe(false);
  });

  it('is not ready while zmc reports nothing', async () => {
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.runtime?.status).toBe('Connected'));
    expect(result.current.liveAlarm.state).toBeNull();
    expect(result.current.liveAlarm.ready).toBe(false);
  });

  it('disables alarms from a lit bell and enables them from a greyed one', async () => {
    live.value = { alarm_state: 'idle', alarms_disabled: false, analysing: true };
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.liveAlarm.ready).toBe(true));
    live.value = { alarm_state: 'idle', alarms_disabled: true, analysing: true };
    act(() => result.current.liveAlarm.toggle());
    await waitFor(() => expect(alarmCalls).toContainEqual({ action: 'disable_alarms' }));
    // The status is asked again after the toggle, and the bell greys.
    await waitFor(() => expect(result.current.liveAlarm.greyed).toBe(true));
    act(() => result.current.liveAlarm.toggle());
    await waitFor(() => expect(alarmCalls).toContainEqual({ action: 'enable_alarms' }));
  });

  it('raises the window and refreshes the events on a new alarm when ZM_WEB_POPUP_ON_ALARM is on', async () => {
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
    configs.value = { ZM_WEB_POPUP_ON_ALARM: '1' };
    live.value = { alarm_state: 'idle', alarms_disabled: false, analysing: true };
    stubMonitor();
    const { result } = renderHook(() => useWatchWithEvents(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('idle'));
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    // Let the config table land before the alarm does.
    await new Promise((r) => setTimeout(r, 50));
    const before = eventFetches.count;
    expect(focus).not.toHaveBeenCalled();

    live.value = { alarm_state: 'alarm', alarms_disabled: false, analysing: true };
    act(() => result.current.liveAlarm.toggle()); // any refetch of the status will do
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('alarm'));
    await waitFor(() => expect(focus).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(eventFetches.count).toBeGreaterThan(before));

    // And the table is refreshed again when the alarm ends.
    const during = eventFetches.count;
    live.value = { alarm_state: 'idle', alarms_disabled: false, analysing: true };
    act(() => result.current.liveAlarm.toggle());
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('idle'));
    await waitFor(() => expect(eventFetches.count).toBeGreaterThan(during));
    expect(focus).toHaveBeenCalledTimes(1);
    focus.mockRestore();
  });

  it('leaves the window alone on an alarm with ZM_WEB_POPUP_ON_ALARM off', async () => {
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
    live.value = { alarm_state: 'alarm', alarms_disabled: false, analysing: true };
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('alarm'));
    expect(focus).not.toHaveBeenCalled();
    focus.mockRestore();
  });

  it('plays ZM_WEB_ALARM_SOUND once on a new alarm when ZM_WEB_SOUND_ON_ALARM is on', async () => {
    const played: string[] = [];
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    configs.value = { ZM_WEB_SOUND_ON_ALARM: '1', ZM_WEB_ALARM_SOUND: 'snap.ogg' };
    live.value = { alarm_state: 'idle', alarms_disabled: false, analysing: true };
    stubMonitor();
    const { result, unmount } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('idle'));
    await new Promise((r) => setTimeout(r, 50));
    expect(play).not.toHaveBeenCalled();

    live.value = { alarm_state: 'alarm', alarms_disabled: false, analysing: true };
    act(() => result.current.liveAlarm.toggle());
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    expect(new URL(played[0]).pathname).toBe('/api/v3/system/sounds/snap.ogg');

    // Alarm to Alert is the same alarm: no second sound (MonitorStream.js isAlarmed).
    live.value = { alarm_state: 'alert', alarms_disabled: false, analysing: true };
    act(() => result.current.liveAlarm.toggle());
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('alert'));
    live.value = { alarm_state: 'idle', alarms_disabled: false, analysing: true };
    act(() => result.current.liveAlarm.toggle());
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('idle'));
    expect(play).toHaveBeenCalledTimes(1);
    // Unmount while pause() is still stubbed: leaving the page cuts the sound.
    unmount();
    vi.restoreAllMocks();
  });

  it('plays nothing on an alarm when ZM_WEB_SOUND_ON_ALARM is off or ZM_WEB_ALARM_SOUND is empty', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    for (const value of [
      { ZM_WEB_SOUND_ON_ALARM: '0', ZM_WEB_ALARM_SOUND: 'snap.ogg' },
      { ZM_WEB_SOUND_ON_ALARM: '1', ZM_WEB_ALARM_SOUND: '' },
    ]) {
      configs.value = value;
      live.value = { alarm_state: 'idle', alarms_disabled: false, analysing: true };
      stubMonitor();
      const { result, unmount } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
      await waitFor(() => expect(result.current.liveAlarm.state).toBe('idle'));
      await new Promise((r) => setTimeout(r, 50));
      live.value = { alarm_state: 'alarm', alarms_disabled: false, analysing: true };
      act(() => result.current.liveAlarm.toggle());
      await waitFor(() => expect(result.current.liveAlarm.state).toBe('alarm'));
      unmount();
    }
    expect(play).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('flips Force Alarm to Cancel while the stream is in Alarm or Alert, whoever raised it', async () => {
    live.value = { alarm_state: 'alert', alarms_disabled: false, analysing: true };
    stubMonitor();
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('alert'));
    // MonitorStream.js:1474: the button offers Cancel in Alarm and Alert.
    expect(result.current.alarm.forced).toBe(true);
    live.value = { alarm_state: 'idle', alarms_disabled: false, analysing: true };
    act(() => result.current.liveAlarm.toggle());
    await waitFor(() => expect(result.current.liveAlarm.state).toBe('idle'));
    expect(result.current.alarm.forced).toBe(false);
  });
});

describe('useWatchPage — manual monitor actions', () => {
  it('lists the enabled Manual actions labelled with their target, and runs one', async () => {
    const runs: string[] = [];
    stubMonitor();
    server.use(
      http.get('/api/v3/monitors/7/actions', () => HttpResponse.json([
        { id: 2, monitor_id: 7, target_monitor_id: 9, action_type: 'AudioStop', trigger_on: 'Manual', label: null, enabled: true, sequence: 1 },
        { id: 1, monitor_id: 7, target_monitor_id: 9, action_type: 'IndicatorLightOff', trigger_on: 'Manual', label: '', enabled: true, sequence: 1 },
        { id: 3, monitor_id: 7, target_monitor_id: 404, action_type: 'LightOn', trigger_on: 'Manual', label: '', enabled: true, sequence: 0 },
      ])),
      http.post('/api/v3/monitors/7/actions/:aid/run', ({ params }) => {
        runs.push(String(params.aid));
        return HttpResponse.json({ success: true });
      }),
    );
    const { result } = renderHook(() => useWatchPage(7), { wrapper: makeWrapper() });
    // Same sequence: by id. A target that is not a known monitor is skipped.
    await waitFor(() => expect(result.current.monitorActions.actions).toEqual([
      { id: 1, label: 'Turn indicator off - Yard' },
      { id: 2, label: 'Stop sound - Yard' },
    ]));
    await act(() => result.current.monitorActions.run(2));
    expect(runs).toEqual(['2']);
  });
});
