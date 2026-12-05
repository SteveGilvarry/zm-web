/**
 * List Matches reads term dates in the server's zone when ZM_TIMEZONE names
 * one, whatever zone the viewer is in, and sends real UTC instants.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import type { FilterAstQuery, FilterQuery } from '@/api/filters';
import { useFilterPreview } from './useFilterPreview';

const API = '/api/v3';
const server = setupServer();
const bodies: FilterAstQuery[] = [];

function locale(timezone: string | null) {
  return http.get(`${API}/system/locale`, () => HttpResponse.json({
    timezone, utc_offset: '+00:00', utc_offset_seconds: 0, date_format: '', datetime_format: '', time_format: '',
  }));
}
const preview = http.post(`${API}/filters/preview`, async ({ request }) => {
  bodies.push(await request.json() as FilterAstQuery);
  return HttpResponse.json({ items: [], total: 0, per_page: 50, current_page: 1, last_page: 1 });
});

beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', user: { user: 'admin', iat: 0, exp: 0 } as never, isAuthenticated: true,
  });
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  bodies.length = 0;
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const sentValue = (b: FilterAstQuery) => {
  const where = b.where as { rules: Array<{ value?: unknown }> };
  return where.rules[0].value;
};

const query = (val: string): FilterQuery => ({ terms: [{ attr: 'StartDateTime', op: '>=', val }] });

describe('useFilterPreview in the server zone', () => {
  it.each([
    ['America/Los_Angeles', '2026-12-06T15:00:00Z'], // UTC-8
    ['Australia/Melbourne', '2026-12-05T20:00:00Z'], // UTC+11
    ['UTC', '2026-12-06T07:00:00Z'],
  ])('ZM_TIMEZONE=%s sends 2026-12-06 07:00 as %s', async (zone, expected) => {
    server.use(locale(zone), preview);
    renderHook(() => useFilterPreview(query('2026-12-06 07:00'), { monitors: [], enabled: true }), { wrapper });
    await waitFor(() => expect(bodies.map(sentValue)).toContain(expected));
  });

  it('a relative value is the real instant, whatever the server zone', async () => {
    server.use(locale('Pacific/Kiritimati'), preview);
    const before = Date.now();
    renderHook(() => useFilterPreview(query('-2 hours'), { monitors: [], enabled: true }), { wrapper });
    await waitFor(() => expect(bodies.length).toBeGreaterThan(0));
    const sent = Date.parse(String(sentValue(bodies[bodies.length - 1])));
    expect(Math.abs(sent - (before - 2 * 3_600_000))).toBeLessThan(5_000);
  });
});
