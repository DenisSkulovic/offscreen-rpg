// Specification tests of composition and the execution definition: AGT-39 to AGT-43 and AGT-75
// of REQUIREMENTS.md, through the public entries only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { z } from 'zod';
import { bindLocalTool, composeAgent } from '../../dist/composition/index.js';
import { runTurn } from '../../dist/turn/index.js';
import {
  createCatalogInput,
  groupToolName,
  readTool,
  unadmittedToolNames,
} from '../fixtures/local-tools/catalog.mjs';
import {
  answer,
  createAdmitted,
  createScriptedPorts,
} from '../fixtures/scripted-ports.mjs';

const composed = (input = createCatalogInput()) => {
  const result = composeAgent(input);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
};
const ctx = () => ({ effectKey: 'e1', signal: new AbortController().signal });
const writeTool = (name) =>
  bindLocalTool(
    {
      name,
      description: `Write ${name}.`,
      kind: 'write',
      inputSchema: z.strictObject({ text: z.string() }),
      outputSchema: z.strictObject({ id: z.string() }),
    },
    async (_input, _signal, observe) => {
      observe({ kind: 'known-applied', receiptRef: 'r1' });
      return { id: 'x' };
    },
  );

/** Whether runTurn admits a carried definition (anything but invalid-admission). */
async function admits(definition) {
  const ports = createScriptedPorts({ generate: [answer('done')] });
  const outcome = await runTurn(
    { ...definition, instructions: 'Be brief.' },
    createAdmitted(),
    ports.ports,
  );
  return outcome.code !== 'invalid-admission';
}

test('AGT-39 the definition lists the tools in declared order as plain JSON, identically for the same input', async () => {
  const { definition, bindings } = composed();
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
  const fresh = await import(
    `../../dist/composition/index.js?fresh=${Date.now()}`
  );
  const catalog = await import(
    `../fixtures/local-tools/catalog.mjs?fresh=${Date.now()}`
  );
  const rebuilt = fresh.composeAgent(catalog.createCatalogInput());
  assert.equal(JSON.stringify(rebuilt.definition), JSON.stringify(definition));
});

test('AGT-40 a descriptor carries name, version, kind, model-visible bytes and the digest of version, kind and what the model sees', () => {
  const binding = readTool('catalog_ping_v1', 'Synthetic base ping.');
  const seen = JSON.stringify({
    name: 'catalog_ping_v1',
    description: 'Synthetic base ping.',
    inputSchema: z.toJSONSchema(binding.definition.inputSchema),
  });
  const expected = {
    name: 'catalog_ping_v1',
    version: '1.0.0',
    kind: 'read',
    digest: createHash('sha256')
      .update(
        JSON.stringify({ version: '1.0.0', kind: 'read', descriptor: seen }),
      )
      .digest('hex'),
    bytes: Buffer.byteLength(seen),
  };
  const describe = (tool, version) =>
    composed({
      tools: [{ binding: tool, version }],
      terminal: 'text',
      limits: { maxSteps: 1, maxToolCalls: 1 },
    }).definition.tools[0];
  assert.deepEqual(describe(binding, '1.0.0'), expected);
  const differs = (other) => assert.notEqual(other.digest, expected.digest);
  differs(describe(binding, '1.0.1'));
  differs(
    describe(readTool('catalog_ping_v1', 'Different description.'), '1.0.0'),
  );
  differs(describe({ ...binding, kind: 'write' }, '1.0.0'));
  const otherSchema = bindLocalTool(
    {
      name: 'catalog_ping_v1',
      description: 'Synthetic base ping.',
      kind: 'read',
      inputSchema: z.strictObject({ key: z.string().max(10) }),
      outputSchema: z.strictObject({}),
    },
    async () => ({}),
  );
  differs(describe(otherSchema, '1.0.0'));
});

test('AGT-41 a duplicate name, an unknown allowlist entry and an invalid definition fail composition; the allowlist only removes', () => {
  const duplicate = createCatalogInput();
  duplicate.tools.push({
    binding: readTool(groupToolName(1, 1)),
    version: '1.0.0',
  });
  assert.deepEqual(composeAgent(duplicate), {
    ok: false,
    code: 'tool-collision',
    detail: groupToolName(1, 1),
  });
  const keep = [groupToolName(2, 2), 'catalog_ping_v1', groupToolName(2, 1)];
  const narrowed = composed(
    createCatalogInput(undefined, { allowedTools: keep }),
  );
  assert.deepEqual(
    narrowed.definition.tools.map((t) => t.name),
    ['catalog_ping_v1', groupToolName(2, 1), groupToolName(2, 2)],
  );
  const widened = composeAgent(
    createCatalogInput(undefined, {
      allowedTools: [...keep, ...unadmittedToolNames()],
    }),
  );
  assert.equal(widened.code, 'allowlist-unknown-tool');
  assert.equal(widened.detail, unadmittedToolNames()[0]);
  assert.deepEqual(
    composed(createCatalogInput(undefined, { allowedTools: [] })).definition
      .tools,
    [],
  );
  assert.equal(
    composeAgent(
      createCatalogInput(undefined, {
        limits: { maxSteps: 10_001, maxToolCalls: 1 },
      }),
    ).code,
    'malformed',
  );
});

