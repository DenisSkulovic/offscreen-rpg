// Specification of WorkspaceToolService: binding a workspace's file and skill tools (AGT-58 to
// AGT-60).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import {
  byName,
  harness,
  skillWorkspace,
} from '../../test/fixtures/file-tools.js';
import { ctx } from '../../test/fixtures/invocation.js';
import {
  createMemoryFilesystem,
  createReadTracker,
  createWorkspace,
} from '../../test/fixtures/memory-filesystem.js';
import { AgentBindingsService } from '../composition/agent-bindings.service.js';
import { InvocationSettlementService } from './invocation-settlement.service.js';
import { WORKSPACE_TOOLS_CONFIG } from './pinned-workspace.rules.js';
import { WorkspaceToolService } from './workspace-tool.service.js';

const service = new WorkspaceToolService(new InvocationSettlementService());

// ---- Binding -------------------------------------------------------------------------------------

const agent = (bindings: Awaited<ReturnType<typeof harness>>['bindings']) =>
  new AgentBindingsService(new Map(bindings.map((b) => [b.name, b])));

test('AGT-58 the seven file tools are bound under plain names as reads and writes, and no other Mastra workspace tool', async () => {
  const { bindings } = await harness();
  assert.deepEqual(
    bindings.map((b) => [b.name, b.kind]),
    [
      ['read_file', 'read'],
      ['write_file', 'write'],
      ['edit_file', 'write'],
      ['list_files', 'read'],
      ['delete', 'write'],
      ['grep', 'read'],
      ['move_file', 'write'],
    ],
  );
  const composed = agent(bindings);
  const definitions = composed.toolsFor(composed.names);
  for (const absent of [
    'apply_patch',
    'search',
    'mkdir',
    'file_stat',
    'ast_edit',
  ]) {
    assert.equal(absent in definitions, false);
    assert.deepEqual((await composed.invoke(absent, {}, ctx())).outcome, {
      kind: 'recoverable',
      code: 'unknown-tool',
    });
  }
  for (const definition of Object.values(definitions)) {
    assert.equal('execute' in definition, false);
  }
  for (const binding of bindings) {
    assert.doesNotThrow(() => z.toJSONSchema(binding.definition.inputSchema));
  }
});

test('AGT-59 skill and skill_read are reads serving the pinned skill; skill_search is not bound', async () => {
  const bindings = service.bindSkillTools(await skillWorkspace());
  assert.deepEqual(
    bindings.map((b) => [b.name, b.kind]),
    [
      ['skill', 'read'],
      ['skill_read', 'read'],
    ],
  );
  const composed = agent(bindings);
  assert.equal('skill_search' in composed.toolsFor(composed.names), false);
  const search = await composed.invoke('skill_search', { query: 'x' }, ctx());
  assert.deepEqual(search.outcome, {
    kind: 'recoverable',
    code: 'unknown-tool',
  });
  const activated = await composed.invoke(
    'skill',
    { name: 'evidence-review' },
    ctx(),
  );
  assert.ok(activated.outcome.kind === 'ok');
  assert.ok(typeof activated.outcome.output === 'string');
  assert.match(activated.outcome.output, /Pinned instruction body\./);
  const read = await composed.invoke(
    'skill_read',
    { skillName: 'evidence-review', path: 'references/checklist.md' },
    ctx(),
  );
  assert.ok(read.outcome.kind === 'ok');
  assert.equal(read.outcome.output, 'line one\nline two\n');
});

test('AGT-59 reading a skill script returns its text and runs nothing', async () => {
  const by = byName(service.bindSkillTools(await skillWorkspace()));
  const script = await by('skill_read').invoke(
    { skillName: 'evidence-review', path: 'scripts/run.sh' },
    ctx(),
  );
  assert.ok(script.outcome.kind === 'ok');
  assert.equal(script.outcome.output, '#!/bin/sh\necho ran\n');
});

test('AGT-143 binding the skills of a workspace without skills throws', () => {
  assert.throws(
    () => service.bindSkillTools(createWorkspace(createMemoryFilesystem().fs)),
    /no skills/,
  );
});

/** The key of the configuration under which write_file stands. */
const writeKey = Object.entries(WORKSPACE_TOOLS_CONFIG).find(
  ([, value]) =>
    typeof value === 'object' && Reflect.get(value, 'name') === 'write_file',
)?.[0];
assert.ok(writeKey !== undefined);
const withTools = (patch: object) =>
  createWorkspace(createMemoryFilesystem().fs, {
    tools: { ...WORKSPACE_TOOLS_CONFIG, ...patch },
  });
const bind = (workspace: ReturnType<typeof createWorkspace>) =>
  service.bindFileTools(workspace, {
    readTracker: createReadTracker(),
    resolveWorkspace: () => workspace,
  });

