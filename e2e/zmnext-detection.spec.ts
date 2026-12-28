import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, gotoSkin, SKINS, seededOnly } from './fixtures';
import { SEED } from './seed/seed-data';

/**
 * The Detection page (`/monitors/$id/detection`). The seeded server has no
 * zm-next, so the monitor's engine and zm-next's own answers are filled in
 * here; everything else is the real server.
 */
const MON = SEED.monitors.frontDoor;
const SCHEMA = {
  properties: {
    class_filter: { type: 'array', items: { type: 'integer' }, title: 'Objects to look for', 'x-choices': 'classes' },
    conf_threshold: { type: 'number', title: 'Minimum confidence', minimum: 0, maximum: 1 },
    max_fps: { type: 'number', title: 'Frames to look at', minimum: 0, 'x-unit': 'fps' },
  },
};

async function withZmNext(page: Page) {
  const saved: unknown[] = [];
  let settings = {};
  const defaults = { model_path: 'yolo26n.onnx', conf_threshold: 0.35, max_fps: 0 };
  await page.route(`**/api/v3/monitors/${MON}`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: {
      ...(await response.json()), capture_engine: 'zm-next', zmnext_available: true, capturing: 'Always', analysing: 'Always', recording: 'OnMotion',
    } });
  });
  await page.route('**/api/v3/zmnext/plugins', (route) => route.fulfill({ json: { plugins: [{ kind: 'decode_detect', schema: SCHEMA }] } }));
  await page.route('**/api/v3/zmnext/models', (route) =>
    route.fulfill({ json: { models: [{ name: 'yolo26n.onnx', class_names: ['person', 'bicycle', 'car'] }] } }));
  await page.route(`**/api/v3/monitors/${MON}/zmnext`, (route) => route.fulfill({ json: {
    monitor_id: MON, supervised: true, worker: { state: 'running', failure_reason: null, restart_count: 0 },
    live: { state: 'running', streams: { 0: { state: 'streaming' } }, degraded: {} },
  } }));
  await page.route(`**/api/v3/monitors/${MON}/events`, (route) => route.fulfill({ status: 404, json: {} }));
  await page.route(`**/api/v3/monitors/${MON}/detection`, async (route) => {
    if (route.request().method() === 'PUT') {
      settings = route.request().postDataJSON();
      saved.push(settings);
    }
    await route.fulfill({ json: { monitor_id: MON, settings, defaults, effective: { ...defaults, ...settings }, in_use: true } });
  });
  return saved;
}

test.describe('Detection page', () => {
  test.skip(seededOnly.condition, seededOnly.reason);
  test.describe.configure({ mode: 'parallel' });

  for (const skin of SKINS) {
    test(`${skin}: shows, changes and saves what a monitor looks for @flow:detection.save @skin:${skin} @route:monitors.detection`, async ({ loggedInPage: page }) => {
      const saved = await withZmNext(page);
      await gotoSkin(page, `/monitors/${MON}/detection`, skin);
      const looksFor = page.getByRole('region', { name: 'Looks for' });
      await expect(looksFor.getByLabel('Minimum confidence')).toHaveAttribute('placeholder', 'Default (0.35)');
      await expect(page.getByRole('region', { name: 'Records' })).toContainText('When it finds something');
      await expect(page.getByTestId('detection-working')).toContainText('Working.');

      const axe = new AxeBuilder({ page }).include('#root').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
      // Classic keeps ZoneMinder's own colours (a11y-baseline.json).
      if (skin === 'classic') axe.disableRules(['color-contrast']);
      const { violations } = await axe.analyze();
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

      await looksFor.getByRole('combobox', { name: 'Objects to look for' }).selectOption('car');
      await looksFor.getByText('More settings').click();
      await looksFor.getByLabel(/^Frames to look at/).fill('5');
      const save = page.getByRole('button', { name: 'Save', exact: true });
      await save.click();
      await expect(save).toBeDisabled();
      expect(saved).toEqual([{ class_filter: [2], max_fps: 5 }]);

      await page.reload();
      await expect(looksFor.getByText('car', { exact: true }).first()).toBeVisible();
      await looksFor.getByText('More settings').click();
      await expect(looksFor.getByLabel(/^Frames to look at/)).toHaveValue('5');
    });
  }
});
