import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { composeAgent } from '../../dist/composition/compose.js';
import {
  DEFINITION_CAPS,
  validateExecutionDefinition,
} from '../../dist/composition/definition.js';
import { createEditingTools } from '../fixtures/local-tools/editing.mjs';
import {
  createCatalogInput,
  groupToolName,
  readTool,
  unadmittedToolNames,
} from '../fixtures/local-tools/catalog.mjs';

const composed = (input = createCatalogInput()) => {
  const result = composeAgent(input);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
};
const ctx = () => ({ effectKey: 'e1', signal: new AbortController().signal });

test('composition follows declared order and is deterministic', () => {
  const { definition, bindings } = composed();
  assert.deepEqual(Object.keys(definition), ['tools', 'terminal', 'limits']);
  assert.equal(definition.tools.length, 101);
  assert.equal(definition.tools[0].name, 'catalog_ping_v1');
  assert.equal(definition.tools[1].name, groupToolName(1, 1));
  assert.equal(definition.tools[100].name, groupToolName(10, 10));
  assert.deepEqual(
    bindings.names,
    definition.tools.map((t) => t.name),
  );
  assert.equal(
    JSON.stringify(composed().definition),
    JSON.stringify(definition),
  );
});

test('a fresh import composes an identical definition and working bindings', async () => {
  const { definition } = composed();
  const fresh = await import(
    `../../dist/composition/compose.js?fresh=${Date.now()}`
  );
  const catalog = await import(
    `../fixtures/local-tools/catalog.mjs?fresh=${Date.now()}`
  );
  const counters = {};
  const rebuilt = fresh.composeAgent(catalog.createCatalogInput(counters));
  assert.ok(rebuilt.ok, JSON.stringify(rebuilt));
  assert.equal(JSON.stringify(rebuilt.definition), JSON.stringify(definition));
  const result = await rebuilt.bindings.invoke(
    'catalog_ping_v1',
    { key: 'a' },
    ctx(),
  );
  assert.deepEqual(result.outcome, {
    kind: 'ok',
    output: { tool: 'catalog_ping_v1', key: 'a' },
  });
  assert.equal(counters.catalog_ping_v1, 1);
});

test('a duplicate tool name refuses the whole composition', () => {
  const input = createCatalogInput();
  input.tools.push({
    binding: readTool(groupToolName(1, 1)),
    version: '1.0.0',
  });
  const result = composeAgent(input);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'tool-collision');
  assert.equal(result.detail, groupToolName(1, 1));
});

test('an allowlist narrows only: it keeps declared order, never adds or invents a tool', () => {
  const keep = [groupToolName(2, 2), 'catalog_ping_v1', groupToolName(2, 1)];
  const declared = ['catalog_ping_v1', groupToolName(2, 1), groupToolName(2, 2)];
  const narrowed = composed(
    createCatalogInput(undefined, { allowedTools: keep }),
  );
  assert.deepEqual(
    narrowed.definition.tools.map((t) => t.name),
    declared,
  );
  assert.deepEqual(narrowed.bindings.names, declared);

  const widened = composeAgent(
    createCatalogInput(undefined, {
      allowedTools: [...keep, ...unadmittedToolNames()],
    }),
  );
  assert.equal(widened.ok, false);
  assert.equal(widened.code, 'allowlist-unknown-tool');
  assert.equal(widened.detail, unadmittedToolNames()[0]);

  const empty = composed(createCatalogInput(undefined, { allowedTools: [] }));
  assert.deepEqual(empty.definition.tools, []);
});

