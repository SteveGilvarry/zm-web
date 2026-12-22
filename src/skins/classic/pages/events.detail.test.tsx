/**
 * Tests for the Event view (classic skin) — legacy `?view=event`: the dark
 * control bar, the verb toolbar and its mutations, the stats table, the DVR
 * transport, the Event_Data rows and the failure states.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { renderWithProviders } from '@/test/render';
import { useAuthStore } from '@/stores/auth';
import { useEventPlaybackStore } from '@/stores/eventPlayback';

/* ---------------------------------------------------------------- router */

const mockNavigate = vi.fn();
/** Whether the router has an entry behind this page — legacy's `document.referrer`. */
let canGoBack = true;
vi.mock('@tanstack/react-router', () => ({
  useCanGoBack: () => canGoBack,
  useSearch: () => ({}),
  useNavigate: () => mockNavigate,
  Link: ({
    children, to, params, search, ...rest
  }: {
    children?: ReactNode;
    to?: string;
    params?: Record<string, string>;
    search?: Record<string, unknown>;
    [k: string]: unknown;
  }) => {
    const path = to && params
      ? Object.entries(params).reduce((acc, [k, v]) => acc.replace(`$${k}`, String(v)), to)
      : (to ?? '#');
    const qs = search
      ? `?${new URLSearchParams(
        Object.entries(search).reduce((acc, [k, v]) => {
          if (v != null) acc[k] = String(v);
          return acc;
        }, {} as Record<string, string>),
      ).toString()}`
      : '';
    return <a href={`${path}${qs}`} {...rest}>{children}</a>;
  },
}));

vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

/* -------------------------------------------------------------- fixtures */

const paged = <T,>(items: T[], over: Record<string, unknown> = {}) => ({
  items, total: items.length, per_page: 100, current_page: 1, last_page: 1, ...over,
});

const EVENT = {
  id: 4242, monitor_id: 1, name: 'Event-4242', cause: 'Motion',
  start_date_time: '2026-08-21T12:00:00Z', end_date_time: '2026-08-21T12:00:30Z',
  width: 1920, height: 1080, length: '30.00', frames: 100, alarm_frames: 5,
  tot_score: 120, avg_score: 12, max_score: 44, archived: 0, videoed: 1,
  uploaded: 0, emailed: 1, messaged: 0, executed: 0, notes: 'parcel at the door',
  state_id: 1, orientation: 'ROTATE_0', disk_space: 1_048_576, scheme: 'Medium',
  locked: 0, tags: [{ id: 5, name: 'person' }], storage_id: 1,
  default_video: '4242-video.mp4',
};

const MONITOR = {
  id: 1, name: 'Front Door', capturing: 'Always', analysing: 'Always',
  recording: 'OnMotion', type: 'Ffmpeg', host: '10.0.0.11', path: null, device: null,
  width: 1920, height: 1080, orientation: 'ROTATE_0', enabled: 1,
};

const server = setupServer();
let calls: Array<{ method: string; path: string; body?: unknown }> = [];
/** Query strings of the event-audit requests (the missing-files check). */
let auditCalls: string[] = [];

interface StubOptions {
  event?: Record<string, unknown> | null;
  eventData?: unknown[];
  neighbours?: unknown[];
  recommendedMode?: string;
  /** Event ids the event audit reports with no file on disk. */
  missing?: number[];
}

function stub(options: StubOptions = {}) {
  const { event = EVENT, eventData = [], neighbours = [], recommendedMode = 'direct', missing = [] } = options;
  server.use(
    http.get('/api/v3/reports/event-audit', ({ request }) => {
      auditCalls.push(new URL(request.url).search);
      return HttpResponse.json({
        start: '', end: '',
        monitors: [{ monitor_id: 1, event_count: 1, first_event_id: 4242, last_event_id: 4242, missing_files: missing, zero_size: [] }],
      });
    }),
    http.get('/api/v3/events/:id/videos', () => HttpResponse.json([
      { name: '4242-video.mp4', format: 'mp4', size_bytes: 1024, recorded: true },
    ])),
    http.get('/api/v3/events/:id/info', () => HttpResponse.json({
      duration_seconds: 30, video_codec: 'H264', recommended_mode: recommendedMode,
      playable_direct: recommendedMode === 'direct', in_progress: false,
    })),
    http.get('/api/v3/events/:id', ({ params }) => (
      event
        ? HttpResponse.json({ ...event, id: Number(params.id) })
        // A row the backend no longer has: 200 with no body, which is what
        // the list -> detail race produces on the dev box.
        : HttpResponse.json(null)
    )),
    http.get('/api/v3/events', () => HttpResponse.json(paged(neighbours, { per_page: 2 }))),
    http.get('/api/v3/monitors/:id', () => HttpResponse.json(MONITOR)),
    http.get('/api/v3/monitors/:id/zones', () => HttpResponse.json(paged([
      { id: 11, monitor_id: 1, name: 'Drive', type: 'Active', units: 'Percent', num_coords: 4, coords: '0,0 100,0 100,100 0,100' },
    ], { per_page: 50 }))),
    http.get('/api/v3/storage', () => HttpResponse.json(paged([{ id: 1, name: 'Default' }]))),
    http.get('/api/v3/event-data', () => HttpResponse.json(paged(eventData, { per_page: 200 }))),
    http.get('/api/v3/frames', () => HttpResponse.json(paged([
      { id: 1, event_id: 4242, frame_id: 1, type: 'Normal', score: 0, time_stamp: '2026-08-21T12:00:00Z', delta: '0.00' },
      { id: 2, event_id: 4242, frame_id: 2, type: 'Alarm', score: 44, time_stamp: '2026-08-21T12:00:10Z', delta: '10.00' },
    ], { per_page: 500 }))),
    http.get('/api/v3/tags', () => HttpResponse.json(paged(
      [{ id: 5, name: 'person' }, { id: 6, name: 'vehicle' }], { per_page: 200 }))),
    http.patch('/api/v3/events/:id', async ({ params, request }) => {
      const body = await request.json();
      calls.push({ method: 'PATCH', path: `/events/${params.id}`, body });
      return HttpResponse.json({ ...EVENT, ...(body as object), id: Number(params.id) });
    }),
    http.delete('/api/v3/events/:id', ({ params }) => {
      calls.push({ method: 'DELETE', path: `/events/${params.id}` });
      return new HttpResponse(null, { status: 204 });
    }),
  );
}

