// Specification of WorkspaceToolService: settling an invocation into one outcome (AGT-49 to AGT-57,
// AGT-76) and binding a workspace's file and skill tools (AGT-58 to AGT-60).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import {
  byName,
  harness,
  skillWorkspace,
} from '../../test/fixtures/file-tools.js';
import { applied, ctx, none } from '../../test/fixtures/invocation.js';
import {
  createMemoryFilesystem,
  createReadTracker,
  createWorkspace,
} from '../../test/fixtures/memory-filesystem.js';
import { AgentBindingsService } from '../composition/agent-bindings.service.js';
import { LocalToolRefusal } from './invocation.errors.js';
import type { ObserveEffect, SettleInput } from './invocation.types.js';
import { WORKSPACE_TOOLS_CONFIG } from './pinned-workspace.rules.js';
import { WorkspaceToolService } from './workspace-tool.service.js';

const service = new WorkspaceToolService();

type Body = (observe: ObserveEffect) => unknown;
/** Settles `body` as one operation whose output passes. */
function operate(
  body: Body,
  {
    kind = 'write',
    signal = new AbortController().signal,
    effectKey = 'turn-1:e0',
    project = (value) => ({ ok: true, output: String(value) }),
  }: Readonly<{
    kind?: 'read' | 'write';
    signal?: AbortSignal;
    effectKey?: string;
    project?: SettleInput['project'];
  }> = {},
) {
  return service.settle({
    isWrite: kind === 'write',
    signal,
    effectKey,
    run: (observe) =>
      new Promise((resolve) => {
        resolve(body(observe));
      }),
    project,
  });
}
const refusesAs = (
  refusal: 'recoverable' | 'denied' | 'failed',
  code: string,
  fact?: (observe: ObserveEffect) => void,
  kind: 'read' | 'write' = 'write',
) =>
  operate(
    (observe) => {
      fact?.(observe);
      throw new LocalToolRefusal(refusal, code);
    },
    { kind },
  );

// ---- Settlement ----------------------------------------------------------------------------------

test('AGT-50 an applied report is never replaced, and an unresolved one never becomes no effect', async () => {
  const kept = await operate((observe) => {
    applied(observe);
    none(observe);
    observe({ kind: 'unresolved' });
    return 'x';
  });
  assert.deepEqual(kept.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt-1',
  });
  assert.equal(kept.outcome.kind, 'ok');
  const unresolved = await operate((observe) => {
    observe({ kind: 'unresolved', recoveryRef: 'held-1' });
    none(observe);
    return 'x';
  });
  assert.deepEqual(unresolved.outcome, {
    kind: 'unknown',
    recoveryRef: 'held-1',
  });
});

test('AGT-51 a read has no effect unless reported; a write without a report is unknown', async () => {
  const read = await operate(() => 'x', { kind: 'read' });
  assert.deepEqual(read.outcome, { kind: 'ok', output: 'x' });
  const unknown = { kind: 'unknown', recoveryRef: 'turn-1:e0' };
  assert.deepEqual((await operate(() => 'x')).outcome, unknown);
  assert.deepEqual((await refusesAs('recoverable', 'stale')).outcome, unknown);
});

test('AGT-52 the effect is fixed before the output is checked', async () => {
  const project = (): { ok: false } => ({ ok: false });
  assert.deepEqual(
    (await operate(() => 'x', { kind: 'read', project })).outcome,
    { kind: 'failed', code: 'projection-failed', effect: 'none' },
  );
  assert.deepEqual(
    (await operate((observe) => (applied(observe), 'x'), { project })).outcome,
    { kind: 'failed', code: 'projection-failed', effect: 'applied' },
  );
  assert.equal((await operate(() => 'x', { project })).outcome.kind, 'unknown');
});

test('AGT-53 a refusal counts only with a known no effect; other errors fail with the known effect', async () => {
  assert.deepEqual((await refusesAs('recoverable', 'stale', none)).outcome, {
    kind: 'recoverable',
    code: 'stale',
  });
  assert.deepEqual((await refusesAs('denied', 'not-yours', none)).outcome, {
    kind: 'denied',
    code: 'not-yours',
    effect: 'none',
  });
  assert.deepEqual((await refusesAs('failed', 'corrupt', none)).outcome, {
    kind: 'failed',
    code: 'corrupt',
    effect: 'none',
  });
  assert.deepEqual((await refusesAs('recoverable', 'stale', applied)).outcome, {
    kind: 'failed',
    code: 'operation-refused-after-effect',
    effect: 'applied',
  });
  const boom = (fact?: (observe: ObserveEffect) => void) =>
    operate((observe) => {
      fact?.(observe);
      throw new Error('boom');
    });
  for (const [fact, effect] of [
    [none, 'none'],
    [applied, 'applied'],
  ] as const) {
    assert.deepEqual((await boom(fact)).outcome, {
      kind: 'failed',
      code: 'operation-error',
      effect,
    });
  }
  assert.equal((await boom()).outcome.kind, 'unknown');
});

