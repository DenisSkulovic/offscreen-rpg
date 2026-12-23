// Specification of what a composed agent holds (AGT-39, AGT-41, AGT-42).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { harness, skillWorkspace } from '../../test/fixtures/file-tools.js';
import { LocalTool } from '../tools/local.tool.js';
import { WorkspaceToolService } from '../tools/workspace-tool.service.js';
import type { ComposeInput } from './composition.types.js';
import { composeDefinition } from './composition.rules.js';

const settlement = new WorkspaceToolService();
const tool = (name: string, kind: 'read' | 'write' = 'read') => ({
  version: '1.0.0',
  binding: new LocalTool(
    {
      name,
      description: `Tool ${name}.`,
      kind,
      inputSchema: z.strictObject({ text: z.string() }),
      outputSchema: z.strictObject({}),
    },
    () => Promise.resolve({}),
    settlement,
  ),
});
const compose = (over: Partial<ComposeInput> = {}) =>
  composeDefinition({
    tools: [tool('ping'), tool('read_doc'), tool('submit_text', 'write')],
    terminal: 'text',
    limits: { maxSteps: 4, maxToolCalls: 4 },
    ...over,
  });
function names(over: Partial<ComposeInput> = {}) {
  const result = compose(over);
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(
    [...result.bound.keys()],
    result.definition.tools.map((t) => t.name),
  );
  return result.definition.tools.map((t) => t.name);
}
const code = (over: Partial<ComposeInput>) => {
  const result = compose(over);
  return result.ok ? 'ok' : result.code;
};

test('AGT-39 the definition lists the tools in declared order with the terminal and ceilings', () => {
  const result = compose();
  assert.ok(result.ok);
  assert.deepEqual(Object.keys(result.definition), [
    'tools',
    'terminal',
    'limits',
  ]);
  assert.deepEqual(names(), ['ping', 'read_doc', 'submit_text']);
  assert.deepEqual(
    JSON.parse(JSON.stringify(result.definition)),
    result.definition,
  );
});

test('AGT-41 two bindings of one name fail composition', () => {
  assert.deepEqual(compose({ tools: [tool('ping'), tool('ping')] }), {
    ok: false,
    code: 'tool-collision',
    detail: 'ping',
  });
});

test('AGT-41 the allowlist only removes tools, keeps declared order and refuses an unbound name', () => {
  assert.deepEqual(names({ allowedTools: ['submit_text', 'ping'] }), [
    'ping',
    'submit_text',
  ]);
  assert.deepEqual(names({ allowedTools: [] }), []);
  assert.deepEqual(compose({ allowedTools: ['ping', 'other'] }), {
    ok: false,
    code: 'allowlist-unknown-tool',
    detail: 'other',
  });
});

test("AGT-41 an invalid definition fails composition with the validation's code", () => {
  assert.equal(
    code({ limits: { maxSteps: 10_001, maxToolCalls: 1 } }),
    'malformed',
  );
  assert.equal(
    code({ tools: [{ ...tool('ping'), version: ' 1' }] }),
    'malformed',
  );
});

test('AGT-42 a tool terminal must be one of the definition’s own write tools', () => {
  const result = compose({ terminal: { tool: 'submit_text' } });
  assert.ok(result.ok);
  assert.deepEqual(result.definition.terminal, { tool: 'submit_text' });
  assert.equal(code({ terminal: { tool: 'read_doc' } }), 'invalid-terminal');
  assert.equal(
    code({ terminal: { tool: 'missing_tool' } }),
    'invalid-terminal',
  );
  assert.equal(
    code({ terminal: { tool: 'submit_text' }, allowedTools: ['read_doc'] }),
    'invalid-terminal',
  );
  const extra = { tool: 'submit_text', extra: 1 };
  assert.equal(code({ terminal: extra }), 'malformed');
  assert.equal(code({ terminal: 'text' }), 'ok');
  assert.equal(code({ terminal: 'object' }), 'ok');
});

test('AGT-58 AGT-59 the file and skill tools compose into one definition with their real descriptors', async () => {
  const { bindings } = await harness();
  const skills = settlement.bindSkillTools(await skillWorkspace());
  const result = compose({
    tools: [...bindings, ...skills].map((binding) => ({
      binding,
      version: '1.82.0',
    })),
    limits: { maxSteps: 8, maxToolCalls: 16 },
  });
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(
    result.definition.tools.map((entry) => entry.name),
    [
      'read_file',
      'write_file',
      'edit_file',
      'list_files',
      'delete',
      'grep',
      'move_file',
      'skill',
      'skill_read',
    ],
  );
  assert.ok(result.definition.tools.every((entry) => entry.bytes > 0));
});