test('AGT-60 AGT-143 binding refuses a workspace whose tool configuration differs or that has no static filesystem', async () => {
  const differing = [
    createWorkspace(createMemoryFilesystem().fs, {
      tools: { enabled: true },
    }),
    withTools({ hooks: {} }),
    withTools({ background: {} }),
    withTools({ [writeKey]: { enabled: true, name: 'write_file' } }),
    withTools({ mastra_workspace_mkdir: { enabled: true, name: 'mkdir' } }),
  ];
  for (const bad of differing) {
    await assert.rejects(
      bind(bad),
      /WORKSPACE_TOOLS_CONFIG/,
      JSON.stringify(bad.getToolsConfig()),
    );
  }
  const dynamic = createWorkspace(() => createMemoryFilesystem().fs);
  assert.equal(dynamic.filesystem, undefined);
  await assert.rejects(bind(dynamic), /static filesystem/);
});

test('AGT-145 a call given a differing workspace or one without a static filesystem fails with workspace-config-mismatch and no effect', async () => {
  const noReadGuard = withTools({
    [writeKey]: { enabled: true, name: 'write_file' },
  });
  const dynamic = createWorkspace(() => createMemoryFilesystem().fs);
  for (const perCall of [noReadGuard, dynamic]) {
    const good = createWorkspace(createMemoryFilesystem().fs);
    const bindings = await service.bindFileTools(good, {
      readTracker: createReadTracker(),
      resolveWorkspace: () => perCall,
    });
    const result = await byName(bindings)('write_file').invoke(
      { path: 'n.txt', content: 'x' },
      ctx(),
    );
    assert.deepEqual(result.outcome, {
      kind: 'failed',
      code: 'workspace-config-mismatch',
      effect: 'none',
    });
    assert.deepEqual(result.disposition, { kind: 'known-no-effect' });
  }
});

/** A string input of exactly `bytes` bytes under `key`. */
const sized = (key: string, bytes: number) => ({
  [key]: 'a'.repeat(bytes - JSON.stringify({ [key]: '' }).length),
});
const refusedCode = async (
  by: ReturnType<typeof byName>,
  name: string,
  input: unknown,
) => {
  const { outcome } = await by(name).invoke(input, ctx());
  return 'code' in outcome ? outcome.code : outcome.kind;
};

test('AGT-58 AGT-158 a file tool takes 1024 input bytes unless its policy says otherwise', async () => {
  const { by } = await harness({ tools: { grep: { maxInputBytes: 40 } } });
  assert.notEqual(
    await refusedCode(by, 'read_file', sized('path', 1024)),
    'input-too-large',
  );
  for (const name of ['read_file', 'move_file']) {
    assert.equal(
      await refusedCode(by, name, sized('path', 1025)),
      'input-too-large',
      name,
    );
  }
  assert.notEqual(
    await refusedCode(by, 'grep', sized('pattern', 40)),
    'input-too-large',
  );
  assert.equal(
    await refusedCode(by, 'grep', sized('pattern', 41)),
    'input-too-large',
  );
});

/** The code of the note that stands in place of an output, if one does (AGT-186). */
const noteCode = (outcome: object): unknown =>
  Reflect.get(Object(Reflect.get(outcome, 'output')), 'code');

test('AGT-59 AGT-158 AGT-186 a skill tool takes 1024 input bytes unless the policy says otherwise', async () => {
  const workspace = await skillWorkspace();
  const usual = byName(service.bindSkillTools(workspace));
  const lowered = byName(
    service.bindSkillTools(workspace, {
      maxInputBytes: 30,
      maxOutputBytes: 10,
    }),
  );
  for (const [by, max] of [
    [usual, 1024],
    [lowered, 30],
  ] as const) {
    assert.notEqual(
      await refusedCode(by, 'skill', sized('name', max)),
      'input-too-large',
    );
    assert.equal(
      await refusedCode(by, 'skill', sized('name', max + 1)),
      'input-too-large',
    );
  }
  const shown = await lowered('skill').invoke(
    { name: 'evidence-review' },
    ctx(),
  );
  assert.equal(noteCode(shown.outcome), 'result-too-large');
});

test('AGT-158 AGT-186 a file tool returns at most 64 KiB unless its policy says otherwise', async () => {
  // move_file answers `Moved a.txt to <destination>`: 17 bytes of JSON around the destination.
  const moved = async (bytes: number, maxOutputBytes?: number) => {
    const { by } = await harness({
      files: { 'a.txt': 'x' },
      tools: {
        move_file: {
          maxInputBytes: 100_000,
          ...(maxOutputBytes === undefined ? {} : { maxOutputBytes }),
        },
      },
    });
    const result = await by('move_file').invoke(
      { source: 'a.txt', destination: 'b'.repeat(bytes - 17) },
      ctx(),
    );
    assert.equal(result.outcome.kind, 'ok');
    return noteCode(result.outcome);
  };
  assert.equal(await moved(65_536), undefined);
  assert.equal(await moved(65_537), 'result-too-large');
  assert.equal(await moved(40, 40), undefined);
  assert.equal(await moved(41, 40), 'result-too-large');
});