test('a descriptor digest and bytes derive from the native schema, description, version and kind', () => {
  const binding = readTool('catalog_ping_v1', 'Synthetic base ping.');
  const descriptor = JSON.stringify({
    name: 'catalog_ping_v1',
    description: 'Synthetic base ping.',
    inputSchema: z.toJSONSchema(binding.definition.inputSchema),
  });
  const expected = {
    name: 'catalog_ping_v1',
    version: '1.0.0',
    kind: 'read',
    digest: createHash('sha256')
      .update(JSON.stringify({ version: '1.0.0', kind: 'read', descriptor }))
      .digest('hex'),
    bytes: Buffer.byteLength(descriptor),
  };
  const describe = (tool, version) =>
    composeAgent({
      tools: [{ binding: tool, version }],
      terminal: 'text',
      limits: { maxSteps: 1, maxToolCalls: 1 },
    }).definition.tools[0];
  assert.deepEqual(describe(binding, '1.0.0'), expected);
  assert.deepEqual(composed().definition.tools[0], expected);

  const differs = (other) => assert.notEqual(other.digest, expected.digest);
  differs(describe(binding, '1.0.1'));
  differs(
    describe(readTool('catalog_ping_v1', 'Different description.'), '1.0.0'),
  );
  differs(describe({ ...binding, kind: 'write' }, '1.0.0'));
});

test('the definition round-trips through JSON and validation is strict', () => {
  const { definition } = composed();
  const carried = () => JSON.parse(JSON.stringify(definition));
  const validated = validateExecutionDefinition(carried());
  assert.ok(validated.ok);
  assert.equal(
    JSON.stringify(validated.definition),
    JSON.stringify(definition),
  );

  const code = (value) => validateExecutionDefinition(value).code;
  const withTool = (patch) => {
    const value = carried();
    value.tools[0] = { ...value.tools[0], ...patch };
    return value;
  };
  const withoutDigest = carried();
  delete withoutDigest.tools[0].digest;
  assert.equal(code(null), 'malformed');
  assert.equal(code({ ...carried(), extra: 1 }), 'malformed');
  assert.equal(code({ tools: [], terminal: 'text' }), 'malformed');
  assert.equal(code({ ...carried(), tools: 'x' }), 'malformed');
  assert.equal(code(withTool({ attachment: 'base' })), 'malformed');
  assert.equal(code(withoutDigest), 'malformed');
  assert.equal(code(withTool({ name: 'Bad-Name' })), 'malformed');
  assert.equal(code(withTool({ name: 'a'.repeat(65) })), 'malformed');
  assert.equal(code(withTool({ name: 'constructor' })), 'malformed');
  assert.equal(code(withTool({ name: 'prototype' })), 'malformed');
  assert.equal(
    code({ ...carried(), terminal: { tool: 'constructor' } }),
    'malformed',
  );
  assert.equal(code(withTool({ version: ' 1' })), 'malformed');
  assert.equal(code(withTool({ digest: 'F'.repeat(64) })), 'malformed');
  assert.equal(code(withTool({ digest: 'f'.repeat(63) })), 'malformed');
  assert.equal(code(withTool({ kind: 'admin' })), 'malformed');
  assert.equal(
    code(withTool({ bytes: DEFINITION_CAPS.descriptorBytes + 1 })),
    'malformed',
  );
  assert.equal(code({ ...carried(), terminal: 'stream' }), 'malformed');

  const value = carried();
  assert.equal(
    code({ ...value, tools: [...value.tools, value.tools[0]] }),
    'duplicate',
  );
  const many = Array.from({ length: DEFINITION_CAPS.tools + 1 }, (_, i) => ({
    ...value.tools[0],
    name: `tool_${i}`,
  }));
  assert.equal(code({ ...value, tools: many }), 'oversized');
});

