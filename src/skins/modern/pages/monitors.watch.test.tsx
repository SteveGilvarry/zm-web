/**
 * Watch — modern skin (`/monitors/$monitorId`), through the real router.
 *
 * This is the biggest page in the skin and the one that fans out the most:
 * the stage and its overlays, the mode/protocol controls, the PTZ surface,
 * the zone editor, the recent-events rail and the full monitor editor all
 * hang off one route. Everything below is driven by URL, and every write is
 * asserted as an outgoing request (method, path, JSON body).
 *
 * The two stream hooks are replaced with fakes: the real ones own a shared
 * WebRTC session and an hls.js instance, neither of which jsdom can drive,
 * and both already have their own tests. The fakes let a test pin the
 * connection state so the connecting / live / failed overlays are reachable.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { delay } from 'msw/utils/delay';

import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { configListHandler } from '@/test/msw/handlers';
import { makeEvent, makeMonitor, makePtzCapabilities } from '@/test/fixtures';
import { useToastStore } from '@/components/common/toastStore';
import { useWatchPrefsStore } from '@/stores/watchPrefs';
import { useMonitorFilterStore } from '@/stores/monitorFilter';
import { watchUnreadBodies } from '@/test/unreadBodies';
import type { StreamConnectionState } from '@/types';

const { streamCalls, stream } = vi.hoisted(() => ({
  streamCalls: [] as string[],
  stream: { state: 'idle' as StreamConnectionState, error: null as string | null, hasAudio: false },
}));

function fakeStream(kind: 'webrtc' | 'hls') {
  const videoRef = { current: null as HTMLVideoElement | null };
  return () => ({
    videoRef,
    state: stream.state,
    error: stream.error,
    hasAudio: stream.hasAudio,
    start: () => streamCalls.push(`${kind}:start`),
    stop: () => streamCalls.push(`${kind}:stop`),
    pause: () => streamCalls.push(`${kind}:pause`),
  });
}
vi.mock('@/hooks/useWebRtcStream', () => ({ useWebRtcStream: fakeStream('webrtc') }));
vi.mock('@/hooks/useHlsStream', () => ({ useHlsStream: fakeStream('hls') }));

setupMockServer();

beforeEach(() => {
  streamCalls.length = 0;
  stream.state = 'idle';
  stream.error = null;
  stream.hasAudio = false;
  // jsdom implements neither, and the stage mounts a <video> on every render.
  HTMLMediaElement.prototype.load = () => {};
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLElement.prototype.setPointerCapture ??= function () {};
  HTMLElement.prototype.releasePointerCapture ??= function () {};
});

// Toasts live in a module-level store the shell renders as role="alert",
// so an error raised by one test would otherwise be found by the next.
afterEach(() => {
  useToastStore.getState().clear();
  useWatchPrefsStore.setState(useWatchPrefsStore.getInitialState());
  useMonitorFilterStore.getState().reset();
});

/** The page is a lazy chunk; the header <h1> is the first thing it names. */
async function findWatch(name: string) {
  return screen.findByRole('heading', { name, level: 1 }, { timeout: 5_000 });
}

/**
 * A capturing monitor auto-starts its stream ~150 ms after the record lands.
 * Tests that count transport calls wait that out first, otherwise the timer
 * lands in the middle of their assertion.
 */
async function settleAutoStart() {
  await waitFor(() => expect(streamCalls).toContain('webrtc:start'), { timeout: 3_000 });
  streamCalls.length = 0;
}

