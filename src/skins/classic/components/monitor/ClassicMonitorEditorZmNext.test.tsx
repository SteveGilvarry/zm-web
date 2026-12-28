/** The classic monitor and zone editors for a monitor on zm-next. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeMonitor, makeZone } from '@/test/fixtures';

vi.mock('@/hooks/useRefreshingSnapshot', () => ({ useRefreshingSnapshot: () => null }));
setupMockServer();

const NOTE = /This monitor runs on zm-next/;
const OTHER_ENGINES: [string, object][] = [
  ['an older zm-api', {}],
  ['a monitor on zmc', { capture_engine: 'zmc', zmnext_available: true }],
];
const ZONE = makeZone({
  id: 7, monitor_id: 1, name: 'Driveway', type: 'Active', units: 'Pixels',
  coords: '100,100 500,100 500,400 100,400', num_coords: 4, area: 120_000,
  check_method: 'Blobs', min_pixel_threshold: 25, max_pixel_threshold: 90,
});

let saved: Record<string, unknown>[];
let asked: number;
let stored: boolean;

beforeEach(() => {
  HTMLMediaElement.prototype.load = () => {};
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  saved = [];
  asked = 0;
  stored = false;
  const save = async ({ request }: { request: Request }) => {
    saved.push(await request.json() as Record<string, unknown>);
    return HttpResponse.json({ ...db.monitors[0], ...ZONE, id: 1 });
  };
  server.use(
    http.patch('/api/v3/monitors/:id', save),
    http.put('/api/v3/zones/:id', save),
    http.get('/api/v3/monitors/:id/zones', () =>
      HttpResponse.json({ items: [ZONE], total: 1, per_page: 50, current_page: 1, last_page: 1 })),
    http.get('/api/v3/monitors/:id/pipeline', () => {
      asked += 1;
      return HttpResponse.json({ monitor_id: 1, stored, graph: { plugins: [] } });
    }),
  );
});

function open(path: string, engine: object) {
  db.monitors[0] = makeMonitor({ id: 1, name: 'Front Door', type: 'Ffmpeg', width: 1920, height: 1080, capturing: 'None', ...engine });
  renderRoute(path, { skin: 'classic' });
}

describe('the classic monitor editor', () => {
  const rail = () => screen.findByRole('navigation', { name: 'Monitor tabs' }, { timeout: 5_000 });
  const tabs = async () => within(await rail()).getAllByRole('button').map((b) => b.textContent);

  it.each(OTHER_ENGINES)('is unchanged for %s', async (_name, engine) => {
    open('/monitors/1?edit=true', engine);
    expect(await tabs()).toEqual(expect.arrayContaining(['Buffers', 'Timestamp', 'MQTT']));
    await userEvent.click(within(await rail()).getByRole('button', { name: 'Analysis' }));
    expect(screen.getByText('Linked Monitors')).toBeInTheDocument();
    expect(screen.queryByText(/zm-next/)).not.toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it('leaves out what zm-next ignores, headings included, and says so', async () => {
    open('/monitors/1?edit=true', { capture_engine: 'zm-next' });
    const names = await tabs();
    for (const gone of ['Buffers', 'Timestamp', 'MQTT']) expect(names).not.toContain(gone);
    expect(names).toContain('Zones');
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    await userEvent.click(within(await rail()).getByRole('button', { name: 'Analysis' }));
    expect(screen.getByText('Motion detection')).toBeInTheDocument();
    for (const gone of ['Linked Monitors', 'Audio detection', 'Other']) expect(screen.queryByText(gone)).not.toBeInTheDocument();
  });

  it('changes a detection setting and saves it with the rest', async () => {
    const put: unknown[] = [];
    server.use(
      http.get('/api/v3/zmnext/plugins', () => HttpResponse.json({ plugins: [{
        kind: 'decode_detect', schema: { properties: { conf_threshold: { type: 'number', title: 'Minimum confidence' } } },
      }] })),
      http.get('/api/v3/zmnext/models', () => HttpResponse.json({ models: [] })),
      http.get('/api/v3/monitors/:id/detection', () =>
        HttpResponse.json({ settings: {}, effective: { conf_threshold: 0.35 }, in_use: true })),
      http.put('/api/v3/monitors/:id/detection', async ({ request }) => {
        put.push(await request.json());
        return HttpResponse.json({});
      }),
    );
    open('/monitors/1?edit=true', { capture_engine: 'zm-next', analysing: 'Always' });
    await userEvent.click(within(await rail()).getByRole('button', { name: 'Analysis' }));
    await userEvent.type(await screen.findByLabelText('Minimum confidence'), '0.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toEqual([{ conf_threshold: 0.5 }]));
    expect(saved).toEqual([]);
  });

  it('saves only what was changed, past hidden values its checks would refuse', async () => {
    open('/monitors/1?edit=true', { capture_engine: 'zm-next', section_length: 5, image_buffer_count: 1, recording: 'Always' });
    const name = await screen.findByDisplayValue('Front Door', {}, { timeout: 5_000 });
    await userEvent.clear(name);
    await userEvent.type(name, 'Gate');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual([{ name: 'Gate' }]));
  });
});

describe('the classic zone editor', () => {
  it.each(OTHER_ENGINES)('is unchanged for %s', async (_name, engine) => {
    open('/monitors/1/zones?zid=7', engine);
    expect(await screen.findByLabelText('Check Method', {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Preset')).toBeInTheDocument();
    expect(screen.getByLabelText('Min/Max Pixel Threshold (max)')).toBeInTheDocument();
    expect(screen.queryByText(/zm-next/)).not.toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it('shows the one threshold zm-next reads, and saves no other', async () => {
    open('/monitors/1/zones?zid=7', { capture_engine: 'zm-next' });
    const threshold = await screen.findByLabelText('Min Pixel Threshold', {}, { timeout: 5_000 });
    expect(threshold).toHaveValue(25);
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    for (const label of ['Check Method', 'Preset', 'Alarm Colour', 'Filter width', 'Min/Max Blobs (min)', 'Overload Frame Ignore Count']) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /smallest object/ })).not.toBeInTheDocument();
    await userEvent.clear(threshold);
    await userEvent.type(threshold, '30');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(Object.keys(saved[0]).sort()).toEqual(['coords', 'min_pixel_threshold', 'name', 'type', 'units']);
  });

  it('shows everything when a pipeline is stored, since that may use it', async () => {
    stored = true;
    open('/monitors/1/zones?zid=7', { capture_engine: 'zm-next' });
    await screen.findByLabelText('Check Method', {}, { timeout: 5_000 });
    await waitFor(() => expect(asked).toBeGreaterThan(0));
    expect(screen.getByLabelText('Check Method')).toBeInTheDocument();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});
