// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { diffSpecs, exitCodeFor, renderMarkdown } from './openapi-diff.mjs';

const SCRIPT = resolve(__dirname, 'openapi-diff.mjs');
const SNAPSHOT = resolve(__dirname, '../src/test/openapi/openapi.json');

/** The smallest spec with a called path, a request body behind a $ref, and a path nobody calls. */
function baseSpec() {
  return {
    openapi: '3.1.0',
    paths: {
      '/api/v3/events/{id}': {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
        get: {
          responses: {
            200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Event' } } } },
          },
        },
        patch: {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/UpdateEventRequest' } } },
          },
          responses: { 200: { description: 'ok' } },
        },
      },
      '/api/v3/unused': {
        get: { responses: { 204: { description: 'gone' } } },
      },
    },
    components: {
      schemas: {
        Event: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'integer' }, notes: { type: ['string', 'null'] } },
        },
        UpdateEventRequest: {
          type: 'object',
          properties: { notes: { type: 'string' }, archived: { type: 'integer' } },
        },
      },
    },
  };
}

/** What the contract test reports for the fixture: the dashboard calls both event operations. */
const CALLED = ['GET /api/v3/events/{id}', 'PATCH /api/v3/events/{id}'];

describe('diffSpecs', () => {
  it('finds nothing between a spec and itself', () => {
    const result = diffSpecs(baseSpec(), baseSpec());
    expect(result).toEqual({ added: [], removed: [], changed: [] });
    expect(exitCodeFor(result, CALLED)).toBe(0);
    expect(renderMarkdown(result, CALLED)).toContain('No differences');
  });

  it('reports an added path and exits 0', () => {
    const head = baseSpec();
    head.paths['/api/v3/tags'] = { get: { responses: { 200: { description: 'ok' } } } };
    const result = diffSpecs(baseSpec(), head);
    expect(result.added).toEqual(['GET /api/v3/tags']);
    expect(result.removed).toEqual([]);
    expect(result.changed).toEqual([]);
    expect(exitCodeFor(result, CALLED)).toBe(0);
    expect(renderMarkdown(result, CALLED)).toContain('GET /api/v3/tags');
  });

  it('exits 1 when a path the dashboard calls is removed', () => {
    const head = baseSpec();
    delete head.paths['/api/v3/events/{id}'];
    const result = diffSpecs(baseSpec(), head);
    expect(result.removed).toEqual(['GET /api/v3/events/{id}', 'PATCH /api/v3/events/{id}']);
    expect(exitCodeFor(result, CALLED)).toBe(1);
    const md = renderMarkdown(result, CALLED);
    expect(md).toContain('PATCH /api/v3/events/{id}');
    expect(md).toMatch(/called by src\/api/i);
  });

  it('exits 0 when the removed path is one the dashboard does not call', () => {
    const head = baseSpec();
    delete head.paths['/api/v3/unused'];
    const result = diffSpecs(baseSpec(), head);
    expect(result.removed).toEqual(['GET /api/v3/unused']);
    expect(exitCodeFor(result, CALLED)).toBe(0);
  });

  it('exits 1 when a request body gains a required field, seen through the $ref', () => {
    const head = baseSpec();
    head.components.schemas.UpdateEventRequest.required = ['notes'];
    const result = diffSpecs(baseSpec(), head);
    expect(result.changed.map((c) => c.operation)).toEqual(['PATCH /api/v3/events/{id}']);
    const [change] = result.changed;
    expect(change.changes.join('\n')).toMatch(/request body.*required/);
    expect(change.changes.join('\n')).toContain('notes');
    expect(exitCodeFor(result, CALLED)).toBe(1);
  });

  it('compares the resolved schema, not the text: an inlined $ref is no change', () => {
    const head = baseSpec();
    head.paths['/api/v3/events/{id}'].get.responses[200].content['application/json'].schema =
      structuredClone(head.components.schemas.Event);
    head.components.schemas.Event.description = 'A recorded event.';
    expect(diffSpecs(baseSpec(), head).changed).toEqual([]);
  });

  it('treats a renamed path parameter as a change to the same operation', () => {
    const head = baseSpec();
    const ops = head.paths['/api/v3/events/{id}'];
    ops.parameters[0].name = 'event_id';
    head.paths['/api/v3/events/{event_id}'] = ops;
    delete head.paths['/api/v3/events/{id}'];
    const result = diffSpecs(baseSpec(), head);
    expect(result.removed).toEqual([]);
    expect(result.added).toEqual([]);
    expect(result.changed.map((c) => c.operation)).toEqual(['GET /api/v3/events/{id}', 'PATCH /api/v3/events/{id}']);
    expect(exitCodeFor(result, CALLED)).toBe(1);
  });

  it('reports a changed response schema on an operation nobody calls without failing', () => {
    const head = baseSpec();
    head.paths['/api/v3/unused'].get.responses = { 200: { description: 'now with a body' } };
    const result = diffSpecs(baseSpec(), head);
    expect(result.changed.map((c) => c.operation)).toEqual(['GET /api/v3/unused']);
    expect(exitCodeFor(result, CALLED)).toBe(0);
  });

  it('survives the recursive schemas in the tracked snapshot', () => {
    const spec = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
    expect(diffSpecs(spec, structuredClone(spec))).toEqual({ added: [], removed: [], changed: [] });
  });
});

describe('command line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openapi-diff-'));
  const write = (name, value) => {
    const file = join(dir, name);
    writeFileSync(file, JSON.stringify(value));
    return file;
  };

  it('exits 0 for the tracked snapshot against itself', () => {
    const called = write('called.json', CALLED);
    const out = execFileSync('node', [SCRIPT, '--base', SNAPSHOT, '--head', SNAPSHOT, '--called', called], {
      encoding: 'utf8',
    });
    expect(out).toContain('No differences');
  });

  it('exits 1 and writes the report to --out when a called operation is removed', () => {
    const head = baseSpec();
    delete head.paths['/api/v3/events/{id}'];
    const report = join(dir, 'report.md');
    const run = spawnSync(
      'node',
      [SCRIPT, '--base', write('base.json', baseSpec()), '--head', write('head.json', head),
        '--called', write('called2.json', CALLED), '--out', report],
      { encoding: 'utf8' },
    );
    expect(run.status).toBe(1);
    expect(readFileSync(report, 'utf8')).toBe(run.stdout);
    expect(run.stdout).toContain('Removed');
  });

  it('says what to pass when an argument is missing', () => {
    const run = spawnSync('node', [SCRIPT, '--base', SNAPSHOT], { encoding: 'utf8' });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain('--head');
  });
});
