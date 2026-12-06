// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { lintSource } from './lint-e2e.mjs';

const spec = (body) => `import { test, expect } from './fixtures';\n\ntest('x', async ({ page }) => {\n${body}\n});\n`;

describe('lint-e2e', () => {
  it('flags endsWith on page.url()', () => {
    const problems = lintSource(spec("  expect(page.url().endsWith('/events')).toBe(true);"), 'e2e/x.spec.ts');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ file: 'e2e/x.spec.ts', line: 4 });
    expect(problems[0].message).toMatch(/expectPath/);
  });

  it('flags endsWith on a request or response URL', () => {
    const problems = lintSource(
      spec("  await page.waitForResponse((r) => r.url().endsWith('/api/v3/groups'));"),
      'e2e/x.spec.ts',
    );
    expect(problems).toHaveLength(1);
    expect(problems[0].message).toMatch(/pathname/);
  });

  it('passes a check that uses expectPath', () => {
    const src = spec("  await expectPath(page, '/events', { monitor_id: '1,4' });");
    expect(lintSource(src, 'e2e/x.spec.ts')).toEqual([]);
  });

  it('passes endsWith on a parsed pathname', () => {
    const src = spec("  page.on('request', (r) => new URL(r.url()).pathname.endsWith('/alarm'));");
    expect(lintSource(src, 'e2e/x.spec.ts')).toEqual([]);
  });

  it('flags a fixed wait', () => {
    const problems = lintSource(spec('  await page.waitForTimeout(1_500);'), 'e2e/x.spec.ts');
    expect(problems).toHaveLength(1);
    expect(problems[0].message).toMatch(/expectNoRequest|waitForStreamStart/);
  });

  it('ignores the patterns inside comments', () => {
    const src = spec('  // page.waitForTimeout(1_500) used to sit here\n  /* page.url().endsWith(x) */');
    expect(lintSource(src, 'e2e/x.spec.ts')).toEqual([]);
  });

  it('reports every problem with its own line', () => {
    const src = spec("  await page.waitForTimeout(1);\n  page.url().endsWith('/a');");
    expect(lintSource(src, 'e2e/x.spec.ts').map((p) => p.line)).toEqual([4, 5]);
  });
});
