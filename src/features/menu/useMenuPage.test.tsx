/**
 * useMenuPage's Reset (legacy `action=resetmenu`, zm-api#197): one POST,
 * the table takes the returned defaults, the navbar's `GET /system/menu`
 * is invalidated, unsaved edits go, and a failure is shown like Save's.
 */
import { describe, expect, it, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import { SYSTEM_MENU_KEY } from '@/features/nav/useSystemMenu';
import { defaultMenu, makeMenuItem } from '@/test/fixtures/optionsAdmin';
import { MENU_ITEMS_KEY, useMenuPage } from './useMenuPage';

const ALL_EDIT = {
  stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
  groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
};
const ADMIN = { iat: 0, exp: 4102444800, user: 'admin', uid: 1, perms: ALL_EDIT };

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', isAuthenticated: true, user: ADMIN as never });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  useToastStore.getState().clear();
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

const CUSTOM = [
  makeMenuItem({ id: 7, menu_key: 'Console', sort_order: 10, label: 'Home' }),
  makeMenuItem({ id: 8, menu_key: 'Wiki', sort_order: 20, link: 'https://wiki.example.com' }),
];
const DEFAULTS = defaultMenu().slice(0, 3);

function mount(resetReply: () => Response) {
  let resets = 0;
  let listed = CUSTOM;
  server.use(
    http.get('/api/v3/me', () => HttpResponse.json({}, { status: 404 })),
    http.get('/api/v3/menu-items', () => HttpResponse.json(listed)),
    http.post('/api/v3/menu-items/reset', () => {
      resets++;
      const reply = resetReply();
      if (reply.ok) listed = DEFAULTS;
      return reply;
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  // What the classic navbar has cached.
  client.setQueryData(SYSTEM_MENU_KEY, CUSTOM);
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const view = renderHook(() => useMenuPage(), { wrapper });
  return { ...view, client, resets: () => resets };
}

describe('useMenuPage reset', () => {
  it('POSTs once, shows the defaults, refreshes the navbar menu and drops the draft', async () => {
    const { result, client, resets } = mount(() => HttpResponse.json(DEFAULTS));
    await waitFor(() => expect(result.current.rows).toHaveLength(2));

    act(() => result.current.toggleSorting());
    act(() => result.current.addRow());
    expect(result.current.dirty).toBe(true);

    act(() => result.current.requestReset());
    expect(result.current.resetConfirmOpen).toBe(true);
    act(() => result.current.reset());

    await waitFor(() => expect(result.current.rows.map((r) => r.menuKey)).toEqual(['Console', 'Watch', 'Montage']));
    expect(resets()).toBe(1);
    expect(result.current.dirty).toBe(false);
    expect(result.current.sorting).toBe(false);
    expect(result.current.resetConfirmOpen).toBe(false);
    expect(result.current.saveError).toBeNull();
    // Nothing observes the navbar's query here, so it stays marked stale for its next mount.
    await waitFor(() => expect(client.getQueryState(SYSTEM_MENU_KEY)?.isInvalidated).toBe(true));
    expect(client.getQueryData(MENU_ITEMS_KEY)).toEqual(DEFAULTS);
    expect(useToastStore.getState().toasts.map((t) => t.message)).toContain('Menu reset to defaults');
  });

  it('a failed reset keeps the draft and reports the error as Save does', async () => {
    const { result, resets } = mount(() => HttpResponse.json({ error: 'Needs System Edit' }, { status: 403 }));
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    act(() => result.current.updateRow('7', { label: 'Start' }));
    act(() => result.current.reset());
    await waitFor(() => expect(result.current.saveError).not.toBeNull());
    expect(resets()).toBe(1);
    expect(result.current.dirty).toBe(true);
    expect(result.current.rows[0].label).toBe('Start');
    expect(result.current.isResetting).toBe(false);
  });

  it('cancelReset closes the question without a request', async () => {
    const { result, resets } = mount(() => HttpResponse.json(DEFAULTS));
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    act(() => result.current.requestReset());
    act(() => result.current.cancelReset());
    expect(result.current.resetConfirmOpen).toBe(false);
    expect(resets()).toBe(0);
  });
});