const ALL_EDIT = {
  iat: 0, exp: 0, user: 'admin',
  perms: {
    stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
    groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
  },
};

function signIn(perms: unknown = ALL_EDIT) {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', isAuthenticated: true, user: perms as never,
  });
}

beforeAll(() => { server.listen({ onUnhandledFrame: 'error' }); });
beforeEach(() => {
  signIn();
  useEventPlaybackStore.setState({ replayMode: 'none', scaleByMonitor: {}, showStats: false, rate: 1 });
});
afterEach(() => {
  server.resetHandlers();
  calls = [];
  auditCalls = [];
  mockNavigate.mockReset();
  useEventPlaybackStore.getState().setShowStats(false);
  useEventPlaybackStore.setState({ zonesByMonitor: {}, zoomByMonitor: {} });
  useEventPlaybackStore.getState().setRate(1);
});
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

async function mount(eventId = EVENT.id) {
  const { default: Page } = await import('./events.detail');
  return renderWithProviders(<Page eventId={eventId} />);
}

async function mountAndSettle(eventId = EVENT.id) {
  const view = await mount(eventId);
  await screen.findByRole('heading', { name: 'Event 4242' });
  return view;
}

/** The button row under the player; the in-video bar repeats Play and Fullscreen. */
const dvr = () => within(screen.getByTestId('event-controls'));

/* ----------------------------------------------------------------- tests */

