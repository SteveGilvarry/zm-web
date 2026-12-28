/** The zone editor for a monitor on zm-next, through the zones page. */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeMonitor } from '@/test/fixtures';

vi.mock('@/hooks/useRefreshingSnapshot', () => ({ useRefreshingSnapshot: () => null }));
setupMockServer();

const ZONE = {
  id: 7, monitor_id: 1, name: 'Driveway', type: 'Active', units: 'Pixels',
  coords: '100,100 500,100 500,400 100,400', num_coords: 4, area: 120000,
  // Zmc would refuse this: a blob zone with no areas at all.
  check_method: 'Blobs', alarm_rgb: 16711680, min_pixel_threshold: 25, max_pixel_threshold: 90,
  min_alarm_pixels: null, max_alarm_pixels: null, filter_x: 3, filter_y: 3,
  min_filter_pixels: null, max_filter_pixels: null, min_blob_pixels: null, max_blob_pixels: null,
  min_blobs: 1, max_blobs: 4, overload_frames: 2, extend_alarm_frames: 0,
};
let sent: { method: string; body: Record<string, unknown> }[];
let asked: number;

function serve(stored: boolean) {
  server.use(http.get('/api/v3/monitors/:id/pipeline', () => {
    asked += 1;
    return HttpResponse.json({ monitor_id: 1, stored, graph: { plugins: [] } });
  }));
}

beforeEach(() => {
  sent = [];
  asked = 0;
  server.use(
    http.get('/api/v3/monitors/:id/zones', () =>
      HttpResponse.json({ items: [ZONE], total: 1, per_page: 50, current_page: 1, last_page: 1 })),
    http.put('/api/v3/zones/:id', async ({ request }) => {
      sent.push({ method: 'PUT', body: await request.json() as Record<string, unknown> });
      return HttpResponse.json(ZONE);
    }),
    http.post('/api/v3/monitors/:id/zones', async ({ request }) => {
      sent.push({ method: 'POST', body: await request.json() as Record<string, unknown> });
      return HttpResponse.json(ZONE, { status: 201 });
    }),
  );
});

function open(zid: string, engine: object, skin: 'modern' | 'classic' = 'modern') {
  db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', width: 1920, height: 1080, ...engine });
  renderRoute(`/monitors/1/zones?zid=${zid}`, { skin });
}

describe('ZoneEditor and zm-next', () => {
  it.each([
    ['an older zm-api', {}],
    ['a monitor on zmc', { capture_engine: 'zmc', zmnext_available: true }],
  ])('is unchanged for %s', async (_name, engine) => {
    serve(false);
    open('7', engine);
    expect(await screen.findByLabelText('Check Method', {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Preset')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Measure object' })).toBeInTheDocument();
    expect(screen.queryByText(/zm-next/)).not.toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it('shows the one threshold zm-next reads, and saves no other', async () => {
    serve(false);
    open('7', { capture_engine: 'zm-next' });
    const threshold = await screen.findByLabelText('Min Pixel Threshold', {}, { timeout: 5_000 });
    expect(threshold).toHaveValue(25);
    for (const label of ['Check Method', 'Preset', 'Alarm Colour', 'Overload Frame Ignore Count']) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: 'Measure object' })).not.toBeInTheDocument();
    await userEvent.clear(threshold);
    await userEvent.type(threshold, '30');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].method).toBe('PUT');
    expect(sent[0].body.min_pixel_threshold).toBe(30);
    expect(Object.keys(sent[0].body).sort()).toEqual(['coords', 'min_pixel_threshold', 'name', 'type', 'units']);
  });

  it('adds a zone without asking for thresholds zm-next ignores', async () => {
    serve(false);
    open('new', { capture_engine: 'zm-next' });
    await screen.findByLabelText('Min Pixel Threshold', {}, { timeout: 5_000 });
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].method).toBe('POST');
    expect(sent[0].body).not.toHaveProperty('check_method');
  });

  it('shows everything when a pipeline is stored, since that may use it', async () => {
    serve(true);
    open('7', { capture_engine: 'zm-next' });
    await screen.findByLabelText('Check Method', {}, { timeout: 5_000 });
    await waitFor(() => expect(asked).toBeGreaterThan(0));
    expect(screen.getByLabelText('Check Method')).toBeInTheDocument();
    expect(screen.queryByLabelText('Min Pixel Threshold')).not.toBeInTheDocument();
  });

  it.each(['modern', 'classic'] as const)('says a privacy zone hides nothing while a pipeline is stored, in %s', async (skin) => {
    serve(true);
    open('7', { capture_engine: 'zm-next' }, skin);
    const type = await screen.findByLabelText('Type', {}, { timeout: 5_000 });
    await waitFor(() => expect(asked).toBeGreaterThan(0));
    expect(screen.queryByText(/This zone hides nothing/)).not.toBeInTheDocument();
    await userEvent.selectOptions(type, 'Privacy');
    expect(await screen.findByText(/This zone hides nothing/)).toBeInTheDocument();
    expect(screen.queryByText(/Region is blacked out/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Stages' })).toHaveAttribute('href', '/monitors/1/pipeline');
  });

  it('says nothing of the kind while the monitor follows its settings', async () => {
    serve(false);
    open('7', { capture_engine: 'zm-next' });
    await userEvent.selectOptions(await screen.findByLabelText('Type', {}, { timeout: 5_000 }), 'Privacy');
    await waitFor(() => expect(asked).toBeGreaterThan(0));
    expect(screen.queryByText(/This zone hides nothing/)).not.toBeInTheDocument();
  });
});
