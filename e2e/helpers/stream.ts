import type { Page } from '@playwright/test';

export type StreamProtocol = 'enable_hls' | 'enable_webrtc';

/**
 * Wait for the next `POST /api/v3/live/<id>/start` sent from now on, and
 * return its body. With `protocol`, only a start that asks for it counts.
 *
 * Call it before the action that should start the stream, then await it
 * before acting on the player: Watch auto-starts about 150 ms after load, and
 * a check that acts sooner sees the idle player.
 *
 * It waits on the request, not the response. The seeded stack has no
 * cameras, so `/start` answers 503 and the player retries with backoff and
 * never reaches `connected`; a wait for any response could catch one of
 * those retries, or the answer to a request sent before the action.
 */
export async function waitForStreamStart(
  page: Page,
  monitorId: number,
  { protocol, timeout = 20_000 }: { protocol?: StreamProtocol; timeout?: number } = {},
): Promise<Record<string, unknown>> {
  const path = `/api/v3/live/${monitorId}/start`;
  const request = await page
    .waitForRequest(
      (r) => {
        if (r.method() !== 'POST' || new URL(r.url()).pathname !== path) return false;
        if (!protocol) return true;
        try {
          return r.postDataJSON()?.[protocol] === true;
        } catch {
          return false;
        }
      },
      { timeout },
    )
    .catch((err: Error) => {
      const what = protocol ? ` with ${protocol}: true` : '';
      throw new Error(`no POST ${path}${what} within ${timeout / 1000} s`, { cause: err });
    });
  try {
    return (request.postDataJSON() ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}