describe('ClassicEventDetailPage — chrome', () => {
  it('renders the control bar with the replay / scale / rate selects', async () => {
    stub();
    await mountAndSettle();

    // Back is legacy's `history.back()`, not a link to the list.
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(screen.getByLabelText('Replay mode')).toBeInTheDocument();
    expect(screen.getByLabelText('Scale')).toBeInTheDocument();
    // Legacy hides Stream quality whenever a video tag plays (event.php:255).
    expect(screen.queryByLabelText('Stream quality')).not.toBeInTheDocument();
    // Codec forces the container (legacy `&codec=`); MJPEG is listed but
    // unselectable because zm-api serves no such endpoint.
    expect(screen.getByLabelText('Codec')).toHaveValue('auto');
    expect(screen.getByRole('option', { name: /MJPEG/ })).toBeDisabled();
    expect(screen.getByLabelText('Playback speed')).toHaveValue('1');
  });

  it('puts the Rate select in the replay status, as 1.39.41 does', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const status = screen.getByTestId('event-replay-status');
    const rate = within(status).getByLabelText('Playback speed');
    await user.selectOptions(rate, '2');
    expect(useEventPlaybackStore.getState().rate).toBe(2);
    expect(rate).toHaveValue('2');
  });

  it('lays out the monitor name, DVR buttons and replay status as one row', async () => {
    stub();
    await mountAndSettle();
    const row = screen.getByTestId('event-controls');
    expect(within(row).getByTestId('event-monitor-status')).toHaveTextContent('(ID=1)');
    expect(within(row).getByRole('button', { name: 'Previous event' })).toBeInTheDocument();
    expect(within(row).getByTestId('event-replay-status')).toBeInTheDocument();
  });

  it('heads the stats column with the tag input, and keeps it when the stats are hidden', async () => {
    const user = userEvent.setup();
    useEventPlaybackStore.getState().setShowStats(true);
    stub();
    await mountAndSettle();
    const panel = screen.getByTestId('event-stats-panel');
    const tags = screen.getByTestId('event-tags');
    // The tags come first in the same column as the stats table.
    expect(tags.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tags.parentElement).toBe(panel.parentElement?.parentElement);

    await user.click(screen.getByRole('button', { name: 'Stats' }));
    expect(screen.queryByTestId('event-stats-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('event-tags')).toBeInTheDocument();
  });

  it('links Frames and Montage Review from the toolbar', async () => {
    stub();
    await mountAndSettle();

    expect(screen.getByRole('link', { name: 'Frames' }))
      .toHaveAttribute('href', '/events/4242/frames');
    const review = screen.getByRole('link', { name: 'Montage Review' });
    // Legacy's link: history, at the event's start, every monitor (event.php:231).
    const href = new URL(review.getAttribute('href')!, 'http://zm');
    expect(href.pathname).toBe('/montagereview');
    expect([...href.searchParams.keys()]).toEqual(['live', 'current']);
    expect(href.searchParams.get('live')).toBe('0');
    expect(new Date(href.searchParams.get('current')!).getTime()).toBe(Date.parse(EVENT.start_date_time));
  });

  it('offers a download link titled with the stored file name', async () => {
    stub();
    await mountAndSettle();
    const download = screen.getByRole('link', { name: 'Download 4242-video.mp4' });
    expect(download.getAttribute('href')).toContain('/events/4242/stream/');
    expect(download).toHaveAttribute('download');
    expect(download).toHaveAttribute('title', 'Download 4242-video.mp4');
  });

  it('hides Download when the event has no stored video file', async () => {
    stub({ event: { ...EVENT, default_video: '' } });
    await mountAndSettle();
    expect(screen.queryByRole('link', { name: /^Download/ })).toBeNull();
  });

  it('goes back through history rather than to the list', async () => {
    const user = userEvent.setup();
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    stub();
    await mountAndSettle();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(back).toHaveBeenCalled();
    back.mockRestore();
  });
});

describe('ClassicEventDetailPage — header and player bar', () => {
  it('puts legacy\'s icon toolbar in the header line, in its order', async () => {
    stub();
    await mountAndSettle();
    const bar = screen.getByRole('toolbar', { name: 'Event' });
    const names = Array.from(bar.querySelectorAll('button, a')).map((el) => el.getAttribute('aria-label'));
    expect(names).toEqual([
      'Back', 'Refresh', 'Archive', 'Unarchive', 'Edit', 'Export', 'Download 4242-video.mp4', 'Generate Video',
      'Stats', 'Frames', 'Delete', 'Montage Review', 'Show Zones',
    ]);
    // Icons only, and on the title's line.
    expect(bar).toHaveTextContent('');
    expect(bar.parentElement).toContainElement(screen.getByRole('heading', { name: 'Event 4242' }));
  });

  it('plays, mutes, seeks and sets the rate from the bar over the video', async () => {
    const user = userEvent.setup();
    const { fireEvent } = await import('@testing-library/react');
    stub();
    await mountAndSettle();
    const video = document.querySelector('video')!;
    const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
    const bar = within(screen.getByRole('group', { name: 'Video player' }));

    await user.click(bar.getByRole('button', { name: 'Play' }));
    expect(play).toHaveBeenCalled();
    await user.click(bar.getByRole('button', { name: 'Mute' }));
    expect(video.muted).toBe(true);
    fireEvent.change(bar.getByRole('slider', { name: 'Playback position' }), { target: { value: '12' } });
    expect(video.currentTime).toBe(12);
    // Forward rates only, as video.js is given them.
    const rate = bar.getByLabelText('Playback Rate');
    expect(within(rate).queryByRole('option', { name: '-1x' })).toBeNull();
    await user.selectOptions(rate, '2x');
    expect(useEventPlaybackStore.getState().rate).toBe(2);
    play.mockRestore();
  });

  it('pauses for an open still and resumes on close, only if it was playing', async () => {
    const user = userEvent.setup();
    const { fireEvent } = await import('@testing-library/react');
    useEventPlaybackStore.setState({ showStats: true });
    stub();
    await mountAndSettle();
    const video = document.querySelector('video')!;
    const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
    const pause = vi.spyOn(video, 'pause').mockImplementation(() => { fireEvent.pause(video); });

    await user.click(screen.getByRole('link', { name: 'Frame with the most motion' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(pause).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();

    fireEvent.play(video);
    await user.click(screen.getByRole('link', { name: 'Frame with the most motion' }));
    expect(pause).toHaveBeenCalledTimes(1);
    // The page's own keys are off behind the viewer.
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(mockNavigate).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(play).toHaveBeenCalledTimes(1);
    play.mockRestore();
    pause.mockRestore();
  });

  it('remembers the zoom level for the monitor', async () => {
    const user = userEvent.setup();
    stub();
    const first = await mountAndSettle();
    await user.click(screen.getByRole('button', { name: 'Zoom IN' }));
    await user.click(screen.getByRole('button', { name: 'Zoom IN' }));
    expect(useEventPlaybackStore.getState().zoomByMonitor).toEqual({ 1: 1.7 });
    first.unmount();

    await mountAndSettle();
    expect(screen.getByTestId('event-replay-status')).toHaveTextContent('Zoom: 1.7x');
  });
});

describe('ClassicEventDetailPage — stats and data', () => {
  it('shows the legacy stats table with the event values', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    expect(screen.queryByTestId('event-stats-panel')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Stats' }));

    const stats = screen.getByTestId('event-stats-panel');
    const row = (label: string) =>
      within(stats).getByRole('rowheader', { name: label }).closest('tr')!;
    // Legacy's rows, in its order (event.js.php eventDataStrings).
    expect(within(stats).getAllByRole('rowheader').map((th) => th.textContent)).toEqual([
      'Name', 'Monitor', 'Cause', 'Notes', 'Start Time', 'End Time', 'Duration', 'Frames', 'Score',
      'Resolution', 'Disk Space', 'Path', 'Info',
    ]);
    expect(row('Name')).toHaveTextContent(/\(Id:4242\)$/);
    expect(row('Monitor')).toHaveTextContent('(1) Front Door');
    expect(within(row('Monitor')).getByRole('link', { name: 'Live' })).toHaveAttribute('href', '/monitors/1');
    expect(within(row('Monitor')).getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/monitors/1?edit=true');
    expect(within(row('Monitor')).getByRole('link', { name: 'All Events' }).getAttribute('href'))
      .toMatch(/^\/events\?.*monitor_id=1/);
    expect(within(row('Cause')).getByText('Motion')).toBeInTheDocument();
    expect(within(row('Notes')).getByText('parcel at the door')).toBeInTheDocument();
    expect(row('Frames')).toHaveTextContent('100 Alarm:5');
    for (const link of within(row('Frames')).getAllByRole('link')) {
      expect(link).toHaveAttribute('href', '/events/4242/frames');
    }
    expect(within(row('Score')).getByRole('link', { name: 'Max:44' })).toHaveAttribute('href', '/events/4242/frames/0');
    expect(row('Score')).toHaveTextContent(/^ScoreTotal:\d+ Max:44 Avg:\d+$/);
    expect(within(row('Resolution')).getByText('1920x1080')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('event-storage')).toHaveTextContent('1.0 MB on Default'));
    expect(row('Info')).toHaveTextContent('Archived:No, Emailed:Yes');
  });

  it('renders the Event_Data rows when the backend has any', async () => {
    stub({
      eventData: [
        { id: 1, event_id: 4242, frame_id: 12, timestamp: '2026-08-21T12:00:05Z', data: '{"label":"person"}' },
      ],
    });
    await mountAndSettle();

    const table = await screen.findByTestId('event-data-table');
    // Legacy's two columns; the frame number is not one of them.
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Timestamp', 'Data']);
    expect(within(table).getByText('{"label":"person"}')).toBeInTheDocument();
  });

  it('omits the Event_Data table when there is none', async () => {
    stub();
    await mountAndSettle();
    expect(screen.queryByTestId('event-data-table')).toBeNull();
  });

  it('toggles the zones overlay', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const zones = screen.getByRole('button', { name: /^(Show|Hide) Zones$/ });
    expect(zones).toHaveAttribute('aria-pressed', 'false');
    await user.click(zones);
    expect(screen.getByRole('button', { name: /^(Show|Hide) Zones$/ })).toHaveAttribute('aria-pressed', 'true');
    // Remembered for this event's monitor only.
    expect(useEventPlaybackStore.getState().zonesByMonitor).toEqual({ 1: true });
  });
});

describe('ClassicEventDetailPage — mutations', () => {
  it('archives the event with a PATCH', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    // Legacy's two buttons: only the one that applies is live.
    const archive = screen.getByRole('button', { name: 'Archive' });
    expect(screen.getByRole('button', { name: 'Unarchive' })).toBeDisabled();
    await user.click(archive);

    await waitFor(() => expect(calls).toHaveLength(1));
    // The API client sends JSON booleans; the backend stores them as 0/1.
    expect(calls[0]).toMatchObject({ method: 'PATCH', path: '/events/4242', body: { archived: true } });
  });

  it('unarchives an archived event', async () => {
    const user = userEvent.setup();
    stub({ event: { ...EVENT, archived: 1 } });
    await mountAndSettle();

    expect(screen.getByRole('button', { name: 'Archive' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Unarchive' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toMatchObject({ archived: false });
  });

  it('saves a name / cause / notes edit', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    const cause = within(dialog).getByLabelText(/Cause/);
    await user.clear(cause);
    await user.type(cause, 'Doorbell');
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ method: 'PATCH', path: '/events/4242' });
    expect(calls[0].body).toMatchObject({ cause: 'Doorbell' });
  });

  it('deletes only after the confirm dialog is accepted', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Delete event #4242 and its recording? This cannot be undone.');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', path: '/events/4242' }]));
  });

  it('adds a tag through the chip editor', async () => {
    const user = userEvent.setup();
    let attached: unknown = null;
    stub();
    server.use(http.post('/api/v3/events-tags', async ({ request }) => {
      attached = await request.json();
      return HttpResponse.json({ id: 1, event_id: 4242, tag_id: 6 });
    }));
    await mountAndSettle();

    // The existing tag is on screen; adding one goes through the picker.
    expect(screen.getByText('person')).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('Add tag…'), 'veh');
    await user.click(await screen.findByRole('button', { name: 'vehicle' }));
    await waitFor(() => expect(attached).toEqual({ event_id: 4242, tag_id: 6 }));
  });

  it('hides the edit verbs and shows tags read-only for a view-only user', async () => {
    signIn({ iat: 0, exp: 0, user: 'viewer', perms: { events: 'View' } });
    stub();
    await mountAndSettle();

    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByText('person')).toBeInTheDocument();
    // Read-only users still get the player and the Frames link.
    expect(screen.getByRole('link', { name: 'Frames' })).toBeInTheDocument();
  });
});

