/**
 * Console SORT (console.js `applySort` -> ajax/console.php
 * `saveMonitorSequence`), shared by both skins.
 */
import { describe, expect, it, beforeAll, afterAll, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { Monitor } from '@/types';
import { useAuthStore } from '@/stores/auth';
import { moveId, sequenceUpdates, useSaveMonitorOrder } from './monitorOrder';

const mon = (id: number, sequence: number | null) => ({ id, sequence }) as unknown as Monitor;

describe('moveId', () => {
  it('moves an id before or after another and leaves the rest in place', () => {
    expect(moveId([1, 2, 3, 4], 3, 1)).toEqual([3, 1, 2, 4]);
    expect(moveId([1, 2, 3, 4], 1, 3)).toEqual([2, 3, 1, 4]);
    expect(moveId([1, 2, 3], 2, 2)).toEqual([1, 2, 3]);
    expect(moveId([1, 2, 3], 9, 1)).toEqual([1, 2, 3]);
  });
});

describe('sequenceUpdates', () => {
  it('dropping row 3 above row 1 gives the rows the sequences they held, in the new order', () => {
    const monitors = [mon(1, 1), mon(2, 2), mon(3, 3)];
    expect(sequenceUpdates([3, 1, 2], monitors)).toEqual([
      { id: 3, sequence: 1 }, { id: 1, sequence: 2 }, { id: 2, sequence: 3 },
    ]);
  });

  it('reuses the posted rows\' own sequence values, so rows on other pages keep theirs', () => {
    const monitors = [mon(1, 10), mon(2, 20), mon(3, 30), mon(4, 5)];
    expect(sequenceUpdates([2, 1], monitors)).toEqual([{ id: 2, sequence: 10 }, { id: 1, sequence: 20 }]);
  });

  it('numbers up from the lowest when the rows share a sequence (a null reads as 0)', () => {
    const monitors = [mon(1, null), mon(2, null), mon(3, 4)];
    expect(sequenceUpdates([3, 1, 2], monitors)).toEqual([
      { id: 3, sequence: 0 }, { id: 1, sequence: 1 }, { id: 2, sequence: 2 },
    ]);
  });

  it('reverses the order when the table shows the sequence descending', () => {
    const monitors = [mon(1, 1), mon(2, 2), mon(3, 3)];
    // Shown 3,2,1; the operator drags 1 to the top: shown 1,3,2 means ascending 2,3,1.
    expect(sequenceUpdates([1, 3, 2], monitors, { descending: true })).toEqual([
      { id: 2, sequence: 1 }, { id: 3, sequence: 2 }, { id: 1, sequence: 3 },
    ]);
  });

  it('skips unknown ids and leaves an unchanged order alone', () => {
    const monitors = [mon(1, 1), mon(2, 2)];
    expect(sequenceUpdates([1, 2, 99], monitors)).toEqual([]);
  });
});

const patched: Array<[string, unknown]> = [];
let failId: string | null = null;
const server = setupServer(
  http.patch('/api/v3/monitors/:id', async ({ params, request }) => {
    patched.push([String(params.id), await request.json()]);
    if (params.id === failId) return HttpResponse.json({ error: 'nope' }, { status: 400 });
    return HttpResponse.json({ id: Number(params.id) });
  }),
  http.get('/api/v3/monitors', () => HttpResponse.json({ items: [], total: 0, per_page: 500, current_page: 1, last_page: 1 })),
);
beforeAll(() => {
  useAuthStore.setState({ accessToken: 't', refreshToken: 't', isAuthenticated: true, user: null });
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => { server.resetHandlers(); patched.length = 0; failId = null; });
afterAll(() => { server.close(); useAuthStore.getState().clearAuth(); });

function setup(monitors: Monitor[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  qc.setQueryData(['monitors', 'all'], monitors);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, ...renderHook(() => useSaveMonitorOrder(monitors), { wrapper }) };
}

describe('useSaveMonitorOrder', () => {
  it('patches each changed monitor\'s sequence and shows the new order at once', async () => {
    const monitors = [mon(1, 1), mon(2, 2), mon(3, 3)];
    const { result, qc } = setup(monitors);
    act(() => result.current.save([3, 1, 2]));
    const cached = qc.getQueryData<Monitor[]>(['monitors', 'all'])!;
    expect(cached.map((m) => [m.id, m.sequence])).toEqual([[1, 2], [2, 3], [3, 1]]);
    await waitFor(() => expect(patched).toHaveLength(3));
    expect(patched).toEqual(expect.arrayContaining([['3', { sequence: 1 }], ['1', { sequence: 2 }], ['2', { sequence: 3 }]]));
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it('sends nothing for an unchanged order', () => {
    const { result } = setup([mon(1, 1), mon(2, 2)]);
    act(() => result.current.save([1, 2]));
    expect(result.current.isPending).toBe(false);
    expect(patched).toEqual([]);
  });

  it('reports a refused save and refetches the real order', async () => {
    failId = '1';
    const { result, qc } = setup([mon(1, 1), mon(2, 2)]);
    act(() => result.current.save([2, 1]));
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(patched).toHaveLength(2);
    // Marked stale, so the next read fetches the order the box kept.
    expect(qc.getQueryState(['monitors', 'all'])?.isInvalidated).toBe(true);
  });
});
