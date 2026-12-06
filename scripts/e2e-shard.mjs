#!/usr/bin/env node
/**
 * Which spec files one CI shard runs.
 *
 *   node scripts/e2e-shard.mjs --shard 2/4 --project firefox
 *   node scripts/e2e-shard.mjs --weights <dir of timings.json files>
 *
 * Playwright's own `--shard` splits by test count, and the specs are far from
 * equal: on the first sharded run one Firefox shard took 172 s and another
 * 81 s. This packs the files by how long they took last time instead
 * (`e2e/shard-weights.json`, seconds per file per project), heaviest first
 * into whichever shard is lightest. A spec with no recorded weight counts as
 * DEFAULT_SECONDS, so a new file is still run; refresh the weights now and
 * then from the `e2e-timings-*` artifacts of a CI run with `--weights`.
 */
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const WEIGHTS = path.join(ROOT, 'e2e/shard-weights.json');
const DEFAULT_SECONDS = 30;

/** Heaviest first into the lightest shard. Ties break on the name, so the
 * split is the same on every runner. */
export function pack(files, weightOf, total) {
  const shards = Array.from({ length: total }, () => ({ seconds: 0, files: [] }));
  const ordered = [...files].sort((a, b) => weightOf(b) - weightOf(a) || a.localeCompare(b));
  for (const file of ordered) {
    const target = shards.reduce((best, s) => (s.seconds < best.seconds ? s : best));
    target.files.push(file);
    target.seconds += weightOf(file);
  }
  return shards.map((s) => s.files.sort());
}

function walkTimings(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walkTimings(full, out);
    else if (name === 'timings.json') out.push(full);
  }
  return out;
}

function recordWeights(dir) {
  const weights = {};
  const visit = (suite, file) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) {
        // The first attempt only: a retried timeout says nothing about cost.
        const ms = t.results[0]?.status === 'skipped' ? 0 : (t.results[0]?.duration ?? 0);
        weights[file] ??= {};
        weights[file][t.projectName] = (weights[file][t.projectName] ?? 0) + ms;
      }
    }
    for (const child of suite.suites ?? []) visit(child, file);
  };
  for (const report of walkTimings(dir)) {
    for (const suite of JSON.parse(readFileSync(report, 'utf8')).suites) visit(suite, suite.file);
  }
  const sorted = Object.fromEntries(
    Object.keys(weights).sort().map((file) => [
      file,
      Object.fromEntries(Object.entries(weights[file]).sort().map(([p, ms]) => [p, Math.round(ms / 1000)])),
    ]),
  );
  writeFileSync(WEIGHTS, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`wrote ${path.relative(ROOT, WEIGHTS)} (${Object.keys(sorted).length} specs)`);
}

function main(argv) {
  const projects = [];
  let shard;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--weights') return recordWeights(argv[i + 1]);
    if (argv[i] === '--project') projects.push(argv[(i += 1)]);
    if (argv[i] === '--shard') shard = argv[(i += 1)];
  }
  const [index, total] = (shard ?? '').split('/').map(Number);
  if (!(index >= 1 && index <= total) || projects.length === 0) {
    console.error('usage: e2e-shard.mjs --shard <i>/<n> --project <name> [--project <name>]');
    process.exit(2);
  }
  const weights = JSON.parse(readFileSync(WEIGHTS, 'utf8'));
  const files = readdirSync(path.join(ROOT, 'e2e')).filter((f) => f.endsWith('.spec.ts'));
  const weightOf = (file) => {
    const known = weights[file];
    if (!known) return DEFAULT_SECONDS;
    return projects.reduce((sum, p) => sum + (known[p] ?? 0), 0);
  };
  console.log(pack(files, weightOf, total)[index - 1].map((f) => `e2e/${f}`).join(' '));
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
