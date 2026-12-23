/** Classic Scan Network page: legacy `?view=add_monitors` as far as `/discovery` serves it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { renderWithProviders } from '@/test/render';
import { server, setupMockServer } from '@/test/msw/server';
import { makeMonitor } from '@/test/fixtures';
import { useAuthStore } from '@/stores/auth';
import type { UserClaims } from '@/types';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, params, search, ...rest }: {
    children: ReactNode; to: string; params: { monitorId: string }; search: { edit: boolean };
  }) => <a href={`${to.replace('$monitorId', params.monitorId)}?edit=${search.edit}`} {...rest}>{children}</a>,
}));

const { ClassicAddMonitors } = await import('./AddMonitors');

setupMockServer();

const camera = (ip: string, name: string, monitor_id: number | null = null) => ({
  endpoint_reference: `urn:${ip}`, xaddrs: [`http://${ip}/onvif/device_service`], types: [], name,
  hardware: 'HW', location: null, monitor_id,
});
const profile = (token: string, uri: string | null) => ({
  token, name: token, encoding: 'H264', width: 1920, height: 1080, stream_uri: uri,
});

let probes = 0;
let inspected: Array<{ xaddr: string; username: string; password: string }> = [];

function network(cameras: unknown[], byIp: Record<string, unknown>) {
  server.use(
    http.get('/api/v3/manufacturers', () => HttpResponse.json({
      items: [{ id: 1, name: 'Hikvision' }, { id: 2, name: 'Dahua' }], total: 2, per_page: 500, current_page: 1, last_page: 1,
    })),
    http.post('/api/v3/discovery/probe', () => { probes++; return HttpResponse.json(cameras); }),
    http.post('/api/v3/discovery/inspect', async ({ request }) => {
      const body = await request.json() as (typeof inspected)[number];
      inspected.push(body);
      const found = byIp[new URL(body.xaddr).hostname];
      return found
        ? HttpResponse.json({ device_service: body.xaddr, ...(found as object) })
        : HttpResponse.json({ message: 'Unauthorized by camera' }, { status: 422 });
    }),
  );
}

const TWO = [camera('192.168.1.100', 'Drive cam'), camera('192.168.1.20', 'Gate cam')];
const TWO_INSPECTED = {
  '192.168.1.100': { manufacturer: 'HIKVISION', model: 'DS-1', profiles: [profile('main', 'rtsp://192.168.1.100:554/main'), profile('sub', 'rtsp://192.168.1.100:554/sub')] },
  '192.168.1.20': { manufacturer: 'Dahua', model: 'IPC', profiles: [profile('main', 'rtsp://192.168.1.20:554/main')] },
};

function signIn(monitors: 'Edit' | 'Create' | 'View') {
  useAuthStore.setState({
    accessToken: 't', refreshToken: 't', isAuthenticated: true,
    user: { iat: 0, exp: 0, user: 'admin', perms: { monitors } } as unknown as UserClaims,
  });
}

beforeEach(() => { probes = 0; inspected = []; signIn('Create'); });

function open(monitors = [makeMonitor({ id: 5, name: 'Driveway', path: 'rtsp://u:p@192.168.1.100:554/main' })]) {
  const onAdd = vi.fn();
  renderWithProviders(<ClassicAddMonitors monitors={monitors} hidden={false} onAdd={onAdd} onBack={() => {}} />);
  return onAdd;
}
const urls = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[2].textContent);

describe('ClassicAddMonitors', () => {
  it('scans on open: one row per stream, Edit for one in use and Add for the rest', async () => {
    network(TWO, TWO_INSPECTED);
    const onAdd = open();
    const edit = await screen.findByRole('link', { name: 'Edit Driveway' });
    expect(edit).toHaveAttribute('href', '/monitors/5?edit=true');
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Name', 'IP Address', 'URL', 'Manufacturer', 'Model', 'Width', 'Height', 'Codec', 'Monitor', 'Add / Edit',
    ]);
    // The substream of the same camera is not in use, so it can be added.
    expect(screen.getAllByRole('button', { name: 'Add Drive cam' })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Add Gate cam' }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({
      type: 'Ffmpeg', path: 'rtsp://192.168.1.20:554/main', name: 'Gate cam', width: 1920,
    }));
    expect(probes).toBe(1);
  });

  it("offers Edit by zm-api's own match when no stream address matches", async () => {
    network([camera('192.168.1.20', 'Gate cam', 5)], TWO_INSPECTED);
    open([makeMonitor({ id: 5, name: 'Old gate', path: 'http://192.168.1.20/video.mjpg' })]);
    expect(await screen.findByRole('link', { name: 'Edit Old gate' })).toBeInTheDocument();
  });

  it('sorts IP addresses by number and filters by manufacturer without a new scan', async () => {
    network(TWO, TWO_INSPECTED);
    open();
    await screen.findByText('rtsp://192.168.1.20:554/main');
    await userEvent.click(screen.getByRole('button', { name: 'IP Address' }));
    expect(urls()[0]).toBe('rtsp://192.168.1.20:554/main');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Manufacturer' }), 'Hikvision');
    expect(urls()).toEqual(['rtsp://192.168.1.100:554/main', 'rtsp://192.168.1.100:554/sub']);
    expect(probes).toBe(1);
  });

  it('says why a camera could not be read, then reads it with the login typed', async () => {
    network([TWO[1]], {});
    open();
    expect(await screen.findByText(/Could not read this camera: .*Unauthorized by camera/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Gate cam' })).toBeNull();

    network([TWO[1]], TWO_INSPECTED);
    await userEvent.type(screen.getByLabelText('Camera Username'), 'root');
    await userEvent.type(screen.getByLabelText('Camera Password'), 'pw{Enter}');
    expect(await screen.findByRole('button', { name: 'Add Gate cam' })).toBeInTheDocument();
    expect(inspected.at(-1)).toMatchObject({ username: 'root', password: 'pw' });
  });

  it('reads the one camera at a typed IP address instead of probing', async () => {
    network([], TWO_INSPECTED);
    open();
    await screen.findByText('No matching records found');
    await userEvent.type(screen.getByLabelText('Camera IP Address'), '192.168.1.20{Enter}');
    expect(await screen.findByText('rtsp://192.168.1.20:554/main')).toBeInTheDocument();
    expect(inspected.map((i) => i.xaddr)).toEqual(['http://192.168.1.20/onvif/device_service']);
    expect(probes).toBe(1);
  });

  it('lists the rows of an imported CSV, with Edit for a stream already in use', async () => {
    network([], {});
    const onAdd = open();
    await screen.findByText('No matching records found');
    await userEvent.click(screen.getByRole('button', { name: 'Import CSV' }));
    const dialog = screen.getByRole('dialog', { name: 'Import Monitors FROM CSV' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('No file was uploaded.');

    const csv = 'Name,URL,Group\nPorch,rtsp://10.0.0.9/a,MN1\nDrive,rtsp://192.168.1.100:554/main,\n';
    await userEvent.upload(within(dialog).getByLabelText('CSV file'), new File([csv], 'cams.csv', { type: 'text/csv' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('link', { name: 'Edit Driveway' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Groups in the file are not applied.');
    await userEvent.click(screen.getByRole('button', { name: 'Add Porch' }));
    expect(onAdd).toHaveBeenCalledWith({ type: 'Ffmpeg', path: 'rtsp://10.0.0.9/a', name: 'Porch' });
  });

  it('offers no Add and no Import without Create', async () => {
    signIn('Edit');
    network(TWO, TWO_INSPECTED);
    open();
    expect(await screen.findByRole('link', { name: 'Edit Driveway' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import CSV' })).toBeNull();
  });
});