describe('ClassicEventDetailPage — DVR transport', () => {
  it('disables Prev with no neighbour, and has Next say there are no more events', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    expect(screen.getByRole('button', { name: 'Previous event' })).toBeDisabled();
    // Legacy keeps Next live and answers it with "No more events".
    await user.click(screen.getByRole('button', { name: 'Next event' }));
    expect(screen.getByTestId('event-replay-message')).toHaveTextContent('No more events');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('greys Back when there is nowhere to go back to', async () => {
    canGoBack = false;
    try {
      stub();
      await mountAndSettle();
      expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    } finally {
      canGoBack = true;
    }
  });

  it('navigates to the neighbouring event when one exists', async () => {
    const user = userEvent.setup();
    stub({ neighbours: [{ ...EVENT, id: 4243, start_date_time: '2026-08-21T12:10:00Z' }] });
    await mountAndSettle();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Next event' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Next event' }));
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({
      to: '/events/$eventId', params: { eventId: '4243' },
    }));
  });

  it('drives the <video> element from the transport row', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const video = document.querySelector('video')!;
    const play = vi.spyOn(video, 'play').mockResolvedValue(undefined);
    const pause = vi.spyOn(video, 'pause').mockImplementation(() => {});
    // Fullscreen takes the player frame, not the <video>, so the zoom
    // transform and the overlays go with it.
    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      value: requestFullscreen, configurable: true, writable: true,
    });

    await user.click(dvr().getByRole('button', { name: 'Play' }));
    expect(play).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Rewind' }));
    await user.click(screen.getByRole('button', { name: 'Fast Forward' }));
    expect(video.currentTime).toBeGreaterThanOrEqual(0);

    await user.click(dvr().getByRole('button', { name: 'Fullscreen' }));
    expect(requestFullscreen).toHaveBeenCalled();

    // The element's own events feed the progress readout.
    const { fireEvent } = await import('@testing-library/react');
    Object.defineProperty(video, 'duration', { value: 30, configurable: true });
    fireEvent.loadedMetadata(video);
    video.currentTime = 12;
    fireEvent.timeUpdate(video);
    // Legacy's status line reads the progress in whole seconds.
    await waitFor(() =>
      expect(within(screen.getByTestId('event-replay-status')).getByText('12')).toBeInTheDocument(),
    );

    fireEvent.play(video);
    expect(await dvr().findByRole('button', { name: 'Pause' })).toBeInTheDocument();
    fireEvent.pause(video);
    expect(await dvr().findByRole('button', { name: 'Play' })).toBeInTheDocument();
    fireEvent.ended(video);

    play.mockRestore();
    pause.mockRestore();
  });

  it('scrubs to a frame from the progress strip', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const video = document.querySelector('video')!;
    await user.click(await screen.findByRole('button', { name: 'Next frame' }));
    await waitFor(() => expect(video.currentTime).toBeGreaterThan(0));
    await user.click(screen.getByRole('button', { name: 'Previous frame' }));
    expect(video.currentTime).toBe(0);
  });

  it('changes the replay mode and the scale', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const replay = screen.getByLabelText('Replay mode') as HTMLSelectElement;
    const other = Array.from(replay.options).find((o) => o.value !== replay.value)!;
    await user.selectOptions(replay, other.value);
    expect(useEventPlaybackStore.getState().replayMode).toBe(other.value);

    const scale = screen.getByLabelText('Scale') as HTMLSelectElement;
    const otherScale = Array.from(scale.options).find((o) => o.value !== scale.value)!;
    await user.selectOptions(scale, otherScale.value);
    expect(useEventPlaybackStore.getState().scaleByMonitor[1]).toBe(otherScale.value);
  });

  it('reloads the page from the control-bar refresh button', async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    const original = Object.getOwnPropertyDescriptor(window, 'location');
    Object.defineProperty(window, 'location', {
      value: { ...window.location, reload },
      configurable: true,
      writable: true,
    });
    try {
      stub();
      await mountAndSettle();
      await user.click(screen.getByRole('button', { name: 'Refresh' }));
      expect(reload).toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(window, 'location', original);
    }
  });

  it('toggles play/pause and mute labels from the transport row', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    expect(screen.getByRole('button', { name: 'Mute' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mute' }));
    expect(await screen.findByRole('button', { name: 'Unmute' })).toBeInTheDocument();

    // jsdom's <video> has no real media, so play() rejects; the button is
    // still wired and must not throw.
    expect(dvr().getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rewind' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fast Forward' })).toBeInTheDocument();
    expect(dvr().getByRole('button', { name: 'Fullscreen' })).toBeInTheDocument();
  });
});

