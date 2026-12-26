// Specification of execution definition validation (AGT-42, AGT-75).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  SUBMIT_TOOLS,
  createDefinition,
  descriptor,
} from '../../test/fixtures/turn.js';
import { validateExecutionDefinition } from './definition.rules.js';

const carried = () => {
  const { tools, terminal, limits } = createDefinition({ tools: SUBMIT_TOOLS });
  return { tools, terminal, limits };
};
const code = (value: unknown) => {
  const result = validateExecutionDefinition(value);
  return result.ok ? 'ok' : result.code;
};
const withTool = (patch: Readonly<Record<string, unknown>>) => ({
  ...carried(),
  tools: [{ ...descriptor('read_doc'), ...patch }],
});
const named = (count: number) =>
  Array.from({ length: count }, (_, i) => descriptor(`tool_${String(i)}`));

test('AGT-42 a definition of the documented shape is returned as a normalized copy', () => {
  const value = carried();
  const result = validateExecutionDefinition({
    limits: value.limits,
    terminal: value.terminal,
    tools: value.tools,
  });
  assert.deepEqual(result, { ok: true, definition: value });
  assert.ok(result.ok);
  assert.deepEqual(Object.keys(result.definition), [
    'tools',
    'terminal',
    'limits',
  ]);
  assert.notEqual(result.definition.tools[0], value.tools[0]);
});

test('AGT-42 AGT-122 anything outside the documented shape is refused', () => {
  const withoutDigest: Record<string, unknown> = { ...descriptor('read_doc') };
  delete withoutDigest.digest;
  const invalid: unknown[] = [
    null,
    [],
    { ...carried(), extra: 1 },
    { tools: [], terminal: 'text' },
    { ...carried(), tools: 'x' },
    { ...carried(), tools: [null] },
    withTool({ attachment: 'base' }),
    { ...carried(), tools: [withoutDigest] },
    withTool({ name: 'Bad-Name' }),
    withTool({ name: '9lives' }),
    withTool({ name: 'a'.repeat(65) }),
    withTool({ name: 'constructor' }),
    withTool({ name: 'prototype' }),
    withTool({ version: ' 1' }),
    withTool({ version: 'a'.repeat(33) }),
    withTool({ digest: 'F'.repeat(64) }),
    withTool({ digest: 'f'.repeat(63) }),
    withTool({ digest: 'f'.repeat(65) }),
    withTool({ kind: 'admin' }),
    withTool({ bytes: -1 }),
    withTool({ bytes: 1.5 }),
    withTool({ bytes: 64 * 1024 + 1 }), // over the descriptor-bytes cap (policy)
    { ...carried(), terminal: 'stream' },
    { ...carried(), terminal: { tool: 'constructor' } },
    { ...carried(), terminal: { tool: 'submit', extra: 1 } },
    { ...carried(), limits: { maxSteps: 4 } },
    { ...carried(), limits: { maxSteps: 4, maxToolCalls: 4, extra: 1 } },
    { ...carried(), limits: { maxSteps: -1, maxToolCalls: 1 } },
    { ...carried(), limits: { maxSteps: 1.5, maxToolCalls: 1 } },
    { ...carried(), limits: { maxSteps: 10_001, maxToolCalls: 1 } }, // over the ceiling cap (policy)
    { ...carried(), limits: { maxSteps: 1, maxToolCalls: 10_001 } },
  ];
  for (const value of invalid) {
    assert.equal(code(value), 'malformed', JSON.stringify(value).slice(0, 200));
  }
});

test('AGT-123 AGT-124 duplicate names and a terminal that is not an own write tool have their own codes', () => {
  assert.equal(
    code({
      ...carried(),
      tools: [...carried().tools, descriptor('read_doc')],
    }),
    'duplicate',
  );
  for (const tool of ['read_doc', 'missing_tool']) {
    assert.equal(
      code({ ...carried(), terminal: { tool } }),
      'invalid-terminal',
      tool,
    );
  }
  assert.deepEqual(
    validateExecutionDefinition({ ...carried(), terminal: { tool: 'submit' } }),
    { ok: true, definition: { ...carried(), terminal: { tool: 'submit' } } },
  );
  assert.equal(code({ ...carried(), terminal: 'object' }), 'ok');
});

test('AGT-75 each definition cap is accepted at its last value', () => {
  const accepted: unknown[] = [
    { ...carried(), tools: named(128) },
    withTool({ name: 'a'.repeat(64) }),
    withTool({ version: 'a'.repeat(32) }),
    withTool({ bytes: 64 * 1024 }),
    { ...carried(), limits: { maxSteps: 10_000, maxToolCalls: 10_000 } },
    { ...carried(), limits: { maxSteps: 0, maxToolCalls: 0 } },
  ];
  for (const value of accepted) {
    assert.equal(code(value), 'ok', JSON.stringify(value).slice(0, 200));
  }
  assert.equal(code({ ...carried(), tools: named(129) }), 'oversized');
});

test('AGT-42 a refusal names where the definition is wrong', () => {
  assert.deepEqual(validateExecutionDefinition(withTool({ kind: 'admin' })), {
    ok: false,
    code: 'malformed',
    detail: 'tools[0].kind',
  });
});

test('AGT-42 a fault that is not a refusal is thrown on', () => {
  const broken = new Error('broken');
  const value = Object.defineProperty({}, 'tools', {
    enumerable: true,
    get() {
      throw broken;
    },
  });
  Object.assign(value, { terminal: 'text', limits: {} });
  assert.throws(
    () => validateExecutionDefinition(value),
    (error) => error === broken,
  );
});
