import { useAuthStore } from '@/stores/auth';
import type { ApiError } from '@/types';
import i18next from '@/i18n';

import { API_BASE, discardBody } from '@/api/base';

/**
 * What went wrong, coarsely, so UI can pick the right message:
 *  - `network`: fetch itself failed (DNS, refused, CORS, offline) — status 0.
 *  - `server`: 5xx.
 *  - `forbidden`: 403 — authenticated but not permitted.
 *  - `unauthorized`: 401 that survived the refresh-and-retry.
 *  - `not_found`: 404.
 *  - `client`: any other 4xx (validation, conflict, …).
 */
export type ApiErrorKind =
  | 'network'
  | 'server'
  | 'forbidden'
  | 'unauthorized'
  | 'not_found'
  | 'rate_limited'
  | 'client'
  | 'unknown';

export class ApiClientError extends Error {
  status: number;
  details?: Record<string, string>[];
  /**
   * How long the server asked us to wait, in ms, from `Retry-After`. Only a
   * 429 carries one. Unlike the rest of the 4xx family a 429 *does* get
   * better by asking again, and the server says when.
   */
  retryAfterMs?: number;

  constructor(
    message: string,
    status: number,
    details?: Record<string, string>[],
    retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.details = details;
    this.retryAfterMs = retryAfterMs;
  }

  get kind(): ApiErrorKind {
    return kindForStatus(this.status);
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  /** Network failure or 5xx: the backend, not the request, is the problem. */
  get isUnreachable(): boolean {
    return this.status === 0 || this.status >= 500;
  }
}

function kindForStatus(status: number): ApiErrorKind {
  if (status === 0) return 'network';
  if (status >= 500) return 'server';
  if (status === 403) return 'forbidden';
  if (status === 401) return 'unauthorized';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 400) return 'client';
  return 'unknown';
}

/** Classify any thrown value. Non-`ApiClientError` `TypeError`s are what
 *  `fetch` throws when it cannot reach the host at all. */
export function classifyApiError(error: unknown): ApiErrorKind {
  if (error instanceof ApiClientError) return error.kind;
  if (error instanceof TypeError) return 'network';
  return 'unknown';
}

/** True when the failure says "backend down", not "bad request". */
export function isBackendUnreachable(error: unknown): boolean {
  const kind = classifyApiError(error);
  return kind === 'network' || kind === 'server';
}

/**
 * TanStack Query `retry` predicate: retry transient failures (network, 5xx,
 * 429) up to `maxRetries` times, never another 4xx — a 403 or 422 will not
 * get better by asking again, and retrying only delays the error state.
 *
 * 429 is the exception in that family. zm-api rate-limits and answers with
 * `Retry-After`, so failing the query outright turns a two-second pause into
 * an error page; see `retryDelayForError`.
 */
export function shouldRetryQuery(failureCount: number, error: unknown, maxRetries = 2): boolean {
  if (failureCount >= maxRetries) return false;
  const kind = classifyApiError(error);
  return kind === 'network' || kind === 'server' || kind === 'unknown' || kind === 'rate_limited';
}

/**
 * Backoff for a retry. Honours the server's `Retry-After` when it sent one,
 * otherwise exponential with a ceiling. Coming back sooner than asked is how
 * a rate limit turns into a rate-limit loop.
 */
export function retryDelayForError(failureCount: number, error: unknown): number {
  if (error instanceof ApiClientError && error.retryAfterMs != null) {
    return Math.min(Math.max(error.retryAfterMs, MIN_RATE_LIMIT_WAIT_MS), 30_000);
  }
  return Math.min(1000 * 2 ** failureCount, 30_000);
}

/* -------------------------------------------------------------------------- */
/*  Rate-limit gate                                                           */
/* -------------------------------------------------------------------------- */

/**
 * A 429 is per client, not per request. When one query hears "slow down",
 * every other query still in flight or about to start is behind the same
 * bucket, and tower_governor (zm-api's limiter) extends the penalty for each
 * request that arrives during it. Left to themselves, twelve queries retrying
 * independently turn a four-second pause into a minute of 429s.
 *
 * So the client keeps one gate: a 429 closes it for `Retry-After` (never less
 * than a second — the box answers `retry-after: 0` when the next token is
 * under a second away, and "0" as a delay is the loop), and for a short
 * cool-down afterwards requests are released one at a time, spaced out, so
 * the reopened gate does not fire the whole page at the bucket at once.
 */