describe('ClassicEventDetailPage — failure states', () => {
  it('shows the unsupported-codec overlay when the browser cannot decode', async () => {
    stub({ recommendedMode: 'hls' });
    await mountAndSettle();
    // jsdom has neither MSE nor native HLS, so the HLS recommendation lands
    // on the "unsupported" branch and the download fallback is offered.
    const overlay = await screen.findByTestId('event-unsupported-overlay');
    expect(overlay).toHaveTextContent('This video codec is not supported in this browser.');
    expect(within(overlay).getByRole('link', { name: 'Download Video' })).toBeInTheDocument();
  });

  it('shows the empty message when the event is gone', async () => {
    stub({ event: null });
    await mount();
    expect(await screen.findByText('Event was not found.')).toBeInTheDocument();
  });

  it('renders an alert when the event query 500s', async () => {
    stub();
    server.use(http.get('/api/v3/events/:id', () =>
      HttpResponse.json({ kind: 'DATABASE_ERROR', error_message: 'boom' }, { status: 500 })));
    await mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
  });

  it('renders an alert when the backend is unreachable', async () => {
    stub();
    server.use(http.get('/api/v3/events/:id', () => HttpResponse.error()));
    await mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the server.');
  });

  it('renders legacy\'s error view when the event is forbidden', async () => {
    stub();
    server.use(http.get('/api/v3/events/:id', () =>
      HttpResponse.json({ kind: 'FORBIDDEN', error_message: 'nope' }, { status: 403 })));
    await mount();
    expect(await screen.findByText('You do not have permissions to access this resource.')).toBeInTheDocument();
  });

  it('renders legacy\'s error view for an event that does not exist', async () => {
    stub();
    server.use(http.get('/api/v3/events/:id', () =>
      HttpResponse.json({ kind: 'NOT_FOUND', error_message: 'MESSAGE not found' }, { status: 404 })));
    await mount(99999999);
    const error = await screen.findByTestId('event-error');
    expect(within(error).getByRole('heading', { name: 'ZoneMinder Error' })).toBeInTheDocument();
    expect(error).toHaveTextContent('Please contact your administrator for details.');
    expect(screen.queryByText(/MESSAGE not found/)).toBeNull();
  });

  it('renders nothing at all when signed out', async () => {
    useAuthStore.setState({ accessToken: null, refreshToken: null, isAuthenticated: false, user: null });
    stub();
    const { container } = await mount();
    expect(container).toBeEmptyDOMElement();
  });
});

