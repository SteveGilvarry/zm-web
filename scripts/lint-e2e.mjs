#!/usr/bin/env node
// Bans two patterns in e2e/ that made checks fail in CI for reasons in the
// test, not the app (docs/superpowers/plans/2026-12-06-release-r3-test-hardening.md, Task 5).
//
// - `.url().endsWith(`: a URL can carry a query string, so the suffix never
//   matches. Compare the parsed pathname, or use expectPath for the page.
// - `waitForTimeout(`: a fixed wait either races the app or wastes time. Wait
//   for the request, response or state that the check is about.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RULES = [
  {
    pattern: /\bpage\.url\(\)\s*\.endsWith\(/,
    message:
      'page.url() can carry a query string, so endsWith misses it. Use expectPath(page, pathname, params) from e2e/helpers/url.ts.',
  },
  {
    pattern: /\.url\(\)\s*\.endsWith\(/,
    skipIf: /\bpage\.url\(\)\s*\.endsWith\(/,
    message:
      'A request URL can carry a query string, so endsWith misses it. Compare new URL(r.url()).pathname instead.',
  },
  {
    pattern: /\bwaitForTimeout\(/,
    message:
      'A fixed wait races the app or wastes time. Wait for what the check is about: a request or response, a locator, waitForStreamStart (e2e/helpers/stream.ts), or expectNoRequest (e2e/helpers/requests.ts) for "nothing more is sent".',
  },
];

/** Blank out comments, keeping line breaks so line numbers stay true. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

/** Problems in one file's source, each with its 1-based line. */
export function lintSource(src, file) {
  const problems = [];
  stripComments(src)
    .split('\n')
    .forEach((text, i) => {
      for (const rule of RULES) {
        if (rule.pattern.test(text) && !(rule.skipIf && rule.skipIf.test(text))) {
          problems.push({ file, line: i + 1, message: rule.message });
        }
      }
    });
  return problems;
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === 'seed' ? [] : walk(full);
    return /\.tsx?$/.test(d.name) ? [full] : [];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const problems = walk(path.join(root, 'e2e')).flatMap((f) =>
    lintSource(readFileSync(f, 'utf8'), path.relative(root, f)),
  );
  for (const p of problems) console.error(`${p.file}:${p.line}: ${p.message}`);
  if (problems.length) {
    console.error(`\nlint:e2e found ${problems.length} problem(s).`);
    process.exit(1);
  }
  console.log('lint:e2e: no problems.');
}
