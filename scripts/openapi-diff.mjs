#!/usr/bin/env node
/**
 * Diff two zm-api OpenAPI specs by operation and by resolved schema.
 *
 *   node scripts/openapi-diff.mjs --base src/test/openapi/openapi.json \
 *     --head fresh.json --called called.json [--out report.md] \
 *     [--base-label "tracked snapshot"] [--head-label "zm-api master abc1234"]
 *
 * `--called` is a JSON array of `METHOD /path/{template}` strings: the
 * operations `src/api/` calls. `src/api/contract.test.ts` writes it when
 * ZM_CALLED_OPERATIONS_OUT names a file, so the list comes from the same
 * representative calls that test makes and is never kept by hand.
 *
 * Operations are matched by method and path template, with parameter names
 * blanked, so `/monitors/{id}` renamed to `/monitors/{monitor_id}` is a change
 * to one operation rather than a removal and an addition. Each operation is
 * compared after every `$ref` is followed and documentation-only keys
 * (description, title, summary, example) are dropped, so moving a schema into
 * components or rewording it is not drift.
 *
 * Prints a Markdown report (and writes it to --out). Exit status:
 *   0  no difference, or only additions and changes to operations nobody calls
 *   1  an operation `src/api/` calls was removed or changed
 *   2  bad arguments
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace'];
const DOC_KEYS = new Set(['description', 'title', 'summary', 'example', 'examples', 'externalDocs']);
const MAX_CHANGES_PER_OPERATION = 25;

/** `/events/{id}` and `/events/{event_id}` are the same route. */
const routeKey = (template) => template.replace(/\{[^}]+\}/g, '{}');
const opKey = (method, template) => `${method.toUpperCase()} ${routeKey(template)}`;

/** `GET /api/v3/events/{id}` → the key it is matched by. */
function keyOfLabel(label) {
  const [method, ...rest] = label.trim().split(/\s+/);
  return opKey(method, rest.join(' '));
}

/**
 * Follow every local `$ref` and drop documentation-only keys. A `$ref` that is
 * already being expanded higher up becomes `{ $recursive: name }`.
 */
function resolver(spec) {
  const lookup = (ref) => {
    if (!ref.startsWith('#/')) return undefined;
    return ref
      .slice(2)
      .split('/')
      .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))
      .reduce((node, part) => (node == null ? undefined : node[part]), spec);
  };
  const walk = (node, stack) => {
    if (Array.isArray(node)) return node.map((n) => walk(n, stack));
    if (node === null || typeof node !== 'object') return node;
    if (typeof node.$ref === 'string') {
      const ref = node.$ref;
      const { $ref: _ref, ...siblings } = node;
      if (stack.includes(ref)) return { $recursive: ref.split('/').pop() };
      const target = lookup(ref);
      if (target === undefined) return { $unresolved: ref };
      const resolved = walk(target, [...stack, ref]);
      const rest = walk(siblings, stack);
      return resolved && typeof resolved === 'object' && !Array.isArray(resolved) ? { ...resolved, ...rest } : resolved;
    }
    const out = {};
    for (const key of Object.keys(node).sort()) {
      if (DOC_KEYS.has(key)) continue;
      let value = walk(node[key], stack);
      if (key === 'required' && Array.isArray(value)) value = [...value].sort();
      out[key] = value;
    }
    return out;
  };
  return (node) => walk(node, []);
}

/** Every operation in a spec, keyed by `opKey`, as the shape that is compared. */
function operations(spec) {
  const resolve = resolver(spec);
  const out = new Map();
  for (const [template, item] of Object.entries(spec.paths ?? {})) {
    const pathParams = [...template.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const parameters = {};
      for (const raw of [...(item.parameters ?? []), ...(op.parameters ?? [])]) {
        const p = resolve(raw);
        // Path parameters by position, so a rename shows as a changed name.
        const slot = p.in === 'path' && pathParams.includes(p.name) ? `path #${pathParams.indexOf(p.name) + 1}` : `${p.in} ${p.name}`;
        parameters[slot] = p;
      }
      const responses = {};
      for (const [status, response] of Object.entries(op.responses ?? {})) responses[status] = resolve(response);
      out.set(opKey(method, template), {
        label: `${method.toUpperCase()} ${template}`,
        shape: {
          parameters,
          ...(op.requestBody ? { 'request body': resolve(op.requestBody) } : {}),
          responses,
        },
      });
    }
  }
  return out;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v));

/** `responses 200 content application/json schema properties id` → `responses 200 properties id`. */
function where(path) {
  return path
    .join(' ')
    .replace(/ content application\/json schema( |$)/, '$1')
    .replace(/ content (\S+) schema( |$)/, ' ($1)$2');
}

/** Human-readable differences between two resolved shapes. */
function deepDiff(a, b, path, out) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  const at = where(path);
  if (Array.isArray(a) && Array.isArray(b) && [...a, ...b].every((v) => !isPlainObject(v) && !Array.isArray(v))) {
    const gone = a.filter((v) => !b.includes(v));
    const added = b.filter((v) => !a.includes(v));
    if (gone.length) out.push(`${at}: removed ${gone.map(show).join(', ')}`);
    if (added.length) out.push(`${at}: added ${added.map(show).join(', ')}`);
    if (!gone.length && !added.length) out.push(`${at}: reordered`);
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      if (i >= a.length) out.push(`${at} [${i}]: added`);
      else if (i >= b.length) out.push(`${at} [${i}]: removed`);
      else deepDiff(a[i], b[i], [...path, `[${i}]`], out);
    }
    return out;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (!(key in b)) out.push(`${where([...path, key])}: removed`);
      else if (!(key in a)) out.push(`${where([...path, key])}: added ${show(b[key])}`.slice(0, 300));
      else deepDiff(a[key], b[key], [...path, key], out);
    }
    return out;
  }
  out.push(`${at}: ${show(a)} → ${show(b)}`.slice(0, 300));
  return out;
}