describe('ClassicEventDetailPage — delete flow', () => {
  const NEXT = { ...EVENT, id: 4243, start_date_time: '2026-08-21T12:10:00Z' };

  it('plays the next event after a confirmed delete', async () => {
    const user = userEvent.setup();
    stub({ neighbours: [NEXT] });
    await mountAndSettle();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next event' })).toBeEnabled());

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', path: '/events/4242' }]));
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({
      to: '/events/$eventId', params: { eventId: '4243' },
    }));
  });

  it('stays put with "No more events" when the deleted event was the last', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByTestId('event-replay-message')).toHaveTextContent('No more events');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('deletes without the confirmation on a shift-click', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.keyboard('{/Shift}');

    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', path: '/events/4242' }]));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refuses to delete an archived event and says why', async () => {
    const user = userEvent.setup();
    stub({ event: { ...EVENT, archived: 1 } });
    await mountAndSettle();

    const del = screen.getByRole('button', { name: 'Delete' });
    expect(del).toBeDisabled();
    expect(del).toHaveAttribute('title', 'You cannot delete an archived event.');

    // The keyboard route is closed too.
    await user.keyboard('{Delete}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('ClassicEventDetailPage — frame stepping', () => {
  it('steps by Length / Frames seconds, and only while paused', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    const video = document.querySelector('video')!;
    vi.spyOn(video, 'play').mockResolvedValue(undefined);
    vi.spyOn(video, 'pause').mockImplementation(() => {});

    // 30 s over 100 frames = 0.3 s per frame.
    const forward = screen.getByRole('button', { name: 'Step Forward' });
    expect(forward).toBeEnabled();
    await user.click(forward);
    expect(video.currentTime).toBeCloseTo(0.3, 5);
    await user.click(screen.getByRole('button', { name: 'Step Back' }));
    expect(video.currentTime).toBeCloseTo(0, 5);

    const { fireEvent } = await import('@testing-library/react');
    fireEvent.play(video);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Step Forward' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Step Back' })).toBeDisabled();
  });
});