test('limits are exactly maxSteps and maxToolCalls: non-negative safe integers within the cap', () => {
  const { definition } = composed();
  const cap = DEFINITION_CAPS.limitValue;
  const check = (limits) =>
    validateExecutionDefinition({ ...definition, limits });
  assert.equal(check({ maxSteps: cap, maxToolCalls: 0 }).ok, true);
  for (const limits of [
    { maxSteps: cap + 1, maxToolCalls: 1 },
    { maxSteps: -1, maxToolCalls: 1 },
    { maxSteps: 1.5, maxToolCalls: 1 },
    { maxSteps: Number.NaN, maxToolCalls: 1 },
    { maxSteps: '4', maxToolCalls: 1 },
    { maxSteps: 4 },
    { maxSteps: 4, maxToolCalls: 4, extra: 1 },
    null,
  ]) {
    assert.equal(check(limits).code, 'malformed', JSON.stringify(limits));
  }
  assert.equal(
    composeAgent(
      createCatalogInput(undefined, {
        limits: { maxSteps: cap + 1, maxToolCalls: 1 },
      }),
    ).code,
    'malformed',
  );
});

test('bindings expose only the requested step tools and refuse uncomposed names', async () => {
  const { bindings } = composed();
  assert.deepEqual(Object.keys(bindings.toolsFor(['catalog_ping_v1'])), [
    'catalog_ping_v1',
  ]);
  assert.throws(
    () => bindings.toolsFor([unadmittedToolNames()[0]]),
    /not admitted/,
  );
  const refused = await bindings.invoke(
    unadmittedToolNames()[0],
    { key: 'k' },
    ctx(),
  );
  assert.deepEqual(refused.outcome, {
    kind: 'recoverable',
    code: 'unknown-tool',
  });
  // Inherited object properties are never tools.
  for (const name of ['constructor', 'toString', '__proto__']) {
    assert.throws(() => bindings.toolsFor([name]), /not admitted/);
    assert.equal(
      (await bindings.invoke(name, {}, ctx())).outcome.code,
      'unknown-tool',
    );
  }
});

test('a tool removed by the allowlist is refused by the invoker before dispatch', async () => {
  const counters = {};
  const { bindings } = composed(
    createCatalogInput(counters, { allowedTools: ['catalog_ping_v1'] }),
  );
  assert.throws(
    () => bindings.toolsFor([groupToolName(1, 1)]),
    /not admitted/,
  );
  const refused = await bindings.invoke(
    groupToolName(1, 1),
    { key: 'k' },
    ctx(),
  );
  assert.deepEqual(refused.outcome, {
    kind: 'recoverable',
    code: 'unknown-tool',
  });
  assert.equal(counters[groupToolName(1, 1)], undefined);
});

test("a tool terminal must name one of the definition's own write tools", () => {
  const editing = createEditingTools(
    { active: true, editableIds: new Set(['r1']) },
    'r1',
    { r1: { revision: 1, label: 'a' } },
  );
  const write = editing.bindings.find((b) => b.kind === 'write');
  const read = editing.bindings.find((b) => b.kind === 'read');
  const build = (terminal, allowedTools) => {
    const input = createCatalogInput(undefined, {
      terminal,
      ...(allowedTools ? { allowedTools } : {}),
    });
    input.tools.push(
      { binding: write, version: '1.0.0' },
      { binding: read, version: '1.0.0' },
    );
    return composeAgent(input);
  };
  const accepted = build({ tool: write.name });
  assert.ok(accepted.ok, JSON.stringify(accepted));
  assert.deepEqual(accepted.definition.terminal, { tool: write.name });
  assert.equal(build({ tool: read.name }).code, 'invalid-terminal');
  assert.equal(build({ tool: 'not_a_tool_v1' }).code, 'invalid-terminal');
  assert.equal(
    build({ tool: write.name }, ['catalog_ping_v1']).code,
    'invalid-terminal',
  );
  assert.equal(build({ tool: write.name, extra: 1 }).code, 'malformed');
  assert.equal(build('text').ok, true);
  assert.equal(build('object').ok, true);
  const carried = JSON.parse(JSON.stringify(accepted.definition));
  assert.ok(validateExecutionDefinition(carried).ok);
  assert.equal(
    validateExecutionDefinition({ ...carried, terminal: { tool: read.name } })
      .code,
    'invalid-terminal',
  );
});
