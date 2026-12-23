import { describe, expect, it, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw/http';
import { createElement, type ReactNode } from 'react';
import { server, setupMockServer } from '@/test/msw/server';
import { useAuthStore } from '@/stores/auth';
import { useConsoleData } from '@/features/console/useConsoleData';
import { useRunState } from '@/features/state/useRunState';
import { useNavbarRefresh } from './useNavbarRefresh';

setupMockServer();

function configs(rows: Record<string, string>) {
  server.use(http.get('/api/v3/configs', () => HttpResponse.json({
    items: Object.entries(rows).map(([name, value], i) => ({
      id: i + 1, name, value, type: 'string', category: 'web', readonly: 0, private: 0, system: 0,
    })),
    total: 1, per_page: 1000, current_page: 1, last_page: 1,
  })));
}

function client() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  return { qc, wrapper };
}

beforeEach(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', user: null, isAuthenticated: true });
});

describe('useNavbarRefresh — legacy navBarRefresh', () => {
  it("reads the row of the box's own bandwidth profile", async () => {
    configs({ ZM_BANDWIDTH_DEFAULT: 'low', ZM_WEB_H_REFRESH_NAVBAR: '5', ZM_WEB_L_REFRESH_NAVBAR: '35' });
    const { result } = renderHook(() => useNavbarRefresh(), { wrapper: client().wrapper });
    await waitFor(() => expect(result.current).toBe(35_000));
  });

  it('is off at 0', async () => {
    configs({ ZM_WEB_H_REFRESH_NAVBAR: '0' });
    const { result } = renderHook(() => useNavbarRefresh(), { wrapper: client().wrapper });
    await waitFor(() => expect(result.current).toBe(false));
  });

  it('keeps 10 seconds when the row is missing', () => {
    configs({});
    const { result } = renderHook(() => useNavbarRefresh(), { wrapper: client().wrapper });
    expect(result.current).toBe(10_000);
  });

  it.each([
    ['the console', () => { useConsoleData(); }],
    ['the run state button', () => { useRunState(); }],
  ])('%s polls /system/status no faster than that', async (_name, useIt) => {
    configs({ ZM_WEB_H_REFRESH_NAVBAR: '120' });
    const { qc, wrapper } = client();
    renderHook(useIt, { wrapper });
    await waitFor(() => {
      const observers = qc.getQueryCache().find({ queryKey: ['systemStatus'] })!.observers;
      expect(observers.map((o) => o.options.refetchInterval)).toEqual([120_000]);
    });
  });
});
