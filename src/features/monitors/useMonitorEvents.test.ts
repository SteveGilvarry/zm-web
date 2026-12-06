import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { configListHandler } from '@/test/msw/handlers';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import { useMonitorEvents } from './useMonitorEvents';

const requests: URL[] = [];
const deleted: string[] = [];
const server = setupServer(
  http.get('/api/v3/events', ({ request }) => {
    const url = new URL(request.url);
    requests.push(url);
    const page = Number(url.searchParams.get('page') ?? '1');
    return HttpResponse.json({
      items: [{ id: page * 10 + 1, monitor_id: 1 }, { id: page * 10 + 2, monitor_id: 1 }],
      total: 5, per_page: 2, current_page: page, last_page: 3,
    });
  }),
  configListHandler({ ZM_WEB_EVENTS_PER_PAGE: '2' }),
  http.delete('/api/v3/events/:id', ({ params }) => { deleted.push(String(params.id)); return new HttpResponse(null, { status: 204 }); }),
);
beforeAll(() => {
  useAuthStore.setState({ accessToken: 'tok', refreshToken: 't', user: null, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { server.resetHandlers(); requests.length = 0; deleted.length = 0; useToastStore.getState().clear(); });
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

function wrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
}

describe('useMonitorEvents', () => {
  it('asks for the monitor, highest Id first, 20 rows (legacy 2 × MAX_EVENTS)', async () => {
    const { result } = renderHook(() => useMonitorEvents(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(result.current.pageSize).toBe(20);
    const last = requests.at(-1)!;
    expect(last.searchParams.get('monitor_id')).toBe('1');
    expect(last.searchParams.get('sort')).toBe('id');
    expect(last.searchParams.get('direction')).toBe('desc');
    expect(last.searchParams.get('page_size')).toBe('20');
    expect(result.current.total).toBe(5);
    expect(result.current.accessToken).toBe('tok');
  });

  it('deleteOne asks through the confirmation modal, and shift+click skips it', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { result } = renderHook(() => useMonitorEvents(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    act(() => result.current.deleteOne(11));
    expect(result.current.pendingDeleteId).toBe(11);
    expect(deleted).toEqual([]);
    act(() => result.current.cancelDelete());
    expect(result.current.pendingDeleteId).toBeNull();

    act(() => result.current.deleteOne(11));
    act(() => result.current.confirmDelete());
    await waitFor(() => expect(deleted).toEqual(['11']));
    expect(result.current.pendingDeleteId).toBeNull();

    act(() => result.current.deleteOne(12, true));
    await waitFor(() => expect(deleted).toEqual(['11', '12']));
    expect(confirm).not.toHaveBeenCalled();
  });

  it('pages, sorts (same field flips), and resets to page 1 on a sort change', async () => {
    const { result } = renderHook(() => useMonitorEvents(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    act(() => result.current.setPage(2));
    await waitFor(() => expect(result.current.events[0]?.id).toBe(21));
    act(() => result.current.toggleSort('length'));
    expect(result.current.sortField).toBe('length');
    expect(result.current.sortDir).toBe('asc');
    expect(result.current.page).toBe(1);
    act(() => result.current.toggleSort('length'));
    expect(result.current.sortDir).toBe('desc');
  });

  it('deletes the selection after confirming and toasts the count', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { result } = renderHook(() => useMonitorEvents(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    act(() => { result.current.toggleSelected(11); result.current.toggleSelected(12); });
    act(() => result.current.deleteSelected());
    await waitFor(() => expect(deleted.sort()).toEqual(['11', '12']));
    await waitFor(() => expect(result.current.selectedIds.size).toBe(0));
    expect(useToastStore.getState().toasts.at(-1)?.tone).toBe('success');
  });

  it('does nothing when the operator declines', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { result } = renderHook(() => useMonitorEvents(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    act(() => result.current.toggleSelected(11));
    act(() => result.current.deleteSelected());
    expect(deleted).toEqual([]);
    expect(result.current.selectedIds.has(11)).toBe(true);
  });

  it('exports the rows with the page time format when the page passes one', async () => {
    server.use(http.get('/api/v3/events', () => HttpResponse.json({
      items: [{ id: 7, monitor_id: 1, name: 'Event-7', start_date_time: '2026-08-21T09:00:00Z', end_date_time: null }],
      total: 1, per_page: 20, current_page: 1, last_page: 1,
    })));
    const created: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: (b: Blob) => { created.push(b); return 'blob:x'; } });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => {} });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { result } = renderHook(() => useMonitorEvents(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    act(() => result.current.exportTable('csv', 'Front Door', { formatTime: (iso) => `shown ${iso.slice(11, 16)}` }));
    expect(created).toHaveLength(1);
    const csv = await created[0].text();
    expect(csv).toContain('shown 09:00');
    expect(csv).not.toContain('2026-08-21T09:00:00Z');
    click.mockRestore();
  });
});
