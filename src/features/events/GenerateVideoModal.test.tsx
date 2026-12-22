import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { EventVideo, MediaJob } from '@/api/eventVideos';
import { renderWithProviders } from '@/test/render';
import { makeMediaJob } from '@/test/fixtures';
import { useAuthStore } from '@/stores/auth';
import type { ZmEvent } from '@/types';
import { GenerateVideoModal } from './GenerateVideoModal';

// RequirePerm asks /me; a 404 leaves it on the token's claims.
const server = setupServer(
  http.get('/api/v3/me', () => HttpResponse.json({ kind: 'NOT_FOUND' }, { status: 404 })),
);
beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'tok', refreshToken: 'tok',
    // No `perms` claim: every feature reads as Edit (pre-RBAC token).
    user: { user: 'admin', iat: 0, exp: 0 } as never, isAuthenticated: true,
  });
  server.listen({ onUnhandledFrame: 'warn' });
});
afterEach(() => server.resetHandlers());
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

const event = { id: 7, monitor_id: 1, width: 2688, height: 1520, name: 'Event 7' } as ZmEvent;
const recorded: EventVideo = { name: '7-video.h264.mp4', format: 'mp4', size_bytes: 2048, recorded: true };
const made: EventVideo = { name: '7-r0_5-S640x362.mp4', format: 'mp4', size_bytes: 4096, recorded: false, rate: 0.5, size: '640x362' };

/** `MediaJobResponse`, what a 202 carries. */
const job = makeMediaJob({ id: 41, event_id: 7 });

/** Answer `GET /jobs/41` with each job in turn, repeating the last; counts the polls. */
function stubJob(sequence: MediaJob[]) {
  const seen = { calls: 0 };
  server.use(http.get('/api/v3/jobs/41', () =>
    HttpResponse.json(sequence[Math.min(seen.calls++, sequence.length - 1)])));
  return seen;
}

function stubConfigs(rows: Record<string, string> = { ZM_OPT_FFMPEG: '1', ZM_FFMPEG_FORMATS: 'mp4* avi 3gp**' }) {
  server.use(http.get('/api/v3/configs', () => HttpResponse.json({
    items: Object.entries(rows).map(([name, value]) => ({ name, value })),
    total: 1, per_page: 1000, current_page: 1, last_page: 1,
  })));
}

function stubFiles(sequence: EventVideo[][]) {
  let call = 0;
  server.use(http.get('/api/v3/events/7/videos', () =>
    HttpResponse.json(sequence[Math.min(call++, sequence.length - 1)])));
}

const open = (variant: 'classic' | 'modern' = 'classic') => renderWithProviders(
  <GenerateVideoModal isOpen onClose={() => {}} event={event} variant={variant} pollIntervalMs={1} />,
);