export const MIN_RATE_LIMIT_WAIT_MS = 1000;
/** Gap between released requests while cooling down after a 429. */
export const RATE_LIMIT_RELEASE_SPACING_MS = 200;
/** How long after the last 429 the spacing applies. */
export const RATE_LIMIT_COOLDOWN_MS = 10_000;

let rateLimitedUntil = 0;
let lastRateLimitAt = -Infinity;
let nextReleaseAt = 0;

/** Record a 429: close the gate until the server's `Retry-After` has passed. */
export function noteRateLimited(retryAfterMs: number | undefined, now = Date.now()): void {
  const wait = Math.max(retryAfterMs ?? 0, MIN_RATE_LIMIT_WAIT_MS);
  rateLimitedUntil = Math.max(rateLimitedUntil, now + wait);
  lastRateLimitAt = now;
}

/**
 * How long the next request must wait before it may be sent, and reserve
 * its slot. Zero when no 429 has been seen recently.
 */
export function reserveRateLimitSlot(now = Date.now()): number {
  let at = Math.max(now, rateLimitedUntil);
  if (now - lastRateLimitAt < RATE_LIMIT_COOLDOWN_MS) {
    at = Math.max(at, nextReleaseAt);
    nextReleaseAt = at + RATE_LIMIT_RELEASE_SPACING_MS;
  }
  return at - now;
}

/** Test hook: forget any 429 the gate has seen. */
export function resetRateLimitGate(): void {
  rateLimitedUntil = 0;
  lastRateLimitAt = -Infinity;
  nextReleaseAt = 0;
}

async function waitForRateLimitGate(): Promise<void> {
  const delay = reserveRateLimitSlot();
  if (delay > 0) await new Promise<void>((resolve) => setTimeout(resolve, delay));
}

/**
 * `Retry-After` is either a delay in seconds or an HTTP date. zm-api sends
 * seconds; the date form is parsed too because the spec allows it and a
 * proxy in front may rewrite it.
 */