test('AGT-54 only a denied LocalToolRefusal is an authority refusal', async () => {
  for (const name of [
    'PermissionError',
    'AuthorityDenied',
    'LocalToolRefusal',
  ]) {
    const error = Object.assign(new Error('nope'), {
      name,
      refusal: 'denied',
      code: 'authority-denied',
    });
    const result = await operate((observe) => {
      none(observe);
      throw error;
    });
    assert.deepEqual(
      result.outcome,
      { kind: 'failed', code: 'operation-error', effect: 'none' },
      name,
    );
  }
});

test('AGT-55 an abort during the operation is cancelled with the known effect, or unknown, and drops the output', async () => {
  const abortingWith = async (
    kind: 'read' | 'write',
    fact?: (observe: ObserveEffect) => void,
  ) => {
    const controller = new AbortController();
    const result = await operate(
      (observe) => {
        fact?.(observe);
        controller.abort();
        return 'late';
      },
      { kind, signal: controller.signal },
    );
    return result.outcome;
  };
  assert.deepEqual(await abortingWith('write', applied), {
    kind: 'cancelled',
    effect: 'applied',
  });
  assert.deepEqual(await abortingWith('write', none), {
    kind: 'cancelled',
    effect: 'none',
  });
  assert.deepEqual(await abortingWith('read'), {
    kind: 'cancelled',
    effect: 'none',
  });
  assert.deepEqual(await abortingWith('write'), {
    kind: 'unknown',
    recoveryRef: 'turn-1:e0',
  });
});

test('AGT-56 an unknown outcome carries the operation’s recovery reference, else the effect key', async () => {
  const lost = async (recoveryRef: string | undefined, effectKey: string) => {
    const result = await operate(
      (observe) => {
        observe(
          recoveryRef === undefined
            ? { kind: 'unresolved' }
            : { kind: 'unresolved', recoveryRef },
        );
        throw new Error('lost ack');
      },
      { effectKey },
    );
    return result.outcome;
  };
  assert.deepEqual(await lost('held-1', 'turn-1:e0'), {
    kind: 'unknown',
    recoveryRef: 'held-1',
  });
  assert.deepEqual(await lost(undefined, 'turn-2:e3'), {
    kind: 'unknown',
    recoveryRef: 'turn-2:e3',
  });
});

test('AGT-57 the reported effect is kept apart from the model-visible outcome', async () => {
  const result = await operate((observe) => {
    applied(observe);
    return 'n1';
  });
  assert.deepEqual(result.outcome, { kind: 'ok', output: 'n1' });
  assert.deepEqual(result.disposition, {
    kind: 'known-applied',
    receiptRef: 'receipt-1',
  });
  assert.ok(!JSON.stringify(result.outcome).includes('receipt-1'));
  const silent = await operate(() => 'x', { kind: 'read' });
  assert.deepEqual(silent.disposition, { kind: 'none-observed' });
});

test('AGT-76 settle classifies an operation and output check the caller supplies', async () => {
  const settle = (over: Partial<SettleInput>) =>
    service.settle({
      isWrite: true,
      signal: new AbortController().signal,
      effectKey: 'turn-1:e5',
      run: () => Promise.resolve({ id: 'x' }),
      project: () => ({ ok: true, output: { id: 'x' } }),
      ...over,
    });
  assert.deepEqual(
    (
      await settle({
        run: (observe) => {
          applied(observe);
          return Promise.resolve({ id: 'x' });
        },
      })
    ).outcome,
    { kind: 'ok', output: { id: 'x' } },
  );
  assert.deepEqual((await settle({})).outcome, {
    kind: 'unknown',
    recoveryRef: 'turn-1:e5',
  });
  assert.deepEqual(
    (await settle({ isWrite: false, project: () => ({ ok: false }) })).outcome,
    { kind: 'failed', code: 'projection-failed', effect: 'none' },
  );
  assert.deepEqual(
    (
      await settle({
        run: (observe) => {
          none(observe);
          return Promise.reject(new LocalToolRefusal('recoverable', 'busy'));
        },
      })
    ).outcome,
    { kind: 'recoverable', code: 'busy' },
  );
});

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

test('AGT-59 binding the skills of a workspace without skills throws', () => {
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

test('AGT-60 binding refuses a workspace whose tool configuration differs or that has no static filesystem', async () => {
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

test('AGT-60 a call given a differing workspace or one without a static filesystem fails with workspace-config-mismatch and no effect', async () => {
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

test('AGT-58 AGT-73 a file tool takes 1024 input bytes unless its policy says otherwise', async () => {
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

test('AGT-59 AGT-73 a skill tool takes 1024 input bytes unless the policy says otherwise', async () => {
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
  assert.equal(
    await refusedCode(lowered, 'skill', { name: 'evidence-review' }),
    'projection-failed',
  );
});

test('AGT-52 AGT-73 a file tool returns at most 64 KiB unless its policy says otherwise', async () => {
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
    return result.outcome.kind;
  };
  assert.equal(await moved(65_536), 'ok');
  assert.equal(await moved(65_537), 'failed');
  assert.equal(await moved(40, 40), 'ok');
  assert.equal(await moved(41, 40), 'failed');
});
