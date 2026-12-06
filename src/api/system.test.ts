import { describe, expect, it, beforeAll, afterAll, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import {
  getVersion,
  getDaemons,
  getDaemon,
  startDaemon,
  stopDaemon,
  restartDaemon,
  getSystemStatus,
  systemStartup,
  systemShutdown,
  systemRestart,
  getServerStats,
  statNumber,
  getHealthCheck,
  systemLogRotate,
  getAlarmSoundUrl,
} from './system';
import { useAuthStore } from '@/stores/auth';

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', user: null, isAuthenticated: true,
  });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => server.resetHandlers());
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

describe('getVersion', () => {
  it('GETs /host/getVersion and returns the shape verbatim', async () => {
    server.use(
      http.get('/api/v3/host/getVersion', () =>
        HttpResponse.json({ version: '1.36.0', api_version: '3.0', db_version: '1.36.0' }),
      ),
    );
    const out = await getVersion();
    expect(out.version).toBe('1.36.0');
    expect(out.api_version).toBe('3.0');
  });
});

describe('getDaemons / getDaemon', () => {
  it('getDaemons returns the wrapper with .daemons array', async () => {
    server.use(
      http.get('/api/v3/daemons', () =>
        HttpResponse.json({ daemons: [{ name: 'zmc', running: true }] }),
      ),
    );
    const out = await getDaemons();
    expect(out.daemons).toHaveLength(1);
  });

  it('getDaemon GETs /daemons/{name}', async () => {
    let receivedName: string | undefined;
    server.use(
      http.get('/api/v3/daemons/:name', ({ params }) => {
        receivedName = params.name as string;
        return HttpResponse.json({ id: 'zmc', name: 'zmc', state: 'running' });
      }),
    );
    const out = await getDaemon('zmc');
    expect(receivedName).toBe('zmc');
    expect(out.state).toBe('running');
  });
});

describe('startDaemon / stopDaemon / restartDaemon', () => {
  it('startDaemon POSTs /daemons/{name}/start', async () => {
    let url = '';
    server.use(
      http.post('/api/v3/daemons/zma/start', ({ request }) => {
        url = request.url;
        return HttpResponse.json({});
      }),
    );
    await startDaemon('zma');
    expect(url).toContain('/api/v3/daemons/zma/start');
  });

  it('stopDaemon POSTs /daemons/{name}/stop', async () => {
    let hit = false;
    server.use(
      http.post('/api/v3/daemons/zma/stop', () => {
        hit = true;
        return HttpResponse.json({});
      }),
    );
    await stopDaemon('zma');
    expect(hit).toBe(true);
  });

  it('restartDaemon POSTs /daemons/{name}/restart', async () => {
    let hit = false;
    server.use(
      http.post('/api/v3/daemons/zma/restart', () => {
        hit = true;
        return HttpResponse.json({});
      }),
    );
    await restartDaemon('zma');
    expect(hit).toBe(true);
  });

  it('encodes a daemon id that carries its arguments, as zm-api lists them', async () => {
    // zm-api names a capture daemon by its command line: `zmc -m 1`, and a
    // filter `zmfilter.pl --filter_id=1 --daemon`. A `/` or `?` in one would
    // otherwise split the path.
    const paths: string[] = [];
    server.use(
      http.post('/api/v3/daemons/:id/:verb', ({ request }) => {
        paths.push(new URL(request.url).pathname);
        return HttpResponse.json({ success: true, message: 'ok' });
      }),
      http.get('/api/v3/daemons/:id', ({ request }) => {
        paths.push(new URL(request.url).pathname);
        return HttpResponse.json({ id: 'a/b?c', name: 'a/b?c', state: 'running' });
      }),
    );
    await restartDaemon('zmc -m 1');
    await startDaemon('a/b?c');
    await stopDaemon('a/b?c');
    await getDaemon('a/b?c');
    expect(paths).toEqual([
      '/api/v3/daemons/zmc%20-m%201/restart',
      '/api/v3/daemons/a%2Fb%3Fc/start',
      '/api/v3/daemons/a%2Fb%3Fc/stop',
      '/api/v3/daemons/a%2Fb%3Fc',
    ]);
  });
});

describe('getSystemStatus / systemStartup / systemShutdown / systemRestart / systemLogRotate', () => {
  it('getSystemStatus returns running + stats', async () => {
    server.use(
      http.get('/api/v3/system/status', () =>
        HttpResponse.json({
          running: true,
          daemons: ['zmc'],
          stats: {
            cpu_load: 0.5, cpu_usage_percent: 12,
            total_mem: 1, free_mem: 1, total_swap: 0, free_swap: 0,
            total_disk: 10, used_disk: 4, free_disk: 6, disk_usage_percent: 40,
          },
        }),
      ),
    );
    const out = await getSystemStatus();
    expect(out.running).toBe(true);
    expect(out.stats?.disk_usage_percent).toBe(40);
  });

  it('systemStartup / systemShutdown / systemRestart / systemLogRotate POST their respective endpoints', async () => {
    const hits: string[] = [];
    server.use(
      http.post('/api/v3/system/startup', () => { hits.push('startup'); return HttpResponse.json({}); }),
      http.post('/api/v3/system/shutdown', () => { hits.push('shutdown'); return HttpResponse.json({}); }),
      http.post('/api/v3/system/restart', () => { hits.push('restart'); return HttpResponse.json({}); }),
      http.post('/api/v3/system/logrot', () => { hits.push('logrot'); return HttpResponse.json({}); }),
    );
    await systemStartup();
    await systemShutdown();
    await systemRestart();
    await systemLogRotate();
    expect(hits).toEqual(['startup', 'shutdown', 'restart', 'logrot']);
  });
});

describe('getServerStats / getHealthCheck', () => {
  it('getServerStats returns the paginated page and forwards paging params', async () => {
    let search = '';
    server.use(
      http.get('/api/v3/server-stats', ({ request }) => {
        search = new URL(request.url).search;
        return HttpResponse.json({
          items: [{ id: 1, server_id: 0, time_stamp: '2026-06-02T00:00:00+00:00', cpu_load: '1.7' }],
          total: 1441, per_page: 1, current_page: 1441, last_page: 1441,
        });
      }),
    );
    const out = await getServerStats({ page: 1441, page_size: 1 });
    expect(search).toBe('?page=1441&page_size=1');
    expect(out.total).toBe(1441);
    expect(out.items[0].cpu_load).toBe('1.7');
  });

  it('statNumber reads the string percentages', () => {
    expect(statNumber('40.2')).toBe(40.2);
    expect(statNumber(3)).toBe(3);
    expect(statNumber(null)).toBeNull();
    expect(statNumber('')).toBeNull();
    expect(statNumber('n/a')).toBeNull();
  });

  it('getHealthCheck returns {status}', async () => {
    server.use(
      http.get('/api/v3/server/health_check', () =>
        HttpResponse.json({ status: 'ok' }),
      ),
    );
    const out = await getHealthCheck();
    expect(out.status).toBe('ok');
  });
});

describe('getAlarmSoundUrl', () => {
  it('carries the token in the query, since an <audio> element cannot send a header', () => {
    expect(getAlarmSoundUrl('snap.ogg', 'a/b')).toBe('/api/v3/system/sounds/snap.ogg?token=a%2Fb');
  });

  it('escapes the file name and omits the query without a token', () => {
    expect(getAlarmSoundUrl('my alarm.ogg')).toBe('/api/v3/system/sounds/my%20alarm.ogg');
  });
});