describe('ClassicEventDetailPage — replay modes', () => {
  async function endPlayback() {
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.ended(document.querySelector('video')!);
  }

  it('counts the real gap down before playing the next event', async () => {
    useEventPlaybackStore.setState({ replayMode: 'all' });
    stub({ neighbours: [{ ...EVENT, id: 4243, start_date_time: '2026-08-21T12:01:30Z' }] });
    await mountAndSettle();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next event' })).toBeEnabled());

    await endPlayback();
    // End 12:00:30, next start 12:01:30 — one minute of wall clock.
    expect(await screen.findByTestId('event-replay-message'))
      .toHaveTextContent('00:01:00 to next event.');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('goes straight on when the next event began before this one ended', async () => {
    useEventPlaybackStore.setState({ replayMode: 'all' });
    stub({ neighbours: [{ ...EVENT, id: 4243, start_date_time: '2026-08-21T12:00:15Z' }] });
    await mountAndSettle();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next event' })).toBeEnabled());

    await endPlayback();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({
      params: { eventId: '4243' },
    })));
    expect(screen.queryByTestId('event-replay-message')).toBeNull();
  });

  it('shows "No more events" at the end of a replay run', async () => {
    useEventPlaybackStore.setState({ replayMode: 'gapless' });
    stub();
    await mountAndSettle();

    await endPlayback();
    expect(await screen.findByTestId('event-replay-message')).toHaveTextContent('No more events');
  });

  it('starts playing when the event opens, as legacy\'s <video autoplay> does', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    stub();
    await mountAndSettle();
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(document.querySelector('video')!.getAttribute('src')).toContain('/events/4242/stream/video.mp4');
    play.mockRestore();
  });

  it.each(['gapless', 'all'] as const)('keeps playing on the next event in replay mode %s', async (mode) => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    useEventPlaybackStore.setState({ replayMode: mode });
    // Back to back, so `all` has no gap to count down either.
    stub({ neighbours: [{ ...EVENT, id: 4243, start_date_time: '2026-08-21T12:00:30Z' }] });
    const view = await mountAndSettle();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next event' })).toBeEnabled());
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));

    await endPlayback();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({
      params: { eventId: '4243' },
    })));
    // The router lands on the next event: same page, new id.
    const { default: Page } = await import('./events.detail');
    view.rerender(<Page eventId={4243} />);
    await waitFor(() => expect(document.querySelector('video')!.getAttribute('src'))
      .toContain('/events/4243/stream/video.mp4'));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
    play.mockRestore();
  });

  it('attaches the next event\'s source even when its /info answers before the event', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    stub();
    const view = await mountAndSettle();
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    // The player unmounts while 4243 loads; its /info lands first.
    server.use(http.get('/api/v3/events/:id', async ({ params }) => {
      await new Promise((r) => setTimeout(r, 50));
      return HttpResponse.json({ ...EVENT, id: Number(params.id) });
    }));
    const { default: Page } = await import('./events.detail');
    view.rerender(<Page eventId={4243} />);
    await waitFor(() => expect(document.querySelector('video')!.getAttribute('src'))
      .toContain('/events/4243/stream/video.mp4'));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(2));
    play.mockRestore();
  });

  it('leaves the player alone in replay mode None', async () => {
    useEventPlaybackStore.setState({ replayMode: 'none' });
    stub({ neighbours: [{ ...EVENT, id: 4243, start_date_time: '2026-08-21T12:10:00Z' }] });
    await mountAndSettle();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next event' })).toBeEnabled());

    await endPlayback();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.queryByTestId('event-replay-message')).toBeNull();
  });
});

describe('ClassicEventDetailPage — permissions', () => {
  it('hides the Zones toggle without System View', async () => {
    signIn({ iat: 0, exp: 0, user: 'op', perms: { events: 'Edit', system: 'None' } });
    stub();
    await mountAndSettle();
    expect(screen.queryByRole('button', { name: /^(Show|Hide) Zones$/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Stats' })).toBeInTheDocument();
  });
});

describe('ClassicEventDetailPage — the picture and its overlay', () => {
  it('offers zoom, fullscreen, watch and edit over the player', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();

    const overlay = screen.getByTestId('player-overlay-controls');
    expect(within(overlay).getByRole('link', { name: 'Open watch page' }))
      .toHaveAttribute('href', '/monitors/1');
    expect(within(overlay).getByRole('link', { name: 'Edit monitor' }))
      .toHaveAttribute('href', '/monitors/1?edit=true');

    // Zoom Out is unavailable until there is something to zoom back out of.
    expect(within(overlay).getByRole('button', { name: 'Zoom OUT' })).toBeDisabled();
    await user.click(within(overlay).getByRole('button', { name: 'Zoom IN' }));
    expect(within(overlay).getByRole('button', { name: 'Zoom OUT' })).toBeEnabled();

    const status = screen.getByTestId('event-replay-status');
    expect(status).toHaveTextContent('Zoom: 1.3x');

    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      value: requestFullscreen, configurable: true, writable: true,
    });
    await user.click(within(overlay).getByRole('button', { name: 'Open full screen' }));
    expect(requestFullscreen).toHaveBeenCalled();
  });

  it('hides Edit monitor without monitor edit rights', async () => {
    signIn({ iat: 0, exp: 0, user: 'op', perms: { events: 'Edit', monitors: 'View', system: 'Edit' } });
    stub();
    await mountAndSettle();

    const overlay = screen.getByTestId('player-overlay-controls');
    expect(within(overlay).getByRole('link', { name: 'Open watch page' })).toBeInTheDocument();
    expect(within(overlay).queryByRole('link', { name: 'Edit monitor' })).toBeNull();
  });

  it('sets the volume from the slider beside Mute, unmuting on the way up', async () => {
    stub();
    await mountAndSettle();
    const { fireEvent } = await import('@testing-library/react');
    const video = document.querySelector('video')!;
    video.muted = true;
    fireEvent.change(screen.getByLabelText('Volume'), { target: { value: '0.4' } });
    expect(video.volume).toBeCloseTo(0.4);
    expect(video.muted).toBe(false);
  });

  it('reads Mode from the transport, not from the replay-mode select', async () => {
    stub();
    await mountAndSettle();
    const { fireEvent } = await import('@testing-library/react');
    const video = document.querySelector('video')!;

    const status = screen.getByTestId('event-replay-status');
    expect(status).toHaveTextContent('Mode: Paused');

    fireEvent.play(video);
    await waitFor(() => expect(screen.getByTestId('event-replay-status')).toHaveTextContent('Mode: Replay'));
  });
});