const byRoute = (x, y) => {
  const [mx, px] = x.split(' ');
  const [my, py] = y.split(' ');
  return px === py ? mx.localeCompare(my) : px.localeCompare(py);
};

/**
 * @returns {{ added: string[], removed: string[], changed: Array<{ operation: string, changes: string[] }> }}
 *   operations as `METHOD /template`, removed and changed under the base's template.
 */
export function diffSpecs(base, head) {
  const before = operations(base);
  const after = operations(head);
  const added = [];
  const removed = [];
  const changed = [];
  for (const [key, op] of before) {
    const next = after.get(key);
    if (!next) {
      removed.push(op.label);
      continue;
    }
    const changes = deepDiff(op.shape, next.shape, [], []);
    if (next.label !== op.label) changes.unshift(`path: ${op.label.split(' ')[1]} → ${next.label.split(' ')[1]}`);
    if (changes.length) changed.push({ operation: op.label, changes });
  }
  for (const [key, op] of after) if (!before.has(key)) added.push(op.label);
  return {
    added: added.sort(byRoute),
    removed: removed.sort(byRoute),
    changed: changed.sort((x, y) => byRoute(x.operation, y.operation)),
  };
}

function calledSet(called) {
  return new Set(called.map(keyOfLabel));
}

/** The removed and changed operations `src/api/` calls. */
export function breaking(result, called) {
  const set = calledSet(called);
  return [...result.removed, ...result.changed.map((c) => c.operation)].filter((label) => set.has(keyOfLabel(label)));
}

/** 1 when an operation `src/api/` calls was removed or changed, else 0. */
export function exitCodeFor(result, called) {
  return breaking(result, called).length > 0 ? 1 : 0;
}

export function renderMarkdown(result, called, { baseLabel = 'base', headLabel = 'head' } = {}) {
  const set = calledSet(called);
  const isCalled = (label) => set.has(keyOfLabel(label));
  const mark = (label) => (isCalled(label) ? ' (called by src/api/)' : '');
  const lines = ['## zm-api contract diff', '', `Base: ${baseLabel}. Head: ${headLabel}.`, ''];
  const { added, removed, changed } = result;
  if (!added.length && !removed.length && !changed.length) {
    lines.push('No differences: every operation and its resolved schemas match.', '');
    return lines.join('\n');
  }
  const hits = breaking(result, called);
  lines.push(`${removed.length} removed, ${changed.length} changed, ${added.length} added.`, '');
  if (hits.length) {
    lines.push(
      `**${hits.length} of them are called by src/api/.** Refresh \`src/test/openapi/openapi.json\` from zm-api ` +
        '(see `src/test/openapi/README.md`), run `npm test`, and fix the wrappers and fixtures the contract test names.',
      '',
    );
  } else {
    lines.push('None of the removed or changed operations is called by src/api/, so this is not a failure.', '');
  }
  if (removed.length) {
    lines.push('### Removed', '');
    for (const label of removed) lines.push(`- \`${label}\`${mark(label)}`);
    lines.push('');
  }
  if (changed.length) {
    lines.push('### Changed', '');
    // Called operations first: they are the ones that fail the run.
    const ordered = [...changed.filter((c) => isCalled(c.operation)), ...changed.filter((c) => !isCalled(c.operation))];
    for (const { operation, changes } of ordered) {
      lines.push(`#### \`${operation}\`${mark(operation)}`, '');
      for (const change of changes.slice(0, MAX_CHANGES_PER_OPERATION)) lines.push(`- ${change.replace(/`/g, "'")}`);
      if (changes.length > MAX_CHANGES_PER_OPERATION) lines.push(`- and ${changes.length - MAX_CHANGES_PER_OPERATION} more`);
      lines.push('');
    }
  }
  if (added.length) {
    lines.push('### Added', '');
    for (const label of added) lines.push(`- \`${label}\``);
    lines.push('');
  }
  return lines.join('\n');
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`);
    args[argv[i].slice(2)] = argv[i + 1];
  }
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    const missing = ['base', 'head', 'called'].filter((k) => !args[k]);
    if (missing.length) throw new Error(`missing ${missing.map((k) => `--${k}`).join(', ')}`);
  } catch (err) {
    process.stderr.write(
      `${err.message}\nUsage: node scripts/openapi-diff.mjs --base <spec.json> --head <spec.json> --called <called.json> [--out <report.md>]\n` +
        'Make called.json with: ZM_CALLED_OPERATIONS_OUT=called.json npx vitest run src/api/contract.test.ts\n',
    );
    process.exit(2);
  }
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const result = diffSpecs(read(args.base), read(args.head));
  const called = read(args.called);
  const report = renderMarkdown(result, called, {
    baseLabel: args['base-label'] ?? args.base,
    headLabel: args['head-label'] ?? args.head,
  });
  process.stdout.write(report);
  if (args.out) writeFileSync(args.out, report);
  process.exit(exitCodeFor(result, called));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
