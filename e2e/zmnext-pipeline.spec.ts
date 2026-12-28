import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * The stages of a zm-next monitor (`/monitors/$id/pipeline`). The seeded server has no
 * zm-next, so the monitor's engine and zm-next's own answers are filled in
 * here; everything else is the real server.
 */
const MON = SEED.monitors.frontDoor;
const PLUGINS = [
  {
    kind: 'decode_detect',
    schema: {
      'x-ui': { label: 'Object detection', group: 'detect' }, 'x-frames': { in: 'compressed' }, 'x-events': { in: [], out: ['detection'] },
      properties: { conf_threshold: { type: 'number', title: 'Minimum confidence', minimum: 0, maximum: 1, default: 0.25 } },
    },
  },
  {
    kind: 'tracker',
    schema: {
      'x-ui': { label: 'Tracker', group: 'track' }, 'x-events': { in: ['detection'], out: ['tracked_detection'] },
      properties: { max_age: { type: 'integer', title: 'Keep a lost object for', minimum: 0, default: 30 } },
    },
  },
  // zm-next has over 20 kinds, a longer list than the window.
  ...Array.from({ length: 20 }, (_, i) => ({ kind: `more_${i}`, schema: { 'x-ui': { label: `More ${i}`, group: 'output', summary: 'Fills the list.' }, properties: {} } })),
];

async function withZmNext(page: Page) {
  const saved: unknown[] = [];
  let graph: unknown = { plugins: [{ id: 'detect', kind: 'decode_detect', cfg: {} }] };
  let stored = false;
  await page.route(`**/api/v3/monitors/${MON}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), capture_engine: 'zm-next', zmnext_available: true } });
  });
  await page.route('**/api/v3/zmnext/plugins', (route) => route.fulfill({ json: { plugins: PLUGINS } }));
  await page.route('**/api/v3/zmnext/models', (route) => route.fulfill({ json: { models: [] } }));
  await page.route(`**/api/v3/monitors/${MON}/detection`, (route) =>
    route.fulfill({ json: { monitor_id: MON, settings: {}, effective: {}, defaults: { model_path: 'yolo.onnx' }, applies: [], in_use: !stored } }));
  await page.route(`**/api/v3/monitors/${MON}/pipeline/validate`, (route) => route.fulfill({ json: { valid: true, errors: [] } }));
  await page.route(`**/api/v3/monitors/${MON}/pipeline`, async (route) => {
    if (route.request().method() === 'PUT') {
      graph = route.request().postDataJSON();
      stored = true;
      saved.push(graph);
    }
    await route.fulfill({ json: { monitor_id: MON, stored, graph } });
  });
  return saved;
}

test.describe('Stages of a zm-next monitor', () => {
  test.skip(seededOnly.condition, seededOnly.reason);

  for (const skin of SKINS) {
    test(`${skin}: adds a stage and saves it, after asking @flow:stages.save @skin:${skin} @route:monitors.pipeline`, async ({ loggedInPage: page }) => {
      const saved = await withZmNext(page);
      await gotoSkin(page, `/monitors/${MON}/detection`, skin);
      await page.getByRole('link', { name: 'Advanced: the stages' }).click();
      const stages = page.getByRole('list', { name: 'Stages' });
      await expect(stages.getByRole('button', { name: /^Object detection/ })).toBeVisible();

      await page.getByRole('button', { name: 'Add a stage' }).click();
      const kinds = page.getByRole('dialog');
      await expect(kinds.getByRole('button', { name: /^Object detection/ })).toBeInViewport();
      await kinds.getByRole('button', { name: /^More 19/ }).scrollIntoViewIfNeeded();
      await expect(kinds.getByRole('button', { name: /^More 19/ })).toBeInViewport();
      await kinds.getByRole('button', { name: /^Tracker/ }).click();
      await page.getByLabel('Keep a lost object for').fill('50');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Save these stages' });
      await expect(dialog).toBeVisible();
      expect(saved).toEqual([]);
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();

      await expect(page.getByRole('button', { name: 'Back to default' })).toBeVisible();
      expect(saved).toEqual([{ plugins: [
        { id: 'detect', kind: 'decode_detect', cfg: {}, children: [{ id: 'tracker', kind: 'tracker', cfg: { max_age: 50 } }] },
      ] }]);
    });
  }
});
