/**
 * Console RESTART (1.39.59 `restartMonitor`, actions/console.php
 * `restartMonitors`): restart each selected monitor's capture daemon. zm-api
 * names daemons by command line, so the zmc for monitor 1 is `zmc -m 1`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import { restartPlan, useRestartMonitors } from './restartMonitors';

const DAEMONS = [
  { id: 'zmc -m 1', name: 'zmc -m 1', state: 'running', restart_count: 0, monitor_id: 1 },
  { id: 'zmcontrol.pl --id 1', name: 'zmcontrol.pl --id 1', state: 'running', restart_count: 0, monitor_id: 1 },
  { id: 'zmc -m 2', name: 'zmc -m 2', state: 'stopped', restart_count: 0, monitor_id: 2 },
  { id: 'zmfilter.pl --filter_id=1 --daemon', name: 'zmfilter.pl --filter_id=1 --daemon', state: 'running', restart_count: 0 },
];

const mon = (id: number, name: string, type = 'Ffmpeg') => ({ id, name, type });

describe('restartPlan', () => {
  it('picks each monitor\'s zmc and nothing else', () => {
    expect(restartPlan(DAEMONS, [mon(1, 'Front'), mon(2, 'Drive')])).toEqual({
      daemonIds: ['zmc -m 1', 'zmc -m 2'],
      missing: [],
    });
  });

  it('skips a WebSite monitor, which has no capture daemon, as legacy does', () => {
    expect(restartPlan(DAEMONS, [mon(1, 'Front', 'WebSite')])).toEqual({ daemonIds: [], missing: [] });
  });

  it('reports a monitor zm-api lists no capture daemon for', () => {
    expect(restartPlan(DAEMONS, [mon(1, 'Front'), mon(9, 'Garage')])).toEqual({
      daemonIds: ['zmc -m 1'],
      missing: ['Garage'],
    });
  });
});

const server = setupServer();
let posted: string[] = [];
beforeAll(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', user: null, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  posted = [];
  useToastStore.getState().clear();
  vi.restoreAllMocks();
});
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

function stub(status = 200) {
  server.use(
    http.get('/api/v3/daemons', () => HttpResponse.json({ daemons: DAEMONS })),
    http.post('/api/v3/daemons/:id/restart', ({ request }) => {
      posted.push(new URL(request.url).pathname);
      return status === 200
        ? HttpResponse.json({ success: true, message: 'restarted' })
        : HttpResponse.json({ kind: 'INTERNAL', error_message: 'zmc would not start' }, { status });
    }),
  );
}

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { ...renderHook(() => useRestartMonitors(), { wrapper }), invalidate };
}

const toasts = () => useToastStore.getState().toasts.map((t) => `${t.tone}: ${t.message}`);

describe('useRestartMonitors', () => {
  it('confirms, then posts one restart per selected monitor\'s zmc', async () => {
    stub();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { result, invalidate } = mount();
    act(() => result.current.requestRestart([mon(1, 'Front'), mon(2, 'Drive')]));

    expect(confirm).toHaveBeenCalledWith('Restart capture on Front, Drive?');
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(posted.sort()).toEqual(['/api/v3/daemons/zmc%20-m%201/restart', '/api/v3/daemons/zmc%20-m%202/restart']);
    await waitFor(() => expect(toasts()).toEqual(['success: Restarting 2 monitors']));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['daemons'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['monitorStatuses'] });
  });

  it('posts nothing when the confirm is dismissed', () => {
    stub();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { result } = mount();
    act(() => result.current.requestRestart([mon(1, 'Front')]));
    // requestRestart returns before any request when the confirm says no.
    expect(posted).toEqual([]);
    expect(result.current.isPending).toBe(false);
  });

  it('restart posts at once with no confirm (the classic console, as legacy)', async () => {
    stub();
    const confirm = vi.spyOn(window, 'confirm');
    const { result } = mount();
    act(() => result.current.restart([mon(1, 'Front')]));
    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(posted).toEqual(['/api/v3/daemons/zmc%20-m%201/restart']));
  });

  it('restart does nothing with no monitor selected', () => {
    const { result } = mount();
    act(() => result.current.restart([]));
    expect(posted).toEqual([]);
    expect(result.current.isPending).toBe(false);
  });

  it('does nothing with no monitor selected', () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { result } = mount();
    act(() => result.current.requestRestart([]));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('names a monitor without a capture daemon instead of claiming it restarted', async () => {
    stub();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { result } = mount();
    act(() => result.current.requestRestart([mon(1, 'Front'), mon(9, 'Garage')]));
    await waitFor(() => expect(toasts()).toEqual([
      'success: Restarting 1 monitor',
      'error: No capture daemon for Garage',
    ]));
    expect(posted).toEqual(['/api/v3/daemons/zmc%20-m%201/restart']);
  });

  it('shows the API error when a restart fails', async () => {
    stub(500);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { result } = mount();
    act(() => result.current.requestRestart([mon(1, 'Front')]));
    await waitFor(() => expect(toasts()).toEqual(['error: zmc would not start']));
  });
});
