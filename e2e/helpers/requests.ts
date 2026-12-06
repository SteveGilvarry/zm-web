import type { Page, Request } from '@playwright/test';

/**
 * Assert that no request matching `matches` is sent within `ms`. It fails
 * as soon as one is, naming its URL, instead of sleeping the whole window and
 * counting afterwards. Use it for "the page sends nothing more": a second
 * list query, a stream start while paused.
 */
export async function expectNoRequest(
  page: Page,
  matches: (r: Request) => boolean,
  ms: number,
  what = 'a matching request',
): Promise<void> {
  const sent = await page.waitForRequest(matches, { timeout: ms }).catch(() => null);
  if (sent) throw new Error(`expected no ${what} within ${ms} ms, but the page sent ${sent.method()} ${sent.url()}`);
}
