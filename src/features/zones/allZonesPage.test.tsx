/**
 * `/zones` (legacy `?view=zones` with no monitor) in both skins, through the
 * real router: a picture and a zone table per monitor, and every verb going
 * to the monitor it sits under.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { setupMockServer, server, db } from '@/test/msw/server';
import { makeMonitor, makeZone } from '@/test/fixtures';

setupMockServer();

const SKINS = [
  { skin: 'modern', add: 'Add zone', del: 'Delete marked (1)' },
  { skin: 'classic', add: 'Add New Zone', del: 'Delete' },
] as const;

beforeEach(() => {
  db.monitors = [makeMonitor({ id: 1, name: 'Front Door' }), makeMonitor({ id: 2, name: 'Driveway' })];
  db.zones = [
    makeZone({ id: 1, monitor_id: 1, name: 'Porch' }),
    makeZone({ id: 2, monitor_id: 2, name: 'Gate' }),
  ];
});
afterEach(() => { vi.restoreAllMocks(); });

const section = (name: string) => screen.findByRole('region', { name }, { timeout: 5_000 });

describe.each(SKINS)('all zones — $skin', ({ skin, add, del }) => {
  it('shows each monitor its own picture and zones', async () => {
    renderRoute('/zones', { skin });
    const front = await section('Front Door');
    const drive = await section('Driveway');
    expect(await within(front).findByRole('button', { name: 'Porch' })).toBeInTheDocument();
    expect(within(front).queryByRole('button', { name: 'Gate' })).toBeNull();
    expect(within(await within(drive).findByRole('table', { name: 'Zones of Driveway' }))
      .getByRole('button', { name: 'Gate' })).toBeInTheDocument();
    expect(within(front).getByTestId('zones-picture')).toBeInTheDocument();
    await waitFor(() => expect(within(front).getByTestId('zones-stream-status')).toHaveTextContent('Connected'));
  });

  it('opens a zone in the editor on its own monitor', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/zones', { skin });
    await user.click(await within(await section('Driveway')).findByRole('button', { name: 'Gate' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors/2/zones'));
    expect(router.state.location.search).toEqual({ zid: 2 });
  });

  it('adds a zone to the monitor whose button was pressed', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/zones', { skin });
    await user.click(within(await section('Driveway')).getByRole('button', { name: add }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/monitors/2/zones'));
    expect(router.state.location.search).toEqual({ zid: 'new' });
  });

  it('deletes only what is marked, after a confirm', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    renderRoute('/zones', { skin });
    const drive = await section('Driveway');
    await user.click(await within(drive).findByLabelText('Mark Gate'));
    await user.click(within(drive).getByRole('button', { name: del }));
    expect(confirm).toHaveBeenCalledOnce();
    await waitFor(() => expect(within(drive).queryByRole('button', { name: 'Gate' })).toBeNull());
    expect(db.zones.map((z) => z.name)).toEqual(['Porch']);
  });

  it('asks for no per-monitor alarm state, which the limiter has no room for', async () => {
    const asked = vi.fn();
    server.use(http.get('/api/v3/monitor-status/:id', () => {
      asked();
      return HttpResponse.json({ monitor_id: 1, status: 'Connected', alarm_state: 'Idle' });
    }));
    renderRoute('/zones', { skin });
    await within(await section('Driveway')).findByRole('button', { name: 'Gate' });
    expect(asked).not.toHaveBeenCalled();
  });

  it('keeps the other monitors when one monitor\'s zones fail to load', async () => {
    server.use(http.get('/api/v3/monitors/2/zones', () => HttpResponse.json({ error_message: 'boom' }, { status: 500 })));
    renderRoute('/zones', { skin });
    expect(await within(await section('Driveway')).findByRole('alert')).toBeInTheDocument();
    expect(await within(await section('Front Door')).findByRole('button', { name: 'Porch' })).toBeInTheDocument();
  });

  it('says so when there are no monitors', async () => {
    db.monitors = [];
    renderRoute('/zones', { skin });
    expect(await screen.findByText('No monitors', {}, { timeout: 5_000 })).toBeInTheDocument();
  });

  it('gives someone who cannot edit monitors no working Add', async () => {
    renderRoute('/zones', { skin, perms: { monitors: 'View' } });
    const button = within(await section('Driveway')).queryByRole('button', { name: add });
    if (skin === 'classic') expect(button).toBeDisabled(); // legacy greys it
    else expect(button).toBeNull();
  });
});