describe('ClassicEventDetailPage — codec', () => {
  it('forces the container the operator picks', async () => {
    const user = userEvent.setup();
    stub({ recommendedMode: 'hls' });
    await mountAndSettle();

    const select = screen.getByLabelText('Codec') as HTMLSelectElement;
    expect(select.value).toBe('auto');
    await user.selectOptions(select, 'mp4');

    expect(useEventPlaybackStore.getState().codec).toBe('mp4');
    await waitFor(() =>
      expect(document.querySelector('video')!.getAttribute('src'))
        .toContain('/api/v3/events/4242/stream/video.mp4'),
    );
  });
});

describe('ClassicEventDetailPage — tag shortcuts', () => {
  it('attaches the first free tag then moves to the next event', async () => {
    const user = userEvent.setup();
    let attached: unknown = null;
    stub({ neighbours: [{ ...EVENT, id: 4243, start_date_time: '2026-08-21T12:10:00Z' }] });
    server.use(
      http.post('/api/v3/events-tags', async ({ request }) => {
        attached = await request.json();
        return HttpResponse.json({ ok: true });
      }),
    );
    await mountAndSettle();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apply the last tag, then play the next event' })).toBeEnabled());

    await user.click(screen.getByRole('button', { name: 'Apply the last tag, then play the next event' }));

    // `person` is already on the event, so `vehicle` is the first free tag.
    await waitFor(() => expect(attached).toEqual({ event_id: 4242, tag_id: 6 }));
    expect(mockNavigate).toHaveBeenCalledWith(expect.objectContaining({
      to: '/events/$eventId', params: { eventId: '4243' },
    }));
  });

  it('puts the caret in the tag box on ArrowDown and tags on Ctrl+ArrowDown', async () => {
    const user = userEvent.setup();
    let attached: unknown = null;
    stub();
    server.use(
      http.post('/api/v3/events-tags', async ({ request }) => {
        attached = await request.json();
        return HttpResponse.json({ ok: true });
      }),
    );
    await mountAndSettle();
    await screen.findByTestId('tag-input');

    await user.keyboard('{ArrowDown}');
    expect(screen.getByTestId('tag-input')).toHaveFocus();
    // …and opens the dropdown on an empty input, as legacy's showDropdown does.
    expect(within(await screen.findByTestId('tag-suggestions')).getByText('vehicle')).toBeInTheDocument();

    // Typing targets are exempt from the shortcuts, so step back off first.
    await user.click(document.body);
    await user.keyboard('{Control>}{ArrowDown}{/Control}');
    await waitFor(() => expect(attached).toEqual({ event_id: 4242, tag_id: 6 }));
  });
});

describe('ClassicEventDetailPage — files, export and video', () => {
  it('prints the Path row and links Max to the frame zm-api names', async () => {
    stub({ event: { ...EVENT, path: '/var/cache/zoneminder/events/1/2026-08-21/4242', max_score_frame_id: 17 } });
    await mountAndSettle();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Stats' }));
    expect(await screen.findByTestId('event-path')).toHaveTextContent('/var/cache/zoneminder/events/1/2026-08-21/4242');
    expect(screen.getByRole('link', { name: 'Max:44' })).toHaveAttribute('href', '/events/4242/frames/17');
  });

  it('warns, as legacy does, when the audit finds no files for the event', async () => {
    stub({ event: { ...EVENT, path: '/var/cache/zoneminder/events/1/2026-08-21/4242' }, missing: [4242] });
    await mountAndSettle();
    expect(await screen.findByTestId('event-missing-files')).toHaveTextContent(
      'Event was not found at /var/cache/zoneminder/events/1/2026-08-21/4242. It is unlikely that playback will be possible.',
    );
    // One audit request, over exactly the event's own window and monitor.
    expect(auditCalls).toHaveLength(1);
    const q = new URLSearchParams(auditCalls[0]);
    expect(Object.fromEntries(q)).toEqual({ start: '2026-08-21T12:00:00Z', end: '2026-08-21T12:00:30Z', monitor_id: '1' });
  });

  it('says nothing when the files are there', async () => {
    stub();
    await mountAndSettle();
    await waitFor(() => expect(auditCalls).toHaveLength(1));
    expect(screen.queryByTestId('event-missing-files')).toBeNull();
  });

  it('Export opens the export dialog on this event', async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    await user.click(screen.getByRole('button', { name: 'Export' }));
    const dialog = await screen.findByRole('dialog', { name: 'Export Options' });
    expect(dialog).toHaveTextContent('Export the following 1 event:');
    expect(within(dialog).getByText('Front Door')).toBeInTheDocument();
  });

  it("Generate Video opens the video dialog with the event's files", async () => {
    const user = userEvent.setup();
    stub();
    await mountAndSettle();
    await user.click(screen.getByRole('button', { name: 'Generate Video' }));
    const dialog = await screen.findByRole('dialog', { name: 'Video' });
    expect(await within(dialog).findByText('4242-video.mp4')).toBeInTheDocument();
    // The footer's Close, as legacy's modal-footer has one beside the corner ×.
    await user.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    expect(screen.queryByRole('dialog', { name: 'Video' })).toBeNull();
  });
});
