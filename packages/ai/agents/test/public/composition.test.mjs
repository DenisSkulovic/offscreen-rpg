// The composition entry as built: what composeAgent and createToolServices connect (AGT-39, AGT-76).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createToolServices } from '../../dist/composition/index.js';
import { groupToolName } from '../fixtures/local-tools/catalog.mjs';

test('AGT-39 the definition lists the tools in declared order as plain JSON, identically for the same input', async () => {
  const compose = async () => {
    const entry = await import(
      `../../dist/composition/index.js?fresh=${Date.now()}`
    );
    const catalog = await import(
      `../fixtures/local-tools/catalog.mjs?fresh=${Date.now()}`
    );
    const result = entry.composeAgent(catalog.createCatalogInput());
    assert.ok(result.ok, JSON.stringify(result));
    return result;
  };
  const { definition, bindings } = await compose();
  assert.deepEqual(Object.keys(definition), ['tools', 'terminal', 'limits']);
  assert.equal(definition.tools.length, 101);
  assert.equal(definition.tools[0].name, 'catalog_ping_v1');
  assert.equal(definition.tools[100].name, groupToolName(10, 10));
  assert.deepEqual(
    bindings.names,
    definition.tools.map((t) => t.name),
  );
  assert.deepEqual(JSON.parse(JSON.stringify(definition)), definition);
  // A fresh module instance composes the identical definition.
  const rebuilt = await compose();
  assert.equal(JSON.stringify(rebuilt.definition), JSON.stringify(definition));
});

test('AGT-76 createToolServices holds exactly the workspace tools', () => {
  assert.deepEqual(Object.keys(createToolServices()), ['workspaceTools']);
});
