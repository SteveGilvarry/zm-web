import { describe, expect, it, beforeAll, afterAll, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { createCronJob, deleteCronJob, listCronJobs, updateCronJob } from './cronJobs';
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

const JOB = { id: 4, name: 'nightly', command: '/bin/true', schedule: '0 3 * * *', server_id: null, enabled: true };
const INSTALLED = { state: 'installed', lines: ['0 3 * * * /bin/true'] };

describe('cron jobs API', () => {
  it('lists the tasks as a plain array', async () => {
    server.use(http.get('/api/v3/cron-jobs', () => HttpResponse.json([JOB])));
    expect(await listCronJobs()).toEqual([JOB]);
  });

  it('POSTs a new task and returns the saved job with the crontab outcome', async () => {
    let body: unknown;
    server.use(http.post('/api/v3/cron-jobs', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ job: JOB, crontab: INSTALLED }, { status: 201 });
    }));
    const out = await createCronJob({ name: 'nightly', command: '/bin/true', schedule: '0 3 * * *', server_id: null, enabled: false });
    expect(body).toEqual({ name: 'nightly', command: '/bin/true', schedule: '0 3 * * *', server_id: null, enabled: false });
    expect(out.crontab.state).toBe('installed');
  });

  it('PATCHes one task', async () => {
    let body: unknown;
    server.use(http.patch('/api/v3/cron-jobs/4', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({ job: { ...JOB, enabled: false }, crontab: INSTALLED });
    }));
    const out = await updateCronJob(4, { enabled: false });
    expect(body).toEqual({ enabled: false });
    expect(out.job.enabled).toBe(false);
  });

  it('DELETEs one task and hands back the crontab outcome', async () => {
    server.use(http.delete('/api/v3/cron-jobs/4', () =>
      HttpResponse.json({ state: 'failed', lines: [], message: 'no crontab' })));
    expect(await deleteCronJob(4)).toEqual({ state: 'failed', lines: [], message: 'no crontab' });
  });

  it('gives null when the delete answers with no body', async () => {
    server.use(http.delete('/api/v3/cron-jobs/4', () => new HttpResponse(null, { status: 204 })));
    expect(await deleteCronJob(4)).toBeNull();
  });
});
