// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkChangedUi, isTestFile, isUiFile, parseLabels } from './changed-ui-needs-test.mjs';

const PAGE = 'src/skins/classic/pages/console.tsx';

describe('checkChangedUi', () => {
  it('fails a diff that changes a UI file and no test', () => {
    const result = checkChangedUi({ files: [PAGE], labels: [] });
    expect(result.ok).toBe(false);
    expect(result.uiFiles).toEqual([PAGE]);
    expect(result.message).toContain(PAGE);
    expect(result.message).toContain('no-ui-change');
  });

  it('passes when a unit test changes too', () => {
    const result = checkChangedUi({
      files: [PAGE, 'src/skins/classic/pages/console.test.tsx'],
      labels: [],
    });
    expect(result.ok).toBe(true);
    expect(result.skipped).toBe(false);
  });

  it('passes when an e2e spec changes too', () => {
    expect(checkChangedUi({ files: [PAGE, 'e2e/console.spec.ts'], labels: [] }).ok).toBe(true);
  });

  it('passes a docs-only diff', () => {
    const result = checkChangedUi({ files: ['docs/DESIGN.md', 'README.md'], labels: [] });
    expect(result.ok).toBe(true);
    expect(result.uiFiles).toEqual([]);
  });

  it('skips when the no-ui-change label is set, and says so', () => {
    const result = checkChangedUi({ files: [PAGE], labels: ['bug', 'no-ui-change'] });
    expect(result.ok).toBe(true);
    expect(result.skipped).toBe(true);
    expect(result.message).toContain('no-ui-change');
  });
});

describe('isUiFile', () => {
  it.each([
    'src/skins/modern/pages/events.list.tsx',
    'src/features/events/EventRow.tsx',
    'src/components/common/Panel.tsx',
    'src/features/events/useEventsPage.ts',
  ])('counts %s', (file) => expect(isUiFile(file)).toBe(true));

  it.each([
    'src/skins/modern/pages/events.list.test.tsx',
    'src/features/events/useEventsPage.test.ts',
    'src/features/events/rules.ts',
    'src/api/events.ts',
    'src/routes/events.tsx',
    'src/components/common/useless.d.ts',
  ])('ignores %s', (file) => expect(isUiFile(file)).toBe(false));
});

describe('isTestFile', () => {
  it.each(['src/api/events.test.ts', 'src/skins/x.test.tsx', 'e2e/watch.spec.ts'])(
    'counts %s',
    (file) => expect(isTestFile(file)).toBe(true),
  );

  it.each(['e2e/routes.ts', 'e2e/helpers/auth.spec.ts', 'scripts/x.test.mjs', 'src/test/server.ts'])(
    'ignores %s',
    (file) => expect(isTestFile(file)).toBe(false),
  );
});

describe('parseLabels', () => {
  it('reads the JSON array the workflow passes', () => {
    expect(parseLabels('["no-ui-change","bug"]')).toEqual(['no-ui-change', 'bug']);
  });

  it('treats an empty or missing value as no labels', () => {
    expect(parseLabels('')).toEqual([]);
    expect(parseLabels(undefined)).toEqual([]);
    expect(parseLabels('[]')).toEqual([]);
  });
});
