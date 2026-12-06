#!/usr/bin/env node
/**
 * A pull request that changes UI code must also change a test.
 *
 *   node scripts/changed-ui-needs-test.mjs <base> <head>
 *   PR_LABELS='["no-ui-change"]' node scripts/changed-ui-needs-test.mjs <base> <head>
 *
 * UI files are components and pages under src/skins, src/features and
 * src/components, plus the use*.ts page hooks under src/features. A test change
 * is any changed *.test.ts(x) under src/ or any changed e2e/*.spec.ts.
 *
 * The label `no-ui-change` skips the check, for a rename or a token-only change
 * where no test could say anything new. CI passes the labels from the event
 * payload as a JSON array in PR_LABELS; a missing label counts as not set.
 *
 * Deleted files are left out of the diff: removing a component is not a change
 * a test can cover, and removing a test is not a test change.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SKIP_LABEL = 'no-ui-change';

const TEST = /\.test\.tsx?$/;
const UI_COMPONENT = /^src\/(skins|features|components)\/.+\.tsx$/;
const PAGE_HOOK = /^src\/features\/(.+\/)?use[^/]*\.ts$/;
const E2E_SPEC = /^e2e\/[^/]+\.spec\.ts$/;

/** @param {string} file */
export function isUiFile(file) {
  if (TEST.test(file)) return false;
  return UI_COMPONENT.test(file) || PAGE_HOOK.test(file);
}

/** @param {string} file */
export function isTestFile(file) {
  return (file.startsWith('src/') && TEST.test(file)) || E2E_SPEC.test(file);
}

/** @param {string | undefined} raw a JSON array of label names */
export function parseLabels(raw) {
  if (!raw || !raw.trim()) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.filter((l) => typeof l === 'string') : [];
}

/**
 * @param {{ files: string[], labels: string[] }} input
 * @returns {{ ok: boolean, skipped: boolean, uiFiles: string[], testFiles: string[], message: string }}
 */
export function checkChangedUi({ files, labels }) {
  const uiFiles = files.filter(isUiFile);
  const testFiles = files.filter(isTestFile);

  if (labels.includes(SKIP_LABEL)) {
    return {
      ok: true,
      skipped: true,
      uiFiles,
      testFiles,
      message:
        `Skipped: the pull request carries the \`${SKIP_LABEL}\` label, so a UI change ` +
        `without a test change is allowed (${uiFiles.length} UI file(s) changed).`,
    };
  }

  if (uiFiles.length === 0) {
    return { ok: true, skipped: false, uiFiles, testFiles, message: 'No UI files changed.' };
  }

  if (testFiles.length > 0) {
    return {
      ok: true,
      skipped: false,
      uiFiles,
      testFiles,
      message: `${uiFiles.length} UI file(s) changed, with ${testFiles.length} test file(s).`,
    };
  }

  return {
    ok: false,
    skipped: false,
    uiFiles,
    testFiles,
    message: [
      'These UI files changed and no test did:',
      ...uiFiles.map((f) => `  ${f}`),
      '',
      'Add or change a test that covers the change: a *.test.ts(x) under src/ or an e2e/*.spec.ts.',
      `If no test can say anything new (a rename, a token-only change), ask a maintainer for the \`${SKIP_LABEL}\` label.`,
    ].join('\n'),
  };
}

/** Files changed between base and head, deletions left out. */
export function changedFiles(base, head) {
  const out = execFileSync('git', ['diff', '--name-only', '--diff-filter=d', `${base}...${head}`], {
    encoding: 'utf8',
  });
  return out.split('\n').filter(Boolean);
}

function main() {
  const [base, head] = process.argv.slice(2);
  if (!base || !head) {
    console.error('usage: node scripts/changed-ui-needs-test.mjs <base> <head>');
    process.exit(2);
  }
  const result = checkChangedUi({
    files: changedFiles(base, head),
    labels: parseLabels(process.env.PR_LABELS),
  });
  (result.ok ? console.log : console.error)(result.message);
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