export function parseRetryAfter(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

/** A human-readable message for any error the API layer can throw. */
export function apiErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.kind === 'network') return i18next.t('Cannot reach the server.');
    if (error.kind === 'forbidden') return i18next.t('You do not have permission to do this.');
    if (error.kind === 'rate_limited') return i18next.t('The server is busy and asked us to slow down. Retrying shortly.');
    return error.message;
  }
  if (error instanceof TypeError) return i18next.t('Cannot reach the server.');
  if (error instanceof Error && error.message) return error.message;
  return i18next.t('Something went wrong.');
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}`;
    let details: Record<string, string>[] | undefined;

    try {
      const errorData: ApiError = await response.json();
      // zm-api's envelope is {kind, error_message, code, details}; older shapes used message/error.
      errorMessage = errorData.error_message || errorData.message || errorData.error || errorMessage;
      details = errorData.details;
    } catch {
      // Response wasn't JSON
    }

    const retryAfterMs = response.status === 429
      ? parseRetryAfter(response.headers.get('retry-after') ?? response.headers.get('x-ratelimit-after'))
      : undefined;
    if (response.status === 429) noteRateLimited(retryAfterMs);

    throw new ApiClientError(errorMessage, response.status, details, retryAfterMs);
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}

/** Current JWT access token, or null if unauthenticated/expired. */
export function getAuthToken(): string | null {
  return useAuthStore.getState().getAccessToken();
}

function getAuthHeaders(): HeadersInit {
  const token = getAuthToken();
  if (token) {
    return {
      Authorization: `Bearer ${token}`,
    };
  }
  return {};
}

/**
 * Run a fetch with auth headers. If the response is 401 and we haven't
 * already retried, trigger a refresh (deduped across concurrent callers)
 * and retry the original request once. Anything still 401 after that —
 * the refresh failed and the store has cleared auth, so we propagate the
 * error and the root route will redirect to login.
 */
async function authedFetch(url: string, init: RequestInit): Promise<Response> {
  await waitForRateLimitGate();
  const initWithAuth = (): RequestInit => ({
    ...init,
    headers: {
      ...(init.headers ?? {}),
      ...getAuthHeaders(),
    },
  });

  let response = await networkFetch(url, initWithAuth());
  if (response.status !== 401) return response;

  // 401 — try to refresh once and retry.
  const newToken = await useAuthStore.getState().refresh();
  if (!newToken) return response; // refresh failed; let caller handle the 401

  // The 401 is replaced, so nothing else will read it (see discardBody).
  await discardBody(response);
  response = await networkFetch(url, initWithAuth());
  return response;
}

/**
 * `fetch` rejects with a bare `TypeError("Failed to fetch")` when the host is
 * unreachable. Surface that as an `ApiClientError` with status 0 so callers
 * have one error type to inspect and the UI can say "backend down" rather
 * than echoing a browser string.
 */
async function networkFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new ApiClientError(i18next.t('Cannot reach the server.'), 0);
    }
    throw err;
  }
}

export async function apiGet<T>(endpoint: string, params?: Record<string, string | number | boolean | undefined>): Promise<T> {
  const url = new URL(`${API_BASE}${endpoint}`, window.location.origin);

  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined) {
        url.searchParams.append(key, String(value));
      }
    });
  }

  const response = await authedFetch(url.toString(), {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  return handleResponse<T>(response);
}

export async function apiPost<T, R = T>(endpoint: string, data?: T): Promise<R> {
  const response = await authedFetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });

  return handleResponse<R>(response);
}

export interface ServerSentEvent {
  /** The event's name; `message` when the server sent none. */
  event: string;
  data: string;
}

/**
 * Read a server-sent event stream until it ends or `signal` aborts.
 *
 * Not an `EventSource`: that cannot send a header, so the session token
 * would ride in the URL, and it retries a 404 or 403 for ever without saying
 * why. This goes through the same gate, refresh and error type as every
 * other call. Reconnecting is the caller's business (`useEventStream`).
 */
export async function apiEventStream(
  endpoint: string,
  signal: AbortSignal,
  onEvent: (event: ServerSentEvent) => void,
): Promise<void> {
  const response = await authedFetch(`${API_BASE}${endpoint}`, {
    method: 'GET',
    headers: { Accept: 'text/event-stream' },
    signal,
  });
  if (!response.ok) await handleResponse<never>(response);
  if (!response.body) return;

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  let data: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    // The last piece is an unfinished line, or empty after a newline.
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line === '') {
        if (data.length > 0 && !signal.aborted) onEvent({ event: event || 'message', data: data.join('\n') });
        event = '';
        data = [];
      } else if (line.startsWith('event:')) {
        event = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).replace(/^ /, ''));
      }
      // Anything else is a comment (the keep-alive) or a field we don't use.
    }
  }
}

/**
 * POST and take the body back as a file (`application/zip`, video). Errors
 * come through `handleResponse` like every other call; a 2xx is returned as
 * a Blob with the server's `Content-Disposition` filename when it sent one.
 */
export async function apiPostBlob<T>(endpoint: string, data?: T): Promise<{ blob: Blob; filename: string | null }> {
  const response = await authedFetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok) await handleResponse<never>(response);
  const disposition = response.headers.get('content-disposition') ?? '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  return { blob: await response.blob(), filename: m ? decodeURIComponent(m[1]) : null };
}

export async function apiPatch<T, R = T>(endpoint: string, data: T): Promise<R> {
  const response = await authedFetch(`${API_BASE}${endpoint}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  return handleResponse<R>(response);
}

export async function apiPut<T, R = T>(endpoint: string, data: T): Promise<R> {
  const response = await authedFetch(`${API_BASE}${endpoint}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  return handleResponse<R>(response);
}

export async function apiDelete<T = void>(endpoint: string): Promise<T> {
  const response = await authedFetch(`${API_BASE}${endpoint}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
  });

  return handleResponse<T>(response);
}
