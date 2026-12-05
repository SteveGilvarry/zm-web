import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { useAuthStore } from '@/stores/auth';
import { resolveManufacturer, resolveModel } from './relationLookups';

const page = <T,>(items: T[]) => ({ items, total: items.length, per_page: 500, current_page: 1, last_page: 1 });

const server = setupServer(
  http.get('/api/v3/manufacturers', () => HttpResponse.json(page([{ id: 3, name: 'Axis' }]))),
  http.get('/api/v3/models', ({ request }) => {
    const m = new URL(request.url).searchParams.get('manufacturer_id');
    return HttpResponse.json(page(m === '3' ? [{ id: 5, name: 'P1375', manufacturer_id: 3 }] : []));
  }),
);
beforeAll(() => {
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', user: { iat: 0, exp: 0, user: 'admin' }, isAuthenticated: true });
  server.listen();
});
afterEach(() => server.resetHandlers());
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe('resolveManufacturer', () => {
  it('reuses a manufacturer whose name matches without case', async () => {
    expect(await resolveManufacturer(client(), 'axis')).toBe(3);
  });

  it('creates one when no name matches', async () => {
    let posted: unknown = null;
    server.use(http.post('/api/v3/manufacturers', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({ id: 9, name: 'Reolink' }, { status: 201 });
    }));
    expect(await resolveManufacturer(client(), 'Reolink')).toBe(9);
    expect(posted).toEqual({ name: 'Reolink' });
  });
});

describe('resolveModel', () => {
  it('reuses a model under the same manufacturer', async () => {
    expect(await resolveModel(client(), 'P1375', 3)).toBe(5);
  });

  it('creates the model under the given manufacturer when that one has none by the name', async () => {
    let posted: unknown = null;
    server.use(http.post('/api/v3/models', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({ id: 21, name: 'P1375', manufacturer_id: 9 }, { status: 201 });
    }));
    expect(await resolveModel(client(), 'P1375', 9)).toBe(21);
    expect(posted).toEqual({ name: 'P1375', manufacturer_id: 9 });
  });
});