test('AGT-42 a tool terminal must be one of the definition’s own write tools', () => {
  const write = writeTool('submit_text');
  const build = (terminal, allowedTools) =>
    composeAgent({
      tools: [
        { binding: readTool('read_doc'), version: '1.0.0' },
        { binding: write, version: '1.0.0' },
      ],
      terminal,
      limits: { maxSteps: 4, maxToolCalls: 4 },
      ...(allowedTools ? { allowedTools } : {}),
    });
  assert.deepEqual(build({ tool: 'submit_text' }).definition.terminal, {
    tool: 'submit_text',
  });
  assert.equal(build({ tool: 'read_doc' }).code, 'invalid-terminal');
  assert.equal(build({ tool: 'missing_tool' }).code, 'invalid-terminal');
  assert.equal(
    build({ tool: 'submit_text' }, ['read_doc']).code,
    'invalid-terminal',
  );
  assert.equal(build({ tool: 'submit_text', extra: 1 }).code, 'malformed');
  assert.equal(build('text').ok, true);
  assert.equal(build('object').ok, true);
});

test('AGT-42 AGT-75 runTurn admits only a carried definition of the documented shape within the definition caps', async () => {
  const { definition } = composed();
  const carried = () => JSON.parse(JSON.stringify(definition));
  assert.equal(await admits(carried()), true);
  const withTool = (patch) => {
    const value = carried();
    value.tools[0] = { ...value.tools[0], ...patch };
    return value;
  };
  const withoutDigest = carried();
  delete withoutDigest.tools[0].digest;
  const many = Array.from({ length: 129 }, (_, i) => ({
    ...definition.tools[0],
    name: `tool_${i}`,
  }));
  const invalid = [
    { ...carried(), extra: 1 },
    { tools: [], terminal: 'text' },
    { ...carried(), tools: 'x' },
    withTool({ attachment: 'base' }),
    withoutDigest,
    withTool({ name: 'Bad-Name' }),
    withTool({ name: 'a'.repeat(65) }),
    withTool({ name: 'constructor' }),
    withTool({ name: 'prototype' }),
    withTool({ version: ' 1' }),
    withTool({ digest: 'F'.repeat(64) }),
    withTool({ digest: 'f'.repeat(63) }),
    withTool({ kind: 'admin' }),
    withTool({ bytes: 64 * 1024 + 1 }), // over the descriptor-bytes cap (policy)
    { ...carried(), terminal: 'stream' },
    { ...carried(), terminal: { tool: 'constructor' } },
    { ...carried(), terminal: { tool: 'catalog_ping_v1' } }, // a read tool
    { ...carried(), tools: [...definition.tools, definition.tools[0]] },
    { ...carried(), tools: many }, // over the tool-count cap (policy)
    { ...carried(), limits: { maxSteps: 4 } },
    { ...carried(), limits: { maxSteps: 4, maxToolCalls: 4, extra: 1 } },
    { ...carried(), limits: { maxSteps: -1, maxToolCalls: 1 } },
    { ...carried(), limits: { maxSteps: 1.5, maxToolCalls: 1 } },
    { ...carried(), limits: { maxSteps: 10_001, maxToolCalls: 1 } }, // over the ceiling cap (policy)
  ];
  for (const value of invalid) {
    assert.equal(
      await admits(value),
      false,
      JSON.stringify(value).slice(0, 200),
    );
  }
});

test('AGT-43 bindings give schema-only definitions for exactly the requested names and refuse anything else', async () => {
  const counters = {};
  const { bindings } = composed(
    createCatalogInput(counters, {
      allowedTools: ['catalog_ping_v1', groupToolName(1, 2)],
    }),
  );
  const tools = bindings.toolsFor(['catalog_ping_v1']);
  assert.deepEqual(Object.keys(tools), ['catalog_ping_v1']);
  assert.equal(tools.catalog_ping_v1.execute, undefined);
  assert.ok(Object.isFrozen(tools.catalog_ping_v1));
  for (const name of [
    groupToolName(1, 1),
    unadmittedToolNames()[0],
    'constructor',
    'toString',
    '__proto__',
  ]) {
    assert.throws(() => bindings.toolsFor([name]), /not admitted/);
    const refused = await bindings.invoke(name, { key: 'k' }, ctx());
    assert.deepEqual(refused.outcome, {
      kind: 'recoverable',
      code: 'unknown-tool',
    });
  }
  assert.equal(counters[groupToolName(1, 1)], undefined);
  const result = await bindings.invoke('catalog_ping_v1', { key: 'a' }, ctx());
  assert.deepEqual(result.outcome, {
    kind: 'ok',
    output: { tool: 'catalog_ping_v1', key: 'a' },
  });
  assert.equal(counters.catalog_ping_v1, 1);
});
