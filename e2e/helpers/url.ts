import { expect, type Page } from '@playwright/test';

/**
 * Wait until the page sits on `pathname` and each named search param has the
 * given value (`null` means absent). Other params are ignored, so
 * `expectPath(page, '/events', { monitor_id: '1,4' })` passes for
 * `/events?monitor_id=1,4&start=…`. A suffix check on `page.url()` misses
 * as soon as the app adds a query string.
 */
export async function expectPath(
  page: Page,
  pathname: string,
  params: Record<string, string | null> = {},
  options: { timeout?: number } = {},
): Promise<void> {
  const read = () => {
    const url = new URL(page.url());
    return {
      pathname: url.pathname,
      ...Object.fromEntries(Object.keys(params).map((k) => [k, url.searchParams.get(k)])),
    };
  };
  await expect
    .poll(read, { message: `expected the page at ${pathname} with ${JSON.stringify(params)}`, ...options })
    .toEqual({ pathname, ...params });
}
