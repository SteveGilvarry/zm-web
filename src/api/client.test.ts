import { describe, expect, it, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import {
  apiGet, apiPost, apiDelete, apiEventStream, ApiClientError, apiErrorMessage, classifyApiError,
  isBackendUnreachable, shouldRetryQuery,
} from './client';
import { useAuthStore } from '@/stores/auth';
import { watchUnreadBodies } from '@/test/unreadBodies';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

// Seed a JWT-shaped token so the store thinks we're logged in for each test.
function jwt(payload: Record<string, unknown>): string {
  const base64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${base64({ alg: 'none' })}.${base64(payload)}.sig`;
}
const futureExp = () => Math.floor(Date.now() / 1000) + 600;

beforeEach(() => {
  useAuthStore.getState().clearAuth();
  useAuthStore.getState().setTokens(
    jwt({ iat: futureExp() - 600, exp: futureExp(), user: 'admin', uid: 1 }),
    'refresh.token',
  );
});

describe('authedFetch — auth header injection', () => {
  it('adds Authorization: Bearer <token> on every request', async () => {
    let received: string | null = null;
    server.use(
      http.get('/api/v3/anything', ({ request }) => {
        received = request.headers.get('authorization');
        return HttpResponse.json({});
      }),
    );
    await apiGet('/anything');
    expect(received).toMatch(/^Bearer /);
  });
});

describe('authedFetch — 401 retry path', () => {
  it('refreshes on 401 then retries the original request', async () => {
    let firstCall = true;
    let refreshHits = 0;

    server.use(
      http.get('/api/v3/protected', () => {
        if (firstCall) {
          firstCall = false;
          return HttpResponse.json({ error: 'expired' }, { status: 401 });
        }
        return HttpResponse.json({ ok: true });
      }),
      http.post('/api/v3/auth/refresh', () => {
        refreshHits += 1;
        return HttpResponse.json({
          access_token: jwt({ iat: futureExp() - 600, exp: futureExp(), user: 'admin', uid: 1 }),
          refresh_token: 'refresh.new',
          expire_in: 600,
          token_type: 'Bearer',
        });
      }),
    );

    const result = await apiGet<{ ok: boolean }>('/protected');
    expect(result).toEqual({ ok: true });
    expect(refreshHits).toBe(1);
  });

  // A dropped no-store response never finishes loading in Chrome; see
  // watchUnreadBodies.
  it('reads the body of the 401 it retries past', async () => {
    let firstCall = true;
    server.use(
      http.get('/api/v3/protected', () => {
        if (firstCall) {
          firstCall = false;
          return HttpResponse.json({ error: 'expired' }, { status: 401 });
        }
        return HttpResponse.json({ ok: true });
      }),
      http.post('/api/v3/auth/refresh', () =>
        HttpResponse.json({
          access_token: jwt({ iat: futureExp() - 600, exp: futureExp(), user: 'admin', uid: 1 }),
          refresh_token: 'refresh.new',
          expire_in: 600,
          token_type: 'Bearer',
        }),
      ),
    );
    const watch = watchUnreadBodies();
    try {
      await apiGet('/protected');
      expect(await watch.unread()).toEqual([]);
    } finally {
      watch.restore();
    }
  });

  it('propagates the 401 when the refresh itself fails', async () => {
    server.use(
      http.get('/api/v3/protected', () =>
        HttpResponse.json({ error: 'expired' }, { status: 401 }),
      ),
      http.post('/api/v3/auth/refresh', () =>
        HttpResponse.json({}, { status: 401 }),
      ),
    );
    await expect(apiGet('/protected')).rejects.toBeInstanceOf(ApiClientError);
    // Store should have been cleared by the failed refresh.
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it('does NOT retry on 4xx errors other than 401', async () => {
    let hits = 0;
    server.use(
      http.get('/api/v3/whatever', () => {
        hits += 1;
        return HttpResponse.json({ error: 'forbidden' }, { status: 403 });
      }),
    );
    await expect(apiGet('/whatever')).rejects.toBeInstanceOf(ApiClientError);
    expect(hits).toBe(1); // no retry
  });
});

describe('authedFetch — concurrent 401 dedupes the refresh', () => {
  it('5 concurrent 401s trigger exactly ONE refresh request', async () => {
    let refreshHits = 0;
    let serverHits = 0;
    // Refresh slowly so concurrent callers all hit the inflight dedupe.
    let resolveRefresh: () => void = () => {};
    const refreshGate = new Promise<void>((r) => { resolveRefresh = r; });

    server.use(
      http.get('/api/v3/burst', () => {
        serverHits += 1;
        // First call from each caller 401s; the post-refresh retry succeeds.
        if (serverHits <= 5) {
          return HttpResponse.json({ error: 'expired' }, { status: 401 });
        }
        return HttpResponse.json({ ok: true });
      }),
      http.post('/api/v3/auth/refresh', async () => {
        refreshHits += 1;
        await refreshGate; // hold the refresh until all 5 are queued
        return HttpResponse.json({
          access_token: jwt({ iat: futureExp() - 600, exp: futureExp(), user: 'admin', uid: 1 }),
          refresh_token: 'refresh.new',
          expire_in: 600,
          token_type: 'Bearer',
        });
      }),
    );

    const pending = [
      apiGet('/burst'),
      apiGet('/burst'),
      apiGet('/burst'),
      apiGet('/burst'),
      apiGet('/burst'),
    ];

    // Give the runtime a microtask to queue everything before releasing the refresh.
    await new Promise((r) => setTimeout(r, 50));
    resolveRefresh();
    await Promise.all(pending);

    expect(refreshHits).toBe(1);    // <-- the dedupe guarantee
    expect(serverHits).toBe(10);    // 5 original + 5 retries
  });
});

describe('apiPost / apiDelete — payload + status handling', () => {
  it('apiPost serialises body as JSON', async () => {
    let body: unknown = null;
    server.use(
      http.post('/api/v3/things', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ id: 1 });
      }),
    );
    await apiPost('/things', { name: 'x' });
    expect(body).toEqual({ name: 'x' });
  });

  it('apiDelete resolves on 204 (no content) without throwing', async () => {
    server.use(
      http.delete('/api/v3/things/:id', () => HttpResponse.json({}, { status: 204 })),
    );
    await expect(apiDelete('/things/1')).resolves.toBeUndefined();
  });
});

describe('ApiClientError — classification', () => {
  it('exposes kind and the status predicates', () => {
    expect(new ApiClientError('x', 403).kind).toBe('forbidden');
    expect(new ApiClientError('x', 403).isForbidden).toBe(true);
    expect(new ApiClientError('x', 401).kind).toBe('unauthorized');
    expect(new ApiClientError('x', 404).isNotFound).toBe(true);
    expect(new ApiClientError('x', 422).kind).toBe('client');
    expect(new ApiClientError('x', 502).kind).toBe('server');
    expect(new ApiClientError('x', 502).isUnreachable).toBe(true);
    expect(new ApiClientError('x', 0).kind).toBe('network');
  });

  it('classifyApiError handles foreign errors', () => {
    expect(classifyApiError(new TypeError('Failed to fetch'))).toBe('network');
    expect(classifyApiError(new Error('boom'))).toBe('unknown');
    expect(classifyApiError('nope')).toBe('unknown');
    expect(isBackendUnreachable(new ApiClientError('x', 503))).toBe(true);
    expect(isBackendUnreachable(new ApiClientError('x', 403))).toBe(false);
  });

  it('shouldRetryQuery never retries a 4xx and caps transient retries', () => {
    expect(shouldRetryQuery(0, new ApiClientError('x', 403))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError('x', 404))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError('x', 422))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError('x', 500))).toBe(true);
    expect(shouldRetryQuery(1, new ApiClientError('x', 500))).toBe(true);
    expect(shouldRetryQuery(2, new ApiClientError('x', 500))).toBe(false);
    expect(shouldRetryQuery(0, new ApiClientError('x', 0))).toBe(true);
  });

  it('apiErrorMessage prefers the envelope message except for network/403', () => {
    expect(apiErrorMessage(new ApiClientError('Name taken', 409))).toBe('Name taken');
    expect(apiErrorMessage(new ApiClientError('raw', 0))).toBe('Cannot reach the server.');
    expect(apiErrorMessage(new ApiClientError('raw', 403))).toBe('You do not have permission to do this.');
    expect(apiErrorMessage(new Error('plain'))).toBe('plain');
    expect(apiErrorMessage(undefined)).toBe('Something went wrong.');
  });
});

describe('authedFetch — network failure', () => {
  it('wraps a fetch TypeError as ApiClientError status 0', async () => {
    server.use(http.get('/api/v3/down', () => HttpResponse.error()));
    const err = await apiGet('/down').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).status).toBe(0);
    expect((err as ApiClientError).kind).toBe('network');
  });

  it('reports a 403 as forbidden with the envelope message', async () => {
    server.use(
      http.get('/api/v3/secret', () =>
        HttpResponse.json({ kind: 'Forbidden', error_message: 'System:View required' }, { status: 403 }),
      ),
    );
    const err = await apiGet('/secret').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiClientError);
    expect((err as ApiClientError).isForbidden).toBe(true);
    expect((err as ApiClientError).message).toBe('System:View required');
  });
});

describe('apiEventStream', () => {
  /** Serve `chunks` as separate writes, so events can be cut anywhere. */
  function serve(chunks: string[]) {
    let request: Request | null = null;
    server.use(http.get('/api/v3/stream', (info) => {
      request = info.request;
      const encoder = new TextEncoder();
      return new HttpResponse(new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    }));
    return () => request as Request | null;
  }
  async function read() {
    const events: Array<{ event: string; data: string }> = [];
    await apiEventStream('/stream', new AbortController().signal, (e) => events.push(e));
    return events;
  }

  it('sends the token in the header, not the URL', async () => {
    const request = serve(['data: x\n\n']);
    await read();
    expect(request()?.headers.get('authorization')).toMatch(/^Bearer /);
    expect(request()?.url).not.toContain('token');
  });

  it('puts together events cut across chunks and skips keep-alives', async () => {
    serve(['event: sta', 'tus\r', '\ndata: {"a":', '1}\r\n\r\n: keep-alive\n\n', 'data: one\ndata: two\n\ndata: unfinished']);
    expect(await read()).toEqual([
      { event: 'status', data: '{"a":1}' },
      { event: 'message', data: 'one\ntwo' },
    ]);
  });

  it('rejects a refused stream with its status', async () => {
    server.use(http.get('/api/v3/stream', () => HttpResponse.json({ error: 'gone' }, { status: 404 })));
    await expect(read()).rejects.toMatchObject({ status: 404 });
  });
});
