/**
 * `/monitors/edit?ids=…` through the real router, in both skins: legacy's
 * multi-monitor page (`views/monitors.php`).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';

import { renderRoute } from '@/test/renderRoute';
import { db, server, setupMockServer } from '@/test/msw/server';
import { makeMonitor, makeServer, makeStorage } from '@/test/fixtures';
import { monitorIdsParam, parseMonitorIds } from './monitorIds';

setupMockServer();

let patches: Array<{ id: number; body: Record<string, unknown> }> = [];
let refuse = new Set<number>();

beforeEach(() => {
  patches = [];
  refuse = new Set();
  db.servers = [makeServer({ id: 3, name: 'node-3' })];
  db.storage = [makeStorage({ id: 1, name: 'Default' }), makeStorage({ id: 2, name: 'Archive' })];
  const base = { server_id: 3, storage_id: 1, analysing: 'Always', recording: 'OnMotion', importance: 'Normal' };
  db.monitors = [
    makeMonitor({ ...base, id: 1, name: 'Front Door', capturing: 'Always' }),
    makeMonitor({ ...base, id: 2, name: 'Garage', capturing: 'None' }),
    makeMonitor({ ...base, id: 3, name: 'Shed', capturing: 'None' }),
  ];
  server.use(
    http.patch('/api/v3/monitors/:id', async ({ params, request }) => {
      const id = Number(params.id);
      const body = (await request.json()) as Record<string, unknown>;
      patches.push({ id, body });
      if (refuse.has(id)) return HttpResponse.json({ message: 'camera is busy' }, { status: 422 });
      const m = db.monitors.find((x) => x.id === id)!;
      Object.assign(m, body);
      return HttpResponse.json(m);
    }),
  );
});

const values = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => o.textContent);

describe.each(['classic', 'modern'] as const)('multi-monitor edit, %s skin', (skin) => {
  const home = skin === 'classic' ? '/' : '/monitors';

  it('is its own page, naming the monitors, with Unchanged only where they differ', async () => {
    renderRoute('/monitors/edit?ids=1,2', { skin });
    const capturing = await screen.findByRole('combobox', { name: 'Capturing' });
    expect(capturing).toHaveValue('unchanged');
    expect(values(capturing)).toEqual(['Unchanged', 'None', 'On Demand', 'Always']);

    const recording = screen.getByRole('combobox', { name: 'Recording' });
    expect(recording).toHaveValue('OnMotion');
    expect(values(recording)).not.toContain('Unchanged');

    expect(screen.getAllByRole('combobox').filter((c) => c.closest('form'))
      .map((c) => c.id && document.querySelector(`label[for="${c.id}"]`)?.textContent || c.closest('label')?.querySelector('span')?.textContent))
      .toEqual(['Server', 'Storage', 'Capturing', 'Analysing', 'Recording', 'Importance']);

    expect(screen.getByRole('link', { name: '1 Front Door' })).toHaveAttribute('href', '/monitors/1?edit=true');
    expect(screen.getByRole('link', { name: '2 Garage' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '3 Shed' })).not.toBeInTheDocument();
  });

  it('patches only what changed on each monitor, then leaves', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/monitors/edit?ids=1,2', { skin });
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Capturing' }), 'Always');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Server' }), 'None');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(home));
    // Monitor 1 already captures Always, so only its server is sent.
    expect(patches).toEqual([
      { id: 1, body: { server_id: 0 } },
      { id: 2, body: { server_id: 0, capturing: 'Always' } },
    ]);
  });

  it('names the monitors a partial failure left out, and a retry sends only those', async () => {
    const user = userEvent.setup();
    refuse = new Set([2]);
    const { router } = renderRoute('/monitors/edit?ids=1,2,3', { skin });
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Recording' }), 'Always');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('2 Garage: camera is busy');
    expect(alert).not.toHaveTextContent('Front Door');
    expect(alert).not.toHaveTextContent('Shed');
    expect(router.state.location.pathname).toBe('/monitors/edit');
    expect(patches.map((p) => p.id)).toEqual([1, 2, 3]);

    patches = [];
    refuse = new Set();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(home));
    expect(patches).toEqual([{ id: 2, body: { recording: 'Always' } }]);
  });

  it('Cancel leaves without saving', async () => {
    const user = userEvent.setup();
    const { router } = renderRoute('/monitors/edit?ids=1,2', { skin });
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(home));
    expect(patches).toEqual([]);
  });

  it('says so when no monitor is left to edit, and refuses a grant without Edit', async () => {
    const gone = renderRoute('/monitors/edit?ids=77', { skin });
    expect(await screen.findByText('None of these monitors exist any more.')).toBeInTheDocument();
    gone.unmount();
    renderRoute('/monitors/edit?ids=1,2', { skin, perms: { monitors: 'View' } });
    expect(await screen.findByText('You do not have permission to view this.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });
});

describe('monitor ids in the URL', () => {
  it('reads a list, a number and an array, and writes one id bare', () => {
    expect(parseMonitorIds('1,2,x,-3,2')).toEqual([1, 2]);
    expect(parseMonitorIds(4)).toEqual([4]);
    expect(parseMonitorIds([4, '5'])).toEqual([4, 5]);
    expect(parseMonitorIds(undefined)).toEqual([]);
    expect(monitorIdsParam([4])).toBe(4);
    expect(monitorIdsParam([4, 5])).toBe('4,5');
    expect(monitorIdsParam([])).toBeUndefined();
  });
});