describe('GenerateVideoModal', () => {
  it('lists the files with legacy\'s columns; the recording has no Delete', async () => {
    stubConfigs();
    stubFiles([[recorded, made]]);
    open();
    const table = await screen.findByTestId('video-files');
    await within(table).findByText('7-video.h264.mp4');
    const rows = within(table).getAllByRole('row');
    expect(within(rows[0]).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(
      ['Filename', 'Size', 'Rate', 'Scale', 'Action'],
    );
    expect(rows[1]).toHaveTextContent('2.00kB');
    expect(within(rows[1]).queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(rows[2]).toHaveTextContent('1/2x');
    expect(rows[2]).toHaveTextContent('640x362');
    expect(within(rows[2]).getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href', '/api/v3/events/7/videos/7-r0_5-S640x362.mp4?token=tok',
    );
  });

  it('says so when there are no files', async () => {
    stubConfigs();
    stubFiles([[]]);
    open();
    expect(await screen.findByText('No Video Files Found')).toBeInTheDocument();
  });

  it('queues the job with the picked options, follows /jobs/{id} until done, then links the file (zm-api#191, #195)', async () => {
    const user = userEvent.setup();
    stubConfigs();
    stubFiles([[recorded], [recorded, made]]);
    let body: unknown = null;
    server.use(http.post('/api/v3/events/7/videos', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json(job, { status: 202 });
    }));
    const jobPolls = stubJob([
      makeMediaJob({ id: 41, event_id: 7, status: 'running' }),
      makeMediaJob({ id: 41, event_id: 7, status: 'done', output: made.name }),
    ]);
    open('modern');
    await screen.findByText('7-video.h264.mp4');
    // The starred format is the default.
    await waitFor(() => expect(screen.getByLabelText('Video Format')).toHaveValue('mp4'));
    await user.selectOptions(screen.getByLabelText('Frame Rate'), '1/2x');
    await user.selectOptions(screen.getByLabelText('Video Size'), 'Max 640px');
    await user.selectOptions(screen.getByLabelText('Transform'), 'Grayscale');
    await user.click(screen.getByLabelText('Overwrite Existing'));
    await user.click(screen.getByRole('button', { name: 'Generate Video' }));

    const done = await screen.findByText(/Export Succeeded/);
    expect(body).toEqual({ format: 'mp4', rate: 0.5, size: '640x362', transform: 'greyscale', overwrite: true });
    // Polled the job the POST returned until it was done, and no further.
    expect(jobPolls.calls).toBe(2);
    expect(within(done).getByRole('link', { name: made.name })).toHaveAttribute(
      'href', '/api/v3/events/7/videos/7-r0_5-S640x362.mp4?token=tok',
    );
    // The file list is read again and shows the new file.
    expect(await screen.findByRole('button', { name: '7-r0_5-S640x362.mp4' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('classic offers video.php\'s scales, 1/4x to 4x, and sends the scale', async () => {
    const user = userEvent.setup();
    stubConfigs();
    stubFiles([[recorded, { ...made, name: '7-r1-s0_5.mp4', rate: 1, scale: 0.5, size: null }]]);
    let body: unknown = null;
    server.use(http.post('/api/v3/events/7/videos', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json(job, { status: 202 });
    }));
    stubJob([makeMediaJob({ id: 41, event_id: 7, status: 'done', output: made.name })]);
    open('classic');
    const size = await screen.findByLabelText('Video Size');
    expect(within(size).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['1/4x', '1/2x', '3/4x', '1x', '1.5x', '2x', '3x', '4x']);
    expect(size).toHaveDisplayValue('1x');
    // The files table names a scale the same way.
    expect((await screen.findByText('7-r1-s0_5.mp4')).closest('tr')).toHaveTextContent('1/2x');

    await user.selectOptions(size, '3/4x');
    await user.click(screen.getByRole('button', { name: 'Generate Video' }));
    await waitFor(() => expect(body).toMatchObject({ scale: 0.75 }));
    expect(body).not.toHaveProperty('size');
  });

  it('shows the job\'s own error text when it fails', async () => {
    const user = userEvent.setup();
    stubConfigs();
    stubFiles([[recorded]]);
    server.use(http.post('/api/v3/events/7/videos', () => HttpResponse.json(job, { status: 202 })));
    stubJob([makeMediaJob({ id: 41, event_id: 7, status: 'failed', error: 'ffmpeg exited with status 1' })]);
    open('modern');
    await screen.findByText('7-video.h264.mp4');
    await user.click(screen.getByRole('button', { name: 'Generate Video' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Export Failed: ffmpeg exited with status 1');
    expect(screen.getByRole('button', { name: 'Generate Video' })).toBeEnabled();
  });

  it('keeps following a long-running job, Generate disabled and no alert, until it is done', async () => {
    const user = userEvent.setup();
    stubConfigs();
    stubFiles([[recorded], [recorded, made]]);
    server.use(http.post('/api/v3/events/7/videos', () => HttpResponse.json(job, { status: 202 })));
    // `running` until released, which comes after more polls than the old cap of 40 allowed.
    let released = false;
    let polls = 0;
    server.use(http.get('/api/v3/jobs/41', () => {
      polls++;
      return HttpResponse.json(released
        ? makeMediaJob({ id: 41, event_id: 7, status: 'done', output: made.name })
        : makeMediaJob({ id: 41, event_id: 7, status: 'running' }));
    }));
    open('modern');
    await screen.findByText('7-video.h264.mp4');
    await user.click(screen.getByRole('button', { name: 'Generate Video' }));

    await waitFor(() => expect(polls).toBeGreaterThan(45));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Generate Video' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Generating Video');

    released = true;
    const done = await screen.findByText(/Export Succeeded/);
    const settled = polls;
    expect(within(done).getByRole('link', { name: made.name })).toHaveAttribute(
      'href', '/api/v3/events/7/videos/7-r0_5-S640x362.mp4?token=tok',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Generate Video' })).toBeEnabled();
    // A done job is not polled again.
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(polls).toBe(settled);
  });

  it('on a box without /jobs/{id}, Generate turns disabled with the route in its title and no error shows', async () => {
    const user = userEvent.setup();
    stubConfigs();
    stubFiles([[recorded]]);
    server.use(
      http.post('/api/v3/events/7/videos', () => HttpResponse.json(job, { status: 202 })),
      http.get('/api/v3/jobs/:id', () =>
        HttpResponse.json({ kind: 'NOT_FOUND_ERROR', error_message: 'Not found' }, { status: 404 })),
    );
    open();
    await screen.findByText('7-video.h264.mp4');
    await user.click(screen.getByRole('button', { name: 'Generate Video' }));
    const button = screen.getByRole('button', { name: 'Generate Video' });
    await waitFor(() => expect(button).toHaveAttribute('title', expect.stringContaining('GET /api/v3/jobs/{id}')));
    expect(button).toBeDisabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reports a refused job (the box answers 500 while its jobs table is missing)', async () => {
    const user = userEvent.setup();
    stubConfigs();
    stubFiles([[recorded]]);
    server.use(http.post('/api/v3/events/7/videos', () =>
      HttpResponse.json({ kind: 'DATABASE_ERROR', error_message: 'A database error occurred' }, { status: 500 })));
    open();
    await screen.findByText('7-video.h264.mp4');
    await user.click(screen.getByRole('button', { name: 'Generate Video' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Export Failed');
  });

  it('deletes a generated file and plays one when its name is clicked', async () => {
    const user = userEvent.setup();
    stubConfigs();
    stubFiles([[recorded, made], [recorded]]);
    let deleted = '';
    server.use(http.delete('/api/v3/events/7/videos/:name', ({ params }) => {
      deleted = String(params.name);
      return new HttpResponse(null, { status: 204 });
    }));
    const { container } = open();
    await user.click(await screen.findByRole('button', { name: '7-r0_5-S640x362.mp4' }));
    expect(container.ownerDocument.querySelector('video')).toHaveAttribute(
      'src', '/api/v3/events/7/videos/7-r0_5-S640x362.mp4?token=tok',
    );
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(deleted).toBe('7-r0_5-S640x362.mp4'));
    await waitFor(() => expect(screen.queryByRole('button', { name: '7-r0_5-S640x362.mp4' })).toBeNull());
    expect(container.ownerDocument.querySelector('video')).toBeNull();
  });

  it('disables Generate when ffmpeg is off (legacy opt_ffmpeg)', async () => {
    stubConfigs({ ZM_OPT_FFMPEG: '0', ZM_FFMPEG_FORMATS: 'mp4*' });
    stubFiles([[recorded]]);
    open();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Generate Video' })).toBeDisabled());
  });
});
