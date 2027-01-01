// The composition entry as built: what composeAgent and createToolServices connect (AGT-39, AGT-76).
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { z } from 'zod';
import { createToolServices } from '../../dist/src/composition/index.js';
import { groupToolName } from '../fixtures/local-tools/catalog.js';

test('AGT-39 the definition lists the tools in declared order as plain JSON, identically for the same input', async () => {
  const compose = async () => {
    vi.resetModules();
    const entry = await import('../../dist/src/composition/index.js');
    const catalog = await import('../fixtures/local-tools/catalog.js');
    const result = entry.composeAgent(catalog.createCatalogInput());
    assert.ok(result.ok, JSON.stringify(result));
    return result;
  };
  const { definition, bindings } = await compose();
  assert.deepEqual(Object.keys(definition), ['tools', 'terminal']);
  assert.equal(definition.tools.length, 101);
  assert.equal(definition.tools[0]?.name, 'catalog_ping_v1');
  assert.equal(definition.tools[100]?.name, groupToolName(10, 10));
  assert.deepEqual(
    bindings.names,
    definition.tools.map((t) => t.name),
  );
  assert.deepEqual(JSON.parse(JSON.stringify(definition)), definition);
  // A fresh module instance composes the identical definition.
  const rebuilt = await compose();
  assert.equal(JSON.stringify(rebuilt.definition), JSON.stringify(definition));
});

test('AGT-121 AGT-124 AGT-75 a wrong definition is refused by composeAgent, which gives neither definition nor bindings', async () => {
  const entry = await import('../../dist/src/composition/index.js');
  const catalog = await import('../fixtures/local-tools/catalog.js');
  const input = catalog.createCatalogInput();
  const [first] = input.tools;
  assert.ok(first);
  const many = Array.from({ length: 129 }, (_, i) =>
    entry.bindLocalTool(
      {
        name: `tool_${String(i)}`,
        description: 'A tool.',
        kind: 'read',
        inputSchema: z.strictObject({}),
        outputSchema: z.strictObject({}),
      },
      () => Promise.resolve({}),
    ),
  );
  const wrong = [
    [{ terminal: { tool: first.name } }, 'invalid-terminal'], // a read tool
    [{ terminal: { tool: 'missing_tool' } }, 'invalid-terminal'],
    [
      {
        tools: [
          {
            name: 'Bad-Name',
            kind: first.kind,
            definition: first.definition,
            invoke: () => Promise.reject(new Error('never run')),
          },
        ],
      },
      'malformed',
    ],
    [{ tools: [first, first] }, 'tool-collision'],
    [{ tools: many }, 'oversized'],
  ] as const;
  for (const [over, code] of wrong) {
    const result = entry.composeAgent({ ...input, ...over });
    assert.ok(!result.ok, code);
    assert.deepEqual(Object.keys(result), ['ok', 'code', 'detail']);
    assert.equal(result.code, code);
  }
});

test('AGT-76 createToolServices holds the workspace tools and the invocation settlement', async () => {
  const services = createToolServices();
  assert.deepEqual(Object.keys(services), [
    'workspaceTools',
    'invocationSettlement',
  ]);
  const settled = await services.invocationSettlement.settle({
    isWrite: false,
    signal: new AbortController().signal,
    effectKey: 'turn-1:e0',
    run: () => Promise.resolve('x'),
    project: () => ({ ok: true, output: 'x' }),
  });
  assert.deepEqual(settled.outcome, { kind: 'ok', output: 'x' });
});
