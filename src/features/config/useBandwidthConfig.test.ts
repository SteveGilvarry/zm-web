import { describe, expect, it, beforeAll, afterAll, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { bandwidthConfigName, useBandwidthConfig } from './useBandwidthConfig';

describe('bandwidthConfigName', () => {
  it('maps the profile to the H, M or L option', () => {
    expect(bandwidthConfigName('VIEWING_TIMEOUT', 'high')).toBe('ZM_WEB_H_VIEWING_TIMEOUT');
    expect(bandwidthConfigName('VIEWING_TIMEOUT', 'medium')).toBe('ZM_WEB_M_VIEWING_TIMEOUT');
    expect(bandwidthConfigName('VIEWING_TIMEOUT', 'low')).toBe('ZM_WEB_L_VIEWING_TIMEOUT');
  });

  it('treats a missing or unknown profile as high', () => {
    expect(bandwidthConfigName('REFRESH_LOGS', '')).toBe('ZM_WEB_H_REFRESH_LOGS');
    expect(bandwidthConfigName('REFRESH_LOGS', 'turbo')).toBe('ZM_WEB_H_REFRESH_LOGS');
    expect(bandwidthConfigName('REFRESH_LOGS', ' Medium ')).toBe('ZM_WEB_M_REFRESH_LOGS');
  });
});

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', user: null, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => server.resetHandlers());
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
}

function configs(rows: Record<string, string>) {
  const items = Object.entries(rows).map(([name, value], i) => ({ id: i + 1, name, value }));
  server.use(http.get('/api/v3/configs', () =>
    HttpResponse.json({ items, total: items.length, per_page: 1000, current_page: 1, last_page: 1 })));
}

describe('useBandwidthConfig', () => {
  it('reads the option of ZM_BANDWIDTH_DEFAULT', async () => {
    configs({
      ZM_BANDWIDTH_DEFAULT: 'low',
      ZM_WEB_H_VIEWING_TIMEOUT: '600',
      ZM_WEB_L_VIEWING_TIMEOUT: '120',
    });
    const { result } = renderHook(() => useBandwidthConfig('VIEWING_TIMEOUT', 0), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).toBe(120));
  });

  it('uses the high option when ZM_BANDWIDTH_DEFAULT is not set', async () => {
    configs({ ZM_WEB_H_VIEWING_TIMEOUT: '600', ZM_WEB_M_VIEWING_TIMEOUT: '300' });
    const { result } = renderHook(() => useBandwidthConfig('VIEWING_TIMEOUT', 0), { wrapper: wrapper() });
    await waitFor(() => expect(result.current).toBe(600));
  });

  it('an empty value is the fallback', async () => {
    configs({ ZM_BANDWIDTH_DEFAULT: 'high', ZM_WEB_H_VIEWING_TIMEOUT: '' });
    const { result } = renderHook(() => useBandwidthConfig('VIEWING_TIMEOUT', 0), { wrapper: wrapper() });
    // Wait for the table to load, then check the value stays the fallback.
    await waitFor(() => expect(result.current).toBe(0));
  });
});
