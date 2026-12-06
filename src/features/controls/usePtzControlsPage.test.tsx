/**
 * The control-profile list hook: the Clone target in `?dupId=` (legacy
 * `?view=controlcap&dupId=`), and the clone saving as a new profile whose
 * body is the source's fields with the legacy "Clone of" name.
 */
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useAuthStore } from '@/stores/auth';
import { cloneControlName, type Control } from '@/api/controls';
import { CONTROL_FIELD_KEYS } from './controlFields';
import { useControlEditor } from './useControlEditor';
import { usePtzControlsPage } from './usePtzControlsPage';

let mockSearch: Record<string, unknown> = {};
const mockNavigate = vi.fn((opts: { search?: (prev: Record<string, unknown>) => Record<string, unknown> }) => {
  mockSearch = opts.search?.({ ...mockSearch }) ?? {};
});
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({ ...mockSearch }),
  useNavigate: () => mockNavigate,
}));

const server = setupServer();
beforeAll(() => {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', user: { user: 'admin', iat: 0, exp: 0 } as never, isAuthenticated: true,
  });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { server.resetHandlers(); mockSearch = {}; mockNavigate.mockClear(); });
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

function wrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

/** Every form field set to something non-default, so a dropped field shows. */
function fullControl(id: number, name: string): Control {
  const out: Record<string, unknown> = { id, type: null };
  CONTROL_FIELD_KEYS.forEach((key, i) => {
    out[key] = key.startsWith('can_') || key.startsWith('has_') ? 1 : i + 1;
  });
  // Not on the form: a clone must still carry them.
  return { ...out, name, protocol: 'onvif', can_auto_scan: 1, num_scan_paths: 3 } as unknown as Control;
}

const ONVIF = fullControl(5, 'Onvif PTZ');
const AMCREST = { ...fullControl(2, 'Amcrest HTTP'), protocol: 'amcrest' };

let posted: Record<string, unknown>[] = [];

function stub() {
  posted = [];
  server.use(
    http.get('/api/v3/controls', () =>
      HttpResponse.json({ items: [ONVIF, AMCREST], total: 2, per_page: 200, current_page: 1, last_page: 1 })),
    http.get('/api/v3/controls/:id', () =>
      HttpResponse.json({ kind: 'NOT_FOUND', error_message: 'no such control' }, { status: 404 })),
    http.get('/api/v3/monitors', () =>
      HttpResponse.json({ items: [], total: 0, per_page: 1000, current_page: 1, last_page: 1 })),
    http.post('/api/v3/controls', async ({ request }) => {
      const body = await request.json() as Record<string, unknown>;
      posted.push(body);
      return HttpResponse.json({ ...body, id: 12 });
    }),
  );
}

describe('cloneControlName', () => {
  it('prefixes "Clone of" and keeps legacy\'s 64-character cap', () => {
    expect(cloneControlName('Onvif PTZ')).toBe('Clone of Onvif PTZ');
    const long = 'x'.repeat(70);
    expect(cloneControlName(long)).toBe(`Clone of ${'x'.repeat(55)}`);
    expect(cloneControlName(long)).toHaveLength(64);
  });
});

describe('usePtzControlsPage clone', () => {
  it('openClone puts the source in ?dupId= and drops any ?id=', async () => {
    stub();
    mockSearch = { tab: 'x' };
    const { result } = renderHook(() => usePtzControlsPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.rows).toHaveLength(2));

    act(() => result.current.openClone(ONVIF));
    expect(mockSearch).toEqual({ tab: 'x', dupId: 5 });
  });

  it('?dupId= opens a create form seeded from the source under the clone name', async () => {
    stub();
    mockSearch = { dupId: '5' };
    const { result } = renderHook(() => usePtzControlsPage(), { wrapper: wrapper() });

    await waitFor(() => expect(result.current.cloneSeed).not.toBeNull());
    expect(result.current.editorOpen).toBe(true);
    expect(result.current.editing).toBeNull();
    expect(result.current.editorMissing).toBe(false);
    expect(result.current.cloneSeed!.name).toBe('Clone of Onvif PTZ');
    expect(result.current.cloneSeed!.protocol).toBe('onvif');

    // Leaving the form clears the clone target as well as ?id=.
    act(() => result.current.closeEditor());
    expect(mockSearch).toEqual({});
  });

  it('?id= wins over ?dupId=', async () => {
    stub();
    mockSearch = { id: 2, dupId: 5 };
    const { result } = renderHook(() => usePtzControlsPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.editing?.id).toBe(2));
    expect(result.current.cloneSeed).toBeNull();
  });

  it('a clone of a missing profile reports it missing', async () => {
    stub();
    mockSearch = { dupId: 999 };
    const { result } = renderHook(() => usePtzControlsPage(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.editorMissing).toBe(true));
    expect(result.current.editorTarget).toBe(999);
  });

  it('saving the seeded form POSTs the source minus id with the new name', async () => {
    stub();
    const onSaved = vi.fn();
    const seed = { ...ONVIF, name: cloneControlName(ONVIF.name) };
    const { result } = renderHook(() => useControlEditor(null, onSaved, seed), { wrapper: wrapper() });

    expect(result.current.values.name).toBe('Clone of Onvif PTZ');
    act(() => result.current.submit());
    await waitFor(() => expect(posted).toHaveLength(1));

    const { id: _id, type: _type, ...rest } = ONVIF;
    void _id; void _type;
    expect(posted[0]).toEqual({ ...rest, name: 'Clone of Onvif PTZ' });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });
});