describe('modern Watch page', () => {
  it('renders the stage, info cards and side panels for a monitor', async () => {
    const { router } = renderRoute('/monitors/1');

    await findWatch('Front Door');
    expect(router.state.location.pathname).toBe('/monitors/1');
    expect(router.state.location.search).toEqual({});

    // Breadcrumb back to the list (the sidebar has its own Monitors link).
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Monitors' })).toHaveAttribute(
      'href',
      '/monitors',
    );

    // Info cards — resolution, type and storage come straight off the record.
    expect(screen.getByText('1920x1080')).toBeInTheDocument();
    expect(screen.getByText('4 bit color')).toBeInTheDocument();
    expect(screen.getByText('Ffmpeg')).toBeInTheDocument();
    expect(screen.getByText('ID: 1')).toBeInTheDocument();
    expect(screen.getByText('Server: Local')).toBeInTheDocument();

    // Panels.
    for (const panel of ['Controls', 'Status', 'Connection', 'Events', 'Motion zones']) {
      expect(screen.getByRole('heading', { name: panel })).toBeInTheDocument();
    }
    expect(screen.getByText('rtsp://camera.local:554/stream1')).toBeInTheDocument();
    expect(screen.getByText('Event-')).toBeInTheDocument();

    // Nothing is playing yet.
    expect(screen.getByText('Stream not active')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Stream' })).toBeInTheDocument();
  });

  it('shows the loading skeleton while the monitor record is in flight', async () => {
    server.use(
      http.get('/api/v3/monitors/:id', async () => {
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    renderRoute('/monitors/1');

    await findWatch('Loading...');
    expect(screen.queryByRole('heading', { name: 'Controls' })).toBeNull();
  });

  it('shows the not-found state for a monitor id that does not exist', async () => {
    renderRoute('/monitors/999');

    await findWatch('Monitor Not Found');
    expect(
      screen.getByRole('heading', { name: 'Monitor Not Found', level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByText('The requested monitor could not be found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Monitors' })).toHaveAttribute(
      'href',
      '/monitors',
    );
  });

  it('falls back to the not-found state when the monitor query 500s', async () => {
    server.use(
      http.get('/api/v3/monitors/:id', () =>
        HttpResponse.json({ error_message: 'boom' }, { status: 500 }),
      ),
    );
    renderRoute('/monitors/1');

    await findWatch('Monitor Not Found');
    expect(screen.queryByRole('heading', { name: 'Controls' })).toBeNull();
  });

  it('offers Start instead of the stage controls for a disabled monitor', async () => {
    db.monitors = [makeMonitor({ id: 1, name: 'Front Door', capturing: 'None' })];
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    expect(screen.getByText('Monitor is disabled')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Stream' })).toBeNull();
    expect(screen.getByRole('button', { name: /Download Image/ })).toBeDisabled();
    // The alarm verbs need a capturing monitor.
    expect(screen.queryByRole('button', { name: 'Force Alarm' })).toBeNull();
  });

  it('leaves the stream controls off a WebSite monitor', async () => {
    db.monitors = [makeMonitor({ id: 1, name: 'Status Page', type: 'WebSite' })];
    renderRoute('/monitors/1');

    await findWatch('Status Page');
    // A page in a frame has no transport to pick and no capture to alarm.
    expect(screen.queryByText('Stream Protocol')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Force Alarm' })).toBeNull();
  });

  it('counts the rotation without a monitor that is outside it', async () => {
    db.monitors = [
      makeMonitor({ id: 1, name: 'Front Door' }),
      makeMonitor({ id: 2, name: 'Garage' }),
      makeMonitor({ id: 3, name: 'Shed', capturing: 'None' }),
    ];
    renderRoute('/monitors/3');

    await findWatch('Shed');
    // Not "3/3": the rotation is the two capturing cameras.
    expect(await screen.findByText('–/2')).toBeInTheDocument();
  });

  /* ----- stage overlays ------------------------------------------------- */

  it('starts the active stream from the stage button', async () => {
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    streamCalls.length = 0;
    await user.click(screen.getByRole('button', { name: 'Start Stream' }));
    expect(streamCalls).toContain('webrtc:start');
  });

  it('paints the connecting overlay while the transport negotiates', async () => {
    stream.state = 'signaling';
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    expect(screen.getByText('Negotiating...')).toBeInTheDocument();
    expect(screen.getByText('WebRTC stream')).toBeInTheDocument();
  });

  it('paints the live overlay with the protocol, runtime and stop control', async () => {
    stream.state = 'connected';
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    expect(screen.getByTestId('watch-stream-state')).toHaveTextContent('LIVE');
    const runtime = await screen.findByTestId('watch-runtime');
    await waitFor(() => expect(runtime).toHaveTextContent('Connected'));
    expect(runtime).toHaveTextContent('Capture: 15.0 fps');
    expect(runtime).toHaveTextContent('Analysis: 5.0 fps');

    await settleAutoStart();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(streamCalls).toEqual(['webrtc:stop']);
  });

  it('offers Retry when the stream failed', async () => {
    // HLS is the last player: its failure is final. (A failed WebRTC falls
    // back to HLS first; useWatchPage.failedStart.test.tsx covers that.)
    useWatchPrefsStore.setState({ player: 'hls' });
    stream.state = 'failed';
    stream.error = 'Cannot reach the server.';
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    expect(screen.getByTestId('stream-error')).toHaveTextContent('Cannot reach the server.');
    streamCalls.length = 0;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    // Retry drops the transport and re-arms it after a short delay.
    await waitFor(() => expect(streamCalls).toEqual(['hls:stop', 'hls:start']));
  });

  it('falls back from a failed WebRTC to HLS and shows the final error', async () => {
    stream.state = 'failed';
    stream.error = 'ICE failed';
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    // Both fakes report failed, so the page falls back and HLS's failure shows.
    await waitFor(() => expect(streamCalls).toContain('webrtc:pause'));
    expect(screen.getByTestId('stream-error')).toBeInTheDocument();
  });

  it('shows a non-fatal stream error as a banner over a running stage', async () => {
    stream.state = 'connected';
    stream.error = 'segment 12 dropped';
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    expect(screen.getByText('segment 12 dropped')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('offers mute and fullscreen only when the stream carries audio', async () => {
    stream.state = 'connected';
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    expect(screen.getByRole('button', { name: 'Fullscreen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Mute|Unmute)$/ })).toBeNull();
  });

  it('unmutes the video element from the stage control', async () => {
    stream.state = 'connected';
    stream.hasAudio = true;
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    await user.click(screen.getByRole('button', { name: 'Unmute' }));
    expect(await screen.findByRole('button', { name: 'Mute' })).toBeInTheDocument();
  });

  /* ----- controls ------------------------------------------------------- */

  it('switches the transport between WebRTC and HLS', async () => {
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    const webrtc = screen.getByRole('button', { name: 'WebRTC' });
    const hls = screen.getByRole('button', { name: 'HLS' });
    expect(webrtc).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Low latency (~500ms)')).toBeInTheDocument();

    await user.click(hls);
    await waitFor(() => expect(hls).toHaveAttribute('aria-pressed', 'true'));
    expect(webrtc).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Universal compatibility (~3-6s delay)')).toBeInTheDocument();

    // Re-clicking the active protocol is a no-op: nothing is torn down.
    streamCalls.length = 0;
    await user.click(hls);
    expect(streamCalls).not.toContain('hls:stop');

    await user.click(webrtc);
    await waitFor(() => expect(webrtc).toHaveAttribute('aria-pressed', 'true'));
  });

  it('tears the running stream down when the transport changes', async () => {
    stream.state = 'connected';
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    await settleAutoStart();
    await user.click(screen.getByRole('button', { name: 'HLS' }));
    expect(streamCalls).toContain('webrtc:stop');
  });

  it('swaps the stage for stills and stops the stream on the way', async () => {
    stream.state = 'connected';
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    const stills = screen.getByRole('button', { name: 'Stills' });
    expect(screen.getByRole('button', { name: 'Stream' })).toHaveAttribute('aria-pressed', 'true');

    await settleAutoStart();
    await user.click(stills);
    await waitFor(() => expect(stills).toHaveAttribute('aria-pressed', 'true'));
    expect(streamCalls).toContain('webrtc:stop');
    expect(screen.queryByTestId('watch-stream-state')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Stream' }));
    await waitFor(() => expect(stills).toHaveAttribute('aria-pressed', 'false'));
  });

  it('sizes the stage from the legacy Scale select', async () => {
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    const scale = screen.getByRole('combobox', { name: 'Scale' });
    expect(scale).toHaveValue('0');
    expect(within(scale).getByRole('option', { name: 'Auto' })).toBeInTheDocument();
    expect(within(scale).getByRole('option', { name: 'Actual' })).toBeInTheDocument();
    expect(within(scale).getByRole('option', { name: 'Fit to width' })).toBeInTheDocument();
    expect(within(scale).getByRole('option', { name: 'Max 640px' })).toBeInTheDocument();

    await user.selectOptions(scale, '640px');
    expect(scale).toHaveValue('640px');
  });

  it('PATCHes the monitor when a capture or recording mode is picked', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/v3/monitors/:id', async ({ request, params }) => {
        bodies.push({ id: params.id, body: await request.json() });
        return HttpResponse.json(db.monitors[0]);
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    await user.click(screen.getByRole('button', { name: 'On Demand' }));
    await waitFor(() => expect(bodies).toEqual([{ id: '1', body: { capturing: 'Ondemand' } }]));

    await user.click(screen.getByRole('button', { name: 'On Motion' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({ id: '1', body: { recording: 'OnMotion' } });

    // "None" is the first option of three mode groups, so scope to the
    // Analysing block by its own label.
    const label = screen.getAllByText('Analysing').find((el) => el.tagName === 'LABEL');
    await user.click(within(label!.parentElement!).getByRole('button', { name: 'None' }));
    await waitFor(() => expect(bodies).toHaveLength(3));
    expect(bodies[2]).toEqual({ id: '1', body: { analysing: 'None' } });
  });

  it('downloads the current snapshot as a JPEG', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:snapshot');
    URL.revokeObjectURL = vi.fn();
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    await user.click(screen.getByRole('button', { name: /Download Image/ }));
    await waitFor(() => {
      expect(click).toHaveBeenCalledOnce();
      expect(URL.createObjectURL).toHaveBeenCalledOnce();
    });
  });

  it('surfaces a failed snapshot download without breaking the page', async () => {
    server.use(
      http.get('/api/v3/monitors/:id/snapshot', () => new HttpResponse(null, { status: 503 })),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    await user.click(screen.getByRole('button', { name: /Download Image/ }));
    expect(await screen.findByText('Snapshot unavailable (503)')).toBeInTheDocument();
  });

  // An unread no-store response never finishes loading in Chrome; see
  // watchUnreadBodies.
  it('reads the body of a failed snapshot download', async () => {
    server.use(
      http.get('/api/v3/monitors/:id/snapshot', () =>
        HttpResponse.json({ error_message: 'capture is starting' }, { status: 503 }),
      ),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    const watch = watchUnreadBodies();
    try {
      await user.click(screen.getByRole('button', { name: /Download Image/ }));
      expect(await screen.findByText('Snapshot unavailable (503)')).toBeInTheDocument();
      expect(watch.calls()).toContain('/api/v3/monitors/1/snapshot');
      expect((await watch.unread()).filter((r) => r.includes('/snapshot'))).toEqual([]);
    } finally {
      watch.restore();
    }
  });

  /* ----- alarm ---------------------------------------------------------- */

  it('forces and cancels an alarm through PATCH /monitors/1/alarm', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/v3/monitors/:id/alarm', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(db.monitors[0]);
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    const force = await screen.findByRole('button', { name: 'Force Alarm' });
    // Nothing is PATCHed to read the alarm state.
    expect(bodies).toEqual([]);

    await user.click(force);
    expect(confirm).toHaveBeenCalledWith(
      'Force alarm on "Front Door"? This creates an event right now.',
    );
    await waitFor(() =>
      expect(bodies).toContainEqual({ action: 'on', cause: 'API', score: 100 }),
    );
    expect(await screen.findByRole('button', { name: 'Alarm forced' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel Alarm' }));
    await waitFor(() => expect(bodies).toContainEqual({ action: 'cancel' }));
  });

  it('does not force an alarm when the confirmation is dismissed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/v3/monitors/:id/alarm', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(db.monitors[0]);
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    await user.click(await screen.findByRole('button', { name: 'Force Alarm' }));
    expect(bodies).toEqual([]);
  });

  it('reports an alarm command that the backend rejects', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    server.use(
      http.patch('/api/v3/monitors/:id/alarm', async ({ request }) => {
        const body = (await request.json()) as { action: string };
        if (body.action === 'status') return HttpResponse.json(db.monitors[0]);
        return HttpResponse.json({ error_message: 'shm not mapped' }, { status: 400 });
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    const force = await screen.findByRole('button', { name: 'Force Alarm' });
    await waitFor(() => expect(force).toBeEnabled());
    await user.click(force);

    // The inline banner sits in the page; the toast is separate chrome.
    const alert = await within(screen.getByRole('main')).findByRole('alert');
    expect(alert).toHaveTextContent('shm not mapped');
  });

  /* ----- PTZ ------------------------------------------------------------ */

  it('mounts no PTZ surface when the camera has no control profile', async () => {
    // What the backend answers for a monitor with `controllable = 0`.
    server.use(
      http.get('/api/v3/ptz/monitors/:id/capabilities', () =>
        HttpResponse.json({ error_message: 'Monitor 1 has no PTZ control configured' }, { status: 400 }),
      ),
    );
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    // Wait for a panel that shares the same paint, then assert the absence.
    expect(screen.getByRole('heading', { name: 'Controls' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Camera control' })).toBeNull(),
    );
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
  });

  it('renders the PTZ panel and its protocol badge for a controllable camera', async () => {
    renderRoute('/monitors/2');

    await findWatch('Driveway');
    const heading = await screen.findByRole('heading', { name: 'Camera control' });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText('onvif')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move up' })).toBeInTheDocument();
  });

  it('shows the PTZ panel to a control:View user, as legacy canView(Control) does', async () => {
    renderRoute('/monitors/2', { perms: { control: 'View' } });

    await findWatch('Driveway');
    expect(await screen.findByRole('heading', { name: 'Camera control' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move up' })).toBeInTheDocument();
  });

  it('hides the PTZ surface from a user without control permission', async () => {
    renderRoute('/monitors/2', { perms: { control: 'None' } });

    await findWatch('Driveway');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Controls' })).toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'Camera control' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
  });

  it('sends a continuous pan as move/up then move/stop', async () => {
    const calls: Array<{ path: string; body: unknown }> = [];
    server.use(
      http.post('/api/v3/ptz/monitors/:id/*', async ({ request }) => {
        calls.push({ path: new URL(request.url).pathname, body: await request.json() });
        return HttpResponse.json({ success: true });
      }),
    );
    renderRoute('/monitors/2');

    const up = await screen.findByRole('button', { name: 'Move up' }, { timeout: 5_000 });
    fireEvent.pointerDown(up, { pointerId: 1 });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      path: '/api/v3/ptz/monitors/2/move/up',
      body: { pan_speed: 50, tilt_speed: 50 },
    });

    fireEvent.pointerUp(up, { pointerId: 1 });
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].path).toBe('/api/v3/ptz/monitors/2/move/stop');
  });

  it('sends zoom, home and preset commands to their own endpoints', async () => {
    const paths: string[] = [];
    server.use(
      http.post('/api/v3/ptz/monitors/:id/*', async ({ request }) => {
        paths.push(new URL(request.url).pathname);
        return HttpResponse.json({ success: true });
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/2');

    const closer = await screen.findByRole('button', { name: /Tele/ }, { timeout: 5_000 });
    fireEvent.pointerDown(closer, { pointerId: 1 });
    await waitFor(() => expect(paths).toContain('/api/v3/ptz/monitors/2/zoom/in'));

    await user.click(screen.getByRole('button', { name: 'Home' }));
    await waitFor(() => expect(paths).toContain('/api/v3/ptz/monitors/2/home'));

    await user.click(screen.getByRole('button', { name: /Go to preset 3/ }));
    await waitFor(() => expect(paths).toContain('/api/v3/ptz/monitors/2/presets/3/goto'));
  });

  it('surfaces a rejected PTZ command inline', async () => {
    server.use(
      http.post('/api/v3/ptz/monitors/:id/*', () =>
        HttpResponse.json({ error_message: 'camera unreachable' }, { status: 502 }),
      ),
    );
    renderRoute('/monitors/2');

    const up = await screen.findByRole('button', { name: 'Move up' }, { timeout: 5_000 });
    fireEvent.pointerDown(up, { pointerId: 1 });
    expect(await screen.findByRole('alert')).toHaveTextContent(/camera unreachable/);
  });

  /* ----- zones ---------------------------------------------------------- */

  it('draws the zone editor in the camera view space', async () => {
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    expect(screen.getByRole('heading', { name: 'Motion zones' })).toBeInTheDocument();
    expect(document.querySelector('svg[viewBox="0 0 1920 1080"]')).not.toBeNull();
    expect(await screen.findByRole('button', { name: /All/ })).toBeInTheDocument();
  });

  it('drops the zone panel when the monitor has no frame size', async () => {
    db.monitors = [makeMonitor({ id: 1, name: 'Front Door', width: 0, height: 0 })];
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    expect(screen.queryByRole('heading', { name: 'Motion zones' })).toBeNull();
  });

  /* ----- permissions ---------------------------------------------------- */

  it('hides the edit affordances from a monitors:View user', async () => {
    renderRoute('/monitors/1', { perms: { monitors: 'View' } });

    await findWatch('Front Door');
    expect(screen.queryByRole('button', { name: 'Edit configuration' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Force Alarm' })).toBeNull();
    // The zone editor is replaced by the standard note, not simply dropped.
    expect(screen.getByRole('heading', { name: 'Motion zones' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'You do not have permission to view this.',
    );
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    // Viewing the stream is a different permission — the stage stays.
    expect(screen.getByRole('button', { name: 'Start Stream' })).toBeInTheDocument();
  });

  /* ----- monitor editor ------------------------------------------------- */

  it('opens the editor on load for ?edit=true and keeps the param in the URL', async () => {
    const { router } = renderRoute('/monitors/1?edit=true');

    expect(await screen.findByRole('heading', { name: 'Edit · Front Door' }, { timeout: 5_000 }))
      .toBeInTheDocument();
    expect(router.state.location.search).toEqual({ edit: true });
  });

  it('accepts the legacy ?edit=1 spelling', async () => {
    const { router } = renderRoute('/monitors/1?edit=1');

    await screen.findByRole('heading', { name: 'Edit · Front Door' }, { timeout: 5_000 });
    expect(router.state.location.search).toEqual({ edit: true });
  });

  it('opens and closes the editor from the toolbar', async () => {
    const user = userEvent.setup();
    renderRoute('/monitors/1');

    await findWatch('Front Door');
    await user.click(screen.getByRole('button', { name: 'Edit configuration' }));
    expect(await screen.findByRole('heading', { name: 'Edit · Front Door' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Edit · Front Door' })).toBeNull(),
    );
  });

  it('saves the editor diff as PATCH /monitors/1 with only the changed keys', async () => {
    let body: unknown;
    let path: string | undefined;
    server.use(
      http.patch('/api/v3/monitors/:id', async ({ request }) => {
        path = new URL(request.url).pathname;
        body = await request.json();
        return HttpResponse.json(db.monitors[0]);
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1?edit=true');

    await screen.findByRole('heading', { name: 'Edit · Front Door' }, { timeout: 5_000 });
    const name = screen.getByDisplayValue('Front Door');
    await user.clear(name);
    await user.type(name, 'Back Gate');

    await user.click(screen.getByRole('button', { name: /^Save 1$/ }));
    await waitFor(() => expect(path).toBe('/api/v3/monitors/1'));
    expect(body).toEqual({ name: 'Back Gate' });
    expect(await screen.findByText('No pending changes')).toBeInTheDocument();
  });
});

describe('modern Watch page — portrait layout', () => {
  it('puts the panels beside the stage for a tall camera', async () => {
    db.monitors = [
      makeMonitor({ id: 1, name: 'Front Door', width: 1080, height: 1920 }),
      ...db.monitors.slice(1),
    ];
    stream.state = 'connected';
    renderRoute('/monitors/1');

    await screen.findByRole('heading', { name: 'Front Door', level: 1 }, { timeout: 5_000 });
    // The narrow stage drops the Capture/Analysis pair for the fps alone.
    const runtime = await screen.findByTestId('watch-runtime');
    await waitFor(() => expect(runtime).toHaveTextContent('15.0 fps'));
    expect(runtime).not.toHaveTextContent('Capture:');
    // Every panel still renders, just in the side column.
    expect(screen.getByRole('heading', { name: 'Controls' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Motion zones' })).toBeInTheDocument();
  });
});

describe('modern Watch page — PTZ capability gaps', () => {
  it('drops the clusters the camera cannot do', async () => {
    server.use(
      http.get('/api/v3/ptz/monitors/:id/capabilities', ({ params }) =>
        HttpResponse.json(
          makePtzCapabilities({
            monitor_id: Number(params.id),
            zoom: {
              can: false, can_abs: false, can_rel: false, can_con: false, can_auto: false,
              range: { min: null, max: null },
              speed: { min: null, max: null },
              step: { min: null, max: null },
            },
            presets: { has_presets: false, num_presets: 0, can_set_presets: false, has_home_preset: false },
          }),
        ),
      ),
    );
    renderRoute('/monitors/2');

    await screen.findByRole('heading', { name: 'Camera control' }, { timeout: 5_000 });
    expect(screen.queryByRole('button', { name: /Tele/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Go to preset/ })).toBeNull();
    // Focus is still advertised.
    expect(screen.getByRole('button', { name: /Near/ })).toBeInTheDocument();
  });
});

describe('modern Watch page — digital zoom and volume', () => {
  /**
   * Zoom here is on the received picture, not the camera: PTZ is a separate
   * control in the rail. The gesture maths has its own tests
   * (features/events/usePinchZoom.test.ts); what matters at this level is
   * that the surface exists over the video, that the readout and reset only
   * appear once zoomed, and that resetting clears the transform.
   */
  it('zooms the stage on a trackpad pinch and offers a reset', async () => {
    stream.state = 'connected';
    const user = userEvent.setup();
    const { container } = renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();

    const surface = container.querySelector('video')!.parentElement!;
    expect(surface.style.transform).toBe('');
    expect(screen.queryByRole('button', { name: 'Reset zoom' })).toBeNull();

    // A trackpad pinch arrives as a ctrl-key wheel event.
    fireEvent.wheel(surface, { deltaY: -300, ctrlKey: true, clientX: 200, clientY: 150 });

    await waitFor(() => expect(surface.style.transform).toMatch(/scale\(/));
    const reset = await screen.findByRole('button', { name: 'Reset zoom' });
    expect(reset).toHaveTextContent(/×/);

    await user.click(reset);
    await waitFor(() => expect(surface.style.transform).toBe(''));
  });

  it('leaves a plain scroll alone, so the page still scrolls over the video', async () => {
    stream.state = 'connected';
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();

    const surface = document.querySelector('video')!.parentElement!;
    fireEvent.wheel(surface, { deltaY: -300, clientX: 200, clientY: 150 });
    await new Promise((r) => setTimeout(r, 50));
    expect(surface.style.transform).toBe('');
  });

  it('shows a volume slider only when the stream carries audio', async () => {
    stream.state = 'connected';
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();
    expect(screen.queryByRole('slider', { name: 'Volume' })).toBeNull();

    cleanup();
    stream.hasAudio = true;
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();
    expect(await screen.findByRole('slider', { name: 'Volume' })).toBeInTheDocument();
  });

  it('reads zero while muted, and unmutes when the slider is moved off zero', async () => {
    stream.state = 'connected';
    stream.hasAudio = true;
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();

    // The stage starts muted, so the slider reports silence whatever the
    // remembered level is.
    const slider = await screen.findByRole('slider', { name: 'Volume' });
    expect(slider).toHaveValue('0');
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument();

    fireEvent.change(slider, { target: { value: '0.6' } });

    await waitFor(() => expect(slider).toHaveValue('0.6'));
    expect(screen.getByRole('button', { name: 'Mute' })).toBeInTheDocument();
  });
});

describe('modern Watch page — stage controls, pause and idle', () => {
  it('steps the digital zoom from the buttons over the picture', async () => {
    stream.state = 'connected';
    const user = userEvent.setup();
    const { container } = renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();

    const surface = container.querySelector('video')!.parentElement!;
    const buttons = screen.getByTestId('watch-zoom-buttons');
    expect(within(buttons).getByRole('button', { name: 'Zoom out' })).toBeDisabled();
    await user.click(within(buttons).getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(surface.style.transform).toMatch(/scale\(1\.3\)/));
    await user.click(within(buttons).getByRole('button', { name: 'Zoom out' }));
    await waitFor(() => expect(surface.style.transform).toBe(''));
  });

  it('fullscreens the picture on a double-click instead of resetting the zoom', async () => {
    const request = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: request });
    try {
      stream.state = 'connected';
      const { container } = renderRoute('/monitors/1');
      await findWatch('Front Door');
      await settleAutoStart();
      fireEvent.doubleClick(container.querySelector('video')!.parentElement!);
      expect(request).toHaveBeenCalledTimes(1);
      expect(request.mock.contexts[0]).toBe(screen.getByTestId('watch-stage'));
    } finally {
      delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
    }
  });

  it('pauses the picture in place and plays it again without a new session', async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    stream.state = 'connected';
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();

    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(pause).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(streamCalls).toEqual([]);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    pause.mockRestore();
  });

  it('asks whether anyone is watching after ZM_WEB_VIEWING_TIMEOUT and resumes on the answer', async () => {
    // Fake timers that follow the real clock, jumped past the 1 s timeout.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // The row follows ZM_BANDWIDTH_DEFAULT: High is off here, Low is 1 s.
      server.use(configListHandler({
        ZM_BANDWIDTH_DEFAULT: 'low', ZM_WEB_H_VIEWING_TIMEOUT: '0', ZM_WEB_M_VIEWING_TIMEOUT: '0', ZM_WEB_L_VIEWING_TIMEOUT: '1',
      }));
      stream.state = 'connected';
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderRoute('/monitors/1');
      await findWatch('Front Door');
      await settleAutoStart();
      await vi.advanceTimersByTimeAsync(1_200);

      const dialog = await screen.findByRole('dialog', { name: 'Are you still watching?' }, { timeout: 4_000 });
      expect(streamCalls).toContain('webrtc:stop');
      await user.click(within(dialog).getByRole('button', { name: 'Continue watching' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(streamCalls).toContain('webrtc:start');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('modern Watch page — cycle and PTZ toggles', () => {
  it('opens the cycle cluster paused, and plays it on demand', async () => {
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');

    const toggle = await screen.findByRole('button', { name: 'Cycle through monitors' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('combobox', { name: 'Cycle period' })).toBeNull();

    await user.click(toggle);
    expect(screen.getByRole('combobox', { name: 'Cycle period' })).toBeInTheDocument();
    // Showing the cycle does not start it: legacy only does with cycle=true.
    expect(screen.queryByTestId('seconds-to-cycle')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Play Cycle' }));
    expect(screen.getByRole('button', { name: 'Pause Cycle' })).toBeInTheDocument();
    expect(screen.getByTestId('seconds-to-cycle')).toHaveTextContent(/\d+/);
  });

  it('starts the rotation on cycle=true', async () => {
    renderRoute('/monitors/1?cycle=true');
    await findWatch('Front Door');
    expect(await screen.findByRole('button', { name: 'Pause Cycle' })).toBeInTheDocument();
  });

  it('folds the PTZ panel away from its toggle, remembered', async () => {
    const user = userEvent.setup();
    renderRoute('/monitors/2');
    await findWatch('Driveway');
    await screen.findByRole('heading', { name: 'Camera control' });

    await user.click(screen.getByRole('button', { name: 'Toggle PTZ Controls' }));
    expect(screen.queryByRole('heading', { name: 'Camera control' })).toBeNull();
    expect(useWatchPrefsStore.getState().ptzShow).toBe(false);
  });
});

describe('modern Watch page — live alarm, alarms toggle, actions, light', () => {
  /** The per-id status with the shared-memory fields of zm-api#139. */
  const liveStatus = (live: Record<string, unknown>) =>
    http.get('/api/v3/monitor-status/:id', ({ params }) =>
      HttpResponse.json({ ...db.monitorStatuses.find((s) => s.monitor_id === Number(params.id)), ...live }));

  it('reports Alarm in the status rail and draws the frame in the alarm colour', async () => {
    server.use(liveStatus({ alarm_state: 'alarm', alarms_disabled: false, analysing: true }));
    renderRoute('/monitors/1');
    await findWatch('Front Door');

    const stateTerm = await screen.findByText('State', { selector: 'dt' });
    expect(stateTerm.nextElementSibling).toHaveTextContent('Alarm');
    expect(stateTerm.nextElementSibling).toHaveClass('text-danger');
    expect(screen.getByText('Alarms', { selector: 'dt' }).nextElementSibling).toHaveTextContent('Enabled');
    expect(document.querySelector('[data-alarm-state="alarm"]')).toHaveClass('border-alarm');
  });

  it('disables alarms from the toolbar, and offers them back in amber once off', async () => {
    const bodies: unknown[] = [];
    server.use(
      liveStatus({ alarm_state: 'idle', alarms_disabled: false, analysing: true }),
      http.patch('/api/v3/monitors/:id/alarm', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(db.monitors[0]);
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');

    const toggle = await screen.findByTestId('alarms-toggle');
    expect(toggle).toHaveTextContent('Disable Alarms');
    // The status answers with alarms off from here on.
    server.use(liveStatus({ alarm_state: 'idle', alarms_disabled: true, analysing: true }));
    await user.click(toggle);
    await waitFor(() => expect(bodies).toContainEqual({ action: 'disable_alarms' }));
    await waitFor(() => expect(screen.getByTestId('alarms-toggle')).toHaveTextContent('Enable Alarms'));
    expect(screen.getByTestId('alarms-toggle')).toHaveClass('text-warn');

    await user.click(screen.getByTestId('alarms-toggle'));
    await waitFor(() => expect(bodies).toContainEqual({ action: 'enable_alarms' }));
  });

  it('hides the alarms toggle while zmc reports no state', async () => {
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await screen.findByRole('heading', { name: 'Status' });
    expect(screen.queryByTestId('alarms-toggle')).toBeNull();
  });

  it('opens the control panel for manual actions on a camera without PTZ', async () => {
    const runs: string[] = [];
    server.use(
      http.get('/api/v3/monitors/:id/actions', () => HttpResponse.json([
        { id: 5, monitor_id: 1, target_monitor_id: 2, action_type: 'LightOn', trigger_on: 'Manual', label: null, enabled: true, sequence: 0 },
      ])),
      http.post('/api/v3/monitors/:id/actions/:actionId/run', ({ params }) => {
        runs.push(`${params.id}/${params.actionId}`);
        return HttpResponse.json({ success: true });
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');

    await screen.findByRole('heading', { name: 'Camera control' }, { timeout: 5_000 });
    await user.click(screen.getByRole('button', { name: 'Turn light on - Driveway' }));
    await waitFor(() => expect(runs).toEqual(['1/5']));
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
  });

  it('switches the camera light from its status', async () => {
    const posts: string[] = [];
    server.use(
      http.get('/api/v3/ptz/monitors/:id/capabilities', ({ params }) =>
        HttpResponse.json(makePtzCapabilities({
          monitor_id: Number(params.id),
          light: { can_light: true, can_indicator_light: false },
        }))),
      http.get('/api/v3/ptz/monitors/:id/light', () => HttpResponse.json({ light: 'on', indicator_light: null })),
      http.post('/api/v3/ptz/monitors/:id/light/:state', ({ params }) => {
        posts.push(String(params.state));
        return HttpResponse.json({ success: true });
      }),
    );
    const user = userEvent.setup();
    renderRoute('/monitors/2');
    await findWatch('Driveway');

    const light = await screen.findByRole('button', { name: 'Light' }, { timeout: 5_000 });
    await waitFor(() => expect(light).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByRole('button', { name: 'Indicator' })).toBeNull();
    await user.click(light);
    await waitFor(() => expect(posts).toEqual(['off']));
  });
});


describe('modern Watch page — arrow keys and zones (#8195, #8199)', () => {
  it('moves to the next and previous monitor on ArrowRight and ArrowLeft, not from a select', async () => {
    const { router } = renderRoute('/monitors/1');
    await findWatch('Front Door');
    const nextHref = (await screen.findByRole('link', { name: 'Next monitor' })).getAttribute('href');
    const prevHref = screen.getByRole('link', { name: 'Previous monitor' }).getAttribute('href');

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Scale' }), { key: 'ArrowRight' });
    expect(router.state.location.pathname).toBe('/monitors/1');

    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    await waitFor(() => expect(router.state.location.pathname).toBe(nextHref));
    await waitFor(() => expect(screen.getByRole('link', { name: 'Previous monitor' })).toHaveAttribute('href', '/monitors/1'));
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors/1'));
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    await waitFor(() => expect(router.state.location.pathname).toBe(prevHref));
  });

  it('draws the zones over the stage from the Show Zones button, remembered', async () => {
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    const stage = screen.getByTestId('watch-stage');
    expect(within(stage).queryByTestId('zones-overlay')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Show Zones' }));
    expect(await within(stage).findByTestId('zones-overlay')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide Zones' })).toHaveAttribute('title', 'Hide Zones');
    expect(useWatchPrefsStore.getState().showZones).toBe(true);

    cleanup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    expect(await within(screen.getByTestId('watch-stage')).findByTestId('zones-overlay')).toBeInTheDocument();
  });

  it('offers no zones button without system:View', async () => {
    renderRoute('/monitors/1', { perms: { system: 'None' } });
    await findWatch('Front Door');
    expect(screen.queryByRole('button', { name: /Zones$/ })).toBeNull();
  });

  it('shows no events panel and asks for no events without events:View', async () => {
    const eventCalls: string[] = [];
    server.use(http.get('/api/v3/events', ({ request }) => {
      eventCalls.push(request.url);
      return HttpResponse.json({ items: [], total: 0, per_page: 5, current_page: 1, last_page: 1 });
    }));
    renderRoute('/monitors/1', { perms: { events: 'None' } });
    await findWatch('Front Door');
    await screen.findByRole('heading', { name: 'Connection' });
    expect(screen.queryByRole('heading', { name: 'Events' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Events' })).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(eventCalls).toEqual([]);
  });
});

describe('modern Watch page: events table (watch rows 61 to 69)', () => {
  /** The table under the stage, found by its accessible name. */
  async function eventsTable() {
    return screen.findByRole('table', { name: 'Events' });
  }
  const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);

  it('asks for the newest 20 by id and shows all of them, legacy columns in order', async () => {
    db.events = Array.from({ length: 25 }, (_, i) =>
      makeEvent({ id: 200 + i, monitor_id: 1, name: `Event-${200 + i}`, max_score_frame_id: 7 }));
    const asked: URL[] = [];
    server.events.on('request:start', ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname === '/api/v3/events') asked.push(url);
    });
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    const table = await eventsTable();
    await waitFor(() => expect(bodyRows(table)).toHaveLength(20));
    expect(asked.length).toBeGreaterThan(0);
    for (const url of asked) {
      expect(url.searchParams.get('monitor_id')).toBe('1');
      expect(url.searchParams.get('page_size')).toBe('20');
      expect(url.searchParams.get('sort')).toBe('id');
      expect(url.searchParams.get('direction')).toBe('desc');
    }
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Delete', 'Id', 'Name', 'Cause', 'Tags', 'Notes', 'Start', 'End', 'Duration',
      'Frames', 'Alarm frames', 'Avg score', 'Max score', 'Thumbnail',
    ]);
    server.events.removeAllListeners();
  });

  it('links id and name to the event, frames to the frames list and max score to its frame', async () => {
    db.events = [makeEvent({ id: 300, monitor_id: 1, name: 'Event-300', frames: 90, alarm_frames: 4, max_score: 77, max_score_frame_id: 42 })];
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    const table = await eventsTable();
    const row = await within(table).findByRole('row', { name: /Event-300/ });
    expect(within(row).getByRole('link', { name: '300' })).toHaveAttribute('href', '/events/300');
    expect(within(row).getByRole('link', { name: 'Event-300' })).toHaveAttribute('href', '/events/300');
    expect(within(row).getByRole('link', { name: '90' })).toHaveAttribute('href', '/events/300/frames');
    expect(within(row).getByRole('link', { name: '4' })).toHaveAttribute('href', '/events/300/frames');
    expect(within(row).getByRole('link', { name: '77' })).toHaveAttribute('href', '/events/300/frames/42');
  });

  it('asks before deleting: Cancel sends nothing, Delete sends DELETE /events/{id}', async () => {
    db.events = [makeEvent({ id: 301, monitor_id: 1, name: 'Event-301' })];
    const deletes: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'DELETE') deletes.push(new URL(request.url).pathname);
    });
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await eventsTable();
    await user.click(await screen.findByRole('button', { name: 'Delete event 301' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Confirmation' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete Confirmation' })).toBeNull());
    expect(deletes).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Delete event 301' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Delete Confirmation' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deletes).toEqual(['/api/v3/events/301']));
    server.events.removeAllListeners();
  });

  it('gives a user without events:Edit no delete control', async () => {
    renderRoute('/monitors/1', { perms: { events: 'View' } });
    await findWatch('Front Door');
    const table = await eventsTable();
    await within(table).findByRole('link', { name: '101' });
    expect(within(table).queryByRole('button', { name: /^Delete event/ })).toBeNull();
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).not.toContain('Delete');
  });

  it('marks the event still recording', async () => {
    db.events = [
      makeEvent({ id: 401, monitor_id: 1, name: 'New Event', end_date_time: null }),
      makeEvent({ id: 400, monitor_id: 1, name: 'Event-400' }),
    ];
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    const table = await eventsTable();
    const live = await within(table).findByRole('row', { name: /New Event/ });
    expect(live).toHaveAttribute('data-in-progress', 'true');
    expect(within(live).getByText('In progress')).toBeInTheDocument();
    const done = within(table).getByRole('row', { name: /Event-400/ });
    expect(done).not.toHaveAttribute('data-in-progress');
  });

  it('drops a column from the chooser, remembered, and exports in the six legacy formats', async () => {
    const created: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (b: Blob) => { created.push(b); return 'blob:x'; } });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    const table = await eventsTable();
    await within(table).findByRole('link', { name: '101' });

    await user.click(screen.getByRole('button', { name: /Columns/ }));
    await user.click(screen.getByRole('checkbox', { name: 'Toggle column Notes' }));
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).not.toContain('Notes');
    expect(useWatchPrefsStore.getState().eventColumnsHidden).toEqual(['notes']);

    await user.click(screen.getByRole('button', { name: 'Export data' }));
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
    await user.click(screen.getByRole('menuitem', { name: 'CSV' }));
    expect(created).toHaveLength(1);
    const csv = await created[0].text();
    expect(csv).toContain('101');
    expect(csv).not.toMatch(/Notes/);
    click.mockRestore();
  });

  it('links to every event of this monitor', async () => {
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await eventsTable();
    expect(screen.getByRole('link', { name: 'All events' })).toHaveAttribute('href', '/events?monitor_id=1');
  });

  it('says so when the monitor has no events yet', async () => {
    db.events = [];
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    expect(await screen.findByText('No events for this monitor')).toBeInTheDocument();
  });
});

describe('modern Watch page: monitor filter and pick list (watch rows 1 and 43)', () => {
  beforeEach(() => {
    db.monitors.push(makeMonitor({ id: 3, name: 'Back Yard', sequence: 3 }));
  });

  it('lists the monitors to switch to behind the Filters disclosure', async () => {
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    const list = await screen.findByRole('list', { name: 'Monitors' });
    await waitFor(() => expect(within(list).getAllByRole('link').map((a) => a.textContent)).toEqual(['Front Door', 'Driveway', 'Back Yard']));
    expect(within(list).getByRole('link', { name: 'Front Door' })).toHaveAttribute('aria-current', 'page');
    expect(within(list).getByRole('link', { name: 'Back Yard' })).toHaveAttribute('href', '/monitors/3');
  });

  it('stops a running cycle when the operator picks a monitor from the list', async () => {
    // Legacy: a click on a monitor in the cycle list stops the rotation.
    const user = userEvent.setup();
    const { router } = renderRoute('/monitors/1?cycle=true');
    await findWatch('Front Door');
    expect(await screen.findByRole('button', { name: 'Pause Cycle' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    const list = await screen.findByRole('list', { name: 'Monitors' });
    await user.click(await within(list).findByRole('link', { name: 'Back Yard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors/3'));
    expect(await screen.findByRole('button', { name: 'Play Cycle' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pause Cycle' })).toBeNull();
  });

  it('narrows the pick list, prev and next, and the arrow keys to the filtered monitors', async () => {
    // Name is a regular expression in the shared filter: Front Door and Back Yard pass, Driveway does not.
    useMonitorFilterStore.getState().setName('Door|Yard');
    const { router } = renderRoute('/monitors/1');
    await findWatch('Front Door');
    await waitFor(() => expect(screen.getByRole('link', { name: 'Next monitor' })).toHaveAttribute('href', '/monitors/3'));
    expect(screen.getByRole('link', { name: 'Previous monitor' })).toHaveAttribute('href', '/monitors/3');
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent('1');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    const list = await screen.findByRole('list', { name: 'Monitors' });
    expect(within(list).getAllByRole('link').map((a) => a.textContent)).toEqual(['Front Door', 'Back Yard']);
    await user.keyboard('{Escape}');

    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors/3'));
  });
});

describe('modern Watch page: stage footer state', () => {
  it('reads LIVE while connected', async () => {
    stream.state = 'connected';
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    expect(screen.getByTestId('watch-stream-state')).toHaveTextContent('LIVE');
  });

  it('reads Failed, not LIVE, once the stream has failed', async () => {
    useWatchPrefsStore.setState({ player: 'hls' });
    stream.state = 'failed';
    stream.error = 'Cannot reach the server.';
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    const state = screen.getByTestId('watch-stream-state');
    expect(state).toHaveTextContent('Failed');
    expect(state).not.toHaveTextContent('LIVE');
  });
});

describe('modern Watch page — zm-next worker', () => {
  /** Record every zm-next request, and answer them from `status`. */
  function serveWorker(status: object, events = '') {
    const asked: string[] = [];
    server.use(
      http.get('/api/v3/monitors/:id/zmnext', ({ request }) => {
        asked.push(new URL(request.url).pathname);
        return HttpResponse.json(status);
      }),
      http.get('/api/v3/monitors/:id/events', ({ request }) => {
        asked.push(new URL(request.url).pathname);
        return new HttpResponse(events, { headers: { 'Content-Type': 'text/event-stream' } });
      }),
    );
    return asked;
  }
  const running = {
    monitor_id: 1,
    use_zmnext: true,
    supervised: true,
    worker: { id: 'zmnext_1', name: 'zm-core', state: 'running', restart_count: 0 },
    live: { state: 'running', zm_next_version: '0.4.0', control_peer: true, streams: {}, degraded: {} },
  };
  const panel = async () => {
    const heading = await screen.findByRole('heading', { name: 'Capture worker' }, { timeout: 5_000 });
    return within(heading.closest('.bg-surface') as HTMLElement);
  };

  // An installation without zm-next must look and behave as it did.
  it.each([
    ['an older zm-api, which sends no engine', {}],
    ['a monitor on zmc', { capture_engine: 'zmc', zmnext_available: true }],
  ])('shows nothing and asks nothing for %s', async (_name, fields) => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', ...fields });
    const asked = serveWorker(running);
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();
    expect(screen.queryByText('Capture worker')).not.toBeInTheDocument();
    expect(screen.queryByText(/zm-next/i)).not.toBeInTheDocument();
    expect(asked).toEqual([]);
  });

  it('shows a running worker', async () => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next' });
    serveWorker(running);
    renderRoute('/monitors/1');
    const worker = await panel();
    expect(await worker.findByText('Running')).toHaveClass('text-ok');
    expect(worker.getByText('0.4.0')).toBeInTheDocument();
    expect(worker.queryByText('Degraded')).not.toBeInTheDocument();
  });

  it('shows what the event stream reports: a refused sign-in and lost detections', async () => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next' });
    const live = {
      ...running.live,
      streams: { 0: { state: 'auth_failed', error: '401 Unauthorized', attempt: 2, since_ms: 1 } },
      degraded: { 'zm-infer': 'detections_dropped' },
    };
    // The stream answers after the first read, so its status is the later word.
    serveWorker(running);
    server.use(http.get('/api/v3/monitors/:id/events', async () => {
      await delay(100);
      return new HttpResponse(`event: status\ndata: ${JSON.stringify(live)}\n\n`, {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }));
    renderRoute('/monitors/1');
    const worker = await panel();
    expect(await worker.findByText('Sign-in refused')).toHaveClass('text-danger');
    expect(worker.getByText('401 Unauthorized')).toBeInTheDocument();
    expect(worker.getByText('Attempt 2')).toBeInTheDocument();
    expect(worker.getByText('Detections are being dropped (zm-infer)')).toHaveClass('text-warn');
  });

  it('asks again when something changes, and says why zm-api gave up', async () => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next' });
    let reads = 0;
    serveWorker(running, 'event: disconnected\ndata: {}\n\n');
    server.use(http.get('/api/v3/monitors/:id/zmnext', () => {
      reads += 1;
      return HttpResponse.json(reads === 1 ? running : {
        ...running,
        worker: { ...running.worker, state: 'failed', restart_count: 5, failure_reason: 'exited 5 times' },
      });
    }));
    renderRoute('/monitors/1');
    const worker = await panel();
    expect(await worker.findByText('Failed, not restarting', {}, { timeout: 3_000 })).toHaveClass('text-danger');
    expect(worker.getByText('exited 5 times')).toBeInTheDocument();
    expect(worker.getByText('5')).toBeInTheDocument();
  });

  it('offers a retry when the status cannot be read', async () => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next' });
    serveWorker(running);
    server.use(
      http.get('/api/v3/monitors/:id/zmnext', () => HttpResponse.json({ error: 'no' }, { status: 403 }), { once: true }),
      http.get('/api/v3/monitors/:id/events', () => HttpResponse.json({ error: 'no' }, { status: 403 })),
    );
    renderRoute('/monitors/1');
    const worker = await panel();
    await worker.findByText('Could not read the worker status.');
    await userEvent.click(worker.getByRole('button', { name: 'Retry' }));
    expect(await worker.findByText('Running')).toBeInTheDocument();
  });
});

describe('modern Watch page — alarms and status on zm-next', () => {
  const onZmNext = (status: Record<string, unknown>) => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next' });
    db.monitorStatuses[0] = { ...db.monitorStatuses[0], capture_fps: '0.00', analysis_fps: '0.00' };
    server.use(http.get('/api/v3/monitor-status/:id', () =>
      HttpResponse.json({ ...db.monitorStatuses[0], ...status })));
  };

  it('shows the alarm state and leaves out the rates the worker does not report', async () => {
    onZmNext({ alarm_state: 'alarm', alarms_disabled: false, analysing: true });
    stream.state = 'connected';
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    expect(await screen.findByTestId('watch-state')).toHaveTextContent('Alarm');
    expect(screen.getByTestId('watch-runtime')).not.toHaveTextContent(/Capture|Analysis/);
    expect(document.querySelector('[data-alarm-state="alarm"]')).toHaveClass('border-alarm');
    expect(screen.getByTestId('alarms-toggle')).toHaveTextContent('Disable Alarms');
  });

  it('says why an alarm could not be forced while the worker is down', async () => {
    onZmNext({ status: 'NotRunning' });
    server.use(http.patch('/api/v3/monitors/:id/alarm', () =>
      HttpResponse.json({ error_message: 'The zm-next worker is not running', code: 503 }, { status: 503 })));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await user.click(await screen.findByRole('button', { name: 'Force Alarm' }));
    expect((await screen.findAllByText(/The zm-next worker is not running/)).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Force Alarm' })).toBeInTheDocument();
  });
});

describe('modern Watch page — detection boxes', () => {
  const detection = {
    monitor_id: 1, kind: 'detection', frame_w: 640, frame_h: 360,
    boxes: [{ label: 'person', confidence: 0.874, x: 0.5, y: 0.25, w: 0.25, h: 0.5 }],
  };
  /** Count the streams opened, and send one detection down each. */
  function serveBoxes() {
    const opened: string[] = [];
    server.use(
      http.get('/api/v3/monitors/:id/zmnext', () => HttpResponse.json({ error: 'no' }, { status: 404 })),
      http.get('/api/v3/monitors/:id/events', () => HttpResponse.json({ error: 'no' }, { status: 404 })),
      http.get('/api/v3/monitors/:id/detections', ({ params }) => {
        opened.push(String(params.id));
        return new HttpResponse(`event: detection\ndata: ${JSON.stringify(detection)}\n\n`, {
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }),
    );
    return opened;
  }

  it.each([
    ['an older zm-api, which sends no engine', {}],
    ['a monitor on zmc', { capture_engine: 'zmc', zmnext_available: true }],
  ])('has no toggle for %s, even with boxes turned on', async (_name, fields) => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', ...fields });
    useWatchPrefsStore.setState({ showDetections: true });
    stream.state = 'connected';
    const opened = serveBoxes();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();
    expect(screen.queryByRole('button', { name: /detection boxes/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('detection-overlay')).not.toBeInTheDocument();
    expect(opened).toEqual([]);
  });

  it('draws nothing and opens no stream until asked, then remembers the choice', async () => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next' });
    stream.state = 'connected';
    const opened = serveBoxes();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await settleAutoStart();
    expect(opened).toEqual([]);

    const toggle = screen.getByRole('button', { name: 'Show Detection Boxes' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(toggle);
    expect(await screen.findByText('person 87%')).toBeInTheDocument();
    // Fractions of the frame, laid on the monitor's 1920x1080 picture.
    const rect = screen.getByTestId('detection-box').querySelector('rect');
    expect(rect).toHaveAttribute('x', '960');
    expect(rect).toHaveAttribute('y', '270');
    expect(rect).toHaveAttribute('width', '480');
    expect(rect).toHaveAttribute('height', '540');
    expect(useWatchPrefsStore.getState().showDetections).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Hide Detection Boxes' }));
    expect(screen.queryByTestId('detection-overlay')).not.toBeInTheDocument();
  });

  it('is off over HLS, and says why', async () => {
    db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', capture_engine: 'zm-next' });
    useWatchPrefsStore.setState({ showDetections: true, player: 'hls' });
    stream.state = 'connected';
    const opened = serveBoxes();
    renderRoute('/monitors/1');
    await findWatch('Front Door');
    await waitFor(() => expect(streamCalls).toContain('hls:start'), { timeout: 3_000 });
    const toggle = screen.getByRole('button', { name: /detection boxes/i });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('title', expect.stringContaining('need WebRTC'));
    expect(screen.queryByTestId('detection-overlay')).not.toBeInTheDocument();
    expect(opened).toEqual([]);
  });
});
