import type { Page } from '@playwright/test';

/**
 * Answer `GET /api/v3/configs` with the real table plus `values`, for this
 * page only. A row the seed lacks is added. Use it for a setting that would
 * change what other workers see if it were written to the shared database,
 * such as the viewing timeout. Call it before the page loads.
 */
export async function overrideConfig(page: Page, values: Record<string, string>): Promise<void> {
  await page.route((url) => url.pathname === '/api/v3/configs', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { items?: Array<{ name: string; value: string; [key: string]: unknown }> };
    const items = body.items ?? [];
    for (const [name, value] of Object.entries(values)) {
      const row = items.find((r) => r.name === name);
      if (row) row.value = value;
      else items.push({ ...items[0], id: -1 - items.length, name, value });
    }
    await route.fulfill({ response, json: { ...body, items } });
  });
}
