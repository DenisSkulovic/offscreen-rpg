// Specification tests for the Mastra workspace and skill tools (AGT-58 to AGT-66).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { z } from 'zod';
import { InMemoryBlobStore } from '@mastra/core/storage';
import {
  CompositeVersionedSkillSource,
  DirectoryNotEmptyError,
  DirectoryNotFoundError,
  FileExistsError,
  FileNotFoundError,
  FileReadRequiredError,
  FilesystemError,
  IsDirectoryError,
  NotDirectoryError,
  PermissionError,
  StaleFileError,
  WorkspaceReadOnlyError,
} from '@mastra/core/workspace';
import {
  composeAgent,
  LocalToolRefusal,
  MASTRA_TOOL_VERSION,
  WORKSPACE_TOOLS_CONFIG,
  createToolServices,
} from '../../dist/composition/index.js';
import { invokerOf } from '../fixtures/invoker.mjs';
import {
  createMemoryFilesystem,
  createReadTracker,
  createWorkspace,
} from '../fixtures/mastra/memory-filesystem.mjs';

const { workspaceTools } = createToolServices();
const workspaceToolBindings = (workspace, options) =>
  workspaceTools.bindFileTools(workspace, options);
const skillToolBindings = (workspace, policy) =>
  workspaceTools.bindSkillTools(workspace, policy);
const sha = (text) => createHash('sha256').update(text).digest('hex');
const ctx = (
  signal = new AbortController().signal,
  effectKey = 'effect-1',
) => ({ effectKey, signal });

// Errors of a host's own provider, unknown to Agents; the host classifies them through its mapping.
class HostDenied extends Error {}
class HostBusy extends Error {}
class HostCorrupt extends Error {}
const hostRefusalOf = (error) => {
  if (error instanceof HostDenied) {
    return new LocalToolRefusal('denied', 'authority-denied');
  }
  if (error instanceof HostBusy) {
    return new LocalToolRefusal('recoverable', 'busy');
  }
  if (error instanceof HostCorrupt) {
    return new LocalToolRefusal('failed', 'corrupt');
  }
  return undefined;
};

/** One workspace over a memory filesystem that reports facts to the current call's observer from inside its write path. */
async function harness(options = {}) {
  const { files = {}, hooks = {}, tools } = options;
  // `refusalOf: undefined` binds without a host mapping.
  const refusalOf = 'refusalOf' in options ? options.refusalOf : hostRefusalOf;
  let current;
  const shared = createMemoryFilesystem({ files, hooks, sink: () => current });
  const calls = [];
  const workspace = createWorkspace(shared.fs);
  const bindings = await workspaceToolBindings(workspace, {
    readTracker: createReadTracker(),
    tools,
    refusalOf,
    resolveWorkspace: (call) => {
      calls.push(call);
      current = call.observe;
      return workspace;
    },
  });
  return {
    bindings,
    by: Object.fromEntries(bindings.map((b) => [b.name, b])),
    calls,
    store: shared.store,
    fs: shared.fs,
  };
}

/** A memory filesystem whose mutators throw without ever reporting a fact. */
async function silentMutatorHarness(files) {
  const shared = createMemoryFilesystem({ files });
  const died = async () => {
    throw new Error('mutator-died');
  };
  shared.fs.writeFile = died;
  shared.fs.deleteFile = died;
  shared.fs.rmdir = died;
  const workspace = createWorkspace(shared.fs);
  const bindings = await workspaceToolBindings(workspace, {
    readTracker: createReadTracker(),
    resolveWorkspace: () => workspace,
  });
  return Object.fromEntries(bindings.map((b) => [b.name, b]));
}

const write = (by, signal) =>
  by.write_file.invoke({ path: 'n.txt', content: 'x' }, ctx(signal));
const unknown = { kind: 'unknown', recoveryRef: 'effect-1' };
const writeKey = Object.keys(WORKSPACE_TOOLS_CONFIG).find(
  (key) => WORKSPACE_TOOLS_CONFIG[key]?.name === 'write_file',
);

async function skillWorkspace() {
  const blobs = new InMemoryBlobStore();
  await blobs.init();
  const put = async (path, content) => {
    const hash = sha(content);
    await blobs.put({
      hash,
      content,
      size: Buffer.byteLength(content),
      createdAt: new Date(0),
    });
    return [path, { blobHash: hash, size: Buffer.byteLength(content) }];
  };
  const skillMd =
    '---\nname: evidence-review\ndescription: Review evidence carefully.\n---\n# Evidence review\nPinned instruction body.\n';
  const entries = Object.fromEntries([
    await put('SKILL.md', skillMd),
    await put('references/checklist.md', 'line one\nline two\n'),
    await put('scripts/run.sh', '#!/bin/sh\necho ran\n'),
  ]);
  const source = new CompositeVersionedSkillSource(
    [
      {
        dirName: 'evidence-review',
        tree: { entries },
        versionCreatedAt: new Date(0),
      },
    ],
    blobs,
  );
  return createWorkspace(createMemoryFilesystem().fs, {
    skills: ['/'],
    skillSource: source,
  });
}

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
  const invoker = invokerOf(bindings);
  for (const absent of [
    'apply_patch',
    'search',
    'mkdir',
    'file_stat',
    'ast_edit',
  ]) {
    assert.equal(absent in invoker.definitions, false);
    assert.equal(
      (await invoker.invoke(absent, {}, ctx())).outcome.code,
      'unknown-tool',
    );
  }
  for (const definition of Object.values(invoker.definitions)) {
    assert.equal('execute' in definition, false);
    assert.doesNotThrow(() => z.toJSONSchema(definition.inputSchema));
  }
});

test('AGT-58 AGT-59 the file and skill tools compose into one definition with their real descriptors', async () => {
  const { bindings } = await harness();
  const skills = skillToolBindings(await skillWorkspace());
  const result = composeAgent({
    tools: [...bindings, ...skills].map((binding) => ({
      binding,
      version: '1.82.0',
    })),
    terminal: 'text',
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

test('AGT-58 move_file moves one file as one mutation under the call effect key and keeps the source out of the workspace', async () => {
  const { by, store, calls } = await harness({ files: { 'a.txt': 'old' } });
  assert.deepEqual(Object.keys(by.move_file.definition.inputSchema.shape), [
    'source',
    'destination',
  ]);
  const result = await by.move_file.invoke(
    { source: 'a.txt', destination: 'b/c.txt' },
    ctx(undefined, 'turn-1:e3'),
  );
  assert.equal(result.outcome.kind, 'ok');
  assert.match(result.disposition.receiptRef, /^receipt:move:/);
  assert.equal(store.has('/a.txt'), false);
  assert.equal(store.get('/b/c.txt').content, 'old');
  assert.deepEqual(
    calls.map((c) => [c.toolName, c.effectKey]),
    [['move_file', 'turn-1:e3']],
  );
});

test('AGT-58 move_file refuses an existing destination and a missing source as recoverable with no effect, and moves nothing', async () => {
  const { by, store } = await harness({
    files: { 'a.txt': 'one', 'b.txt': 'two' },
  });
  const exists = await by.move_file.invoke(
    { source: 'a.txt', destination: 'b.txt' },
    ctx(),
  );
  assert.deepEqual(exists.outcome, {
    kind: 'recoverable',
    code: 'file-exists',
  });
  assert.deepEqual(exists.disposition, { kind: 'known-no-effect' });
  assert.equal(store.get('/a.txt').content, 'one');
  assert.equal(store.get('/b.txt').content, 'two');
  const missing = await by.move_file.invoke(
    { source: 'zzz.txt', destination: 'c.txt' },
    ctx(),
  );
  assert.deepEqual(missing.outcome, {
    kind: 'recoverable',
    code: 'file-not-found',
  });
  assert.deepEqual(missing.disposition, { kind: 'known-no-effect' });
});

test('AGT-58 move_file refuses an input key it does not declare and a missing path before the provider', async () => {
  const { by, store } = await harness({ files: { 'a.txt': 'one' } });
  const extra = await by.move_file.invoke(
    { source: 'a.txt', destination: 'b.txt', overwrite: true },
    ctx(),
  );
  assert.equal(extra.outcome.code, 'invalid-input');
  const partial = await by.move_file.invoke({ source: 'a.txt' }, ctx());
  assert.equal(partial.outcome.code, 'invalid-input');
  assert.equal(store.get('/a.txt').content, 'one');
});

test('AGT-59 skill and skill_read are reads serving the pinned skill; skill_search is not bound', async () => {
  const bindings = skillToolBindings(await skillWorkspace());
  assert.deepEqual(
    bindings.map((b) => [b.name, b.kind]),
    [
      ['skill', 'read'],
      ['skill_read', 'read'],
    ],
  );
  const invoker = invokerOf(bindings);
  assert.equal('skill_search' in invoker.definitions, false);
  assert.equal(
    (await invoker.invoke('skill_search', { query: 'x' }, ctx())).outcome.code,
    'unknown-tool',
  );
  const activated = await invoker.invoke(
    'skill',
    { name: 'evidence-review' },
    ctx(),
  );
  assert.equal(activated.outcome.kind, 'ok');
  assert.match(activated.outcome.output, /Pinned instruction body\./);
  const read = await invoker.invoke(
    'skill_read',
    { skillName: 'evidence-review', path: 'references/checklist.md' },
    ctx(),
  );
  assert.equal(read.outcome.output, 'line one\nline two\n');
});

test('AGT-59 reading a skill script returns its text and runs nothing', async () => {
  const invoker = invokerOf(skillToolBindings(await skillWorkspace()));
  const script = await invoker.invoke(
    'skill_read',
    { skillName: 'evidence-review', path: 'scripts/run.sh' },
    ctx(),
  );
  assert.equal(script.outcome.kind, 'ok');
  assert.equal(script.outcome.output, '#!/bin/sh\necho ran\n');
});

test('AGT-60 binding refuses a workspace whose tool configuration differs or that has no static filesystem', async () => {
  const fs = createMemoryFilesystem().fs;
  const differing = [
    { enabled: true },
    { ...WORKSPACE_TOOLS_CONFIG, hooks: {} },
    { ...WORKSPACE_TOOLS_CONFIG, background: {} },
    {
      ...WORKSPACE_TOOLS_CONFIG,
      [writeKey]: { enabled: true, name: 'write_file' },
    },
    {
      ...WORKSPACE_TOOLS_CONFIG,
      mastra_workspace_mkdir: { enabled: true, name: 'mkdir' },
    },
  ];
  for (const tools of differing) {
    const bad = createWorkspace(fs, { tools });
    await assert.rejects(
      workspaceToolBindings(bad, {
        readTracker: createReadTracker(),
        resolveWorkspace: () => bad,
      }),
      /WORKSPACE_TOOLS_CONFIG/,
      JSON.stringify(tools),
    );
  }
  const dynamic = createWorkspace(() => createMemoryFilesystem().fs);
  assert.equal(dynamic.filesystem, undefined);
  await assert.rejects(
    workspaceToolBindings(dynamic, {
      readTracker: createReadTracker(),
      resolveWorkspace: () => dynamic,
    }),
    /static filesystem/,
  );
});

test('AGT-60 a call given a differing workspace or one without a static filesystem fails with workspace-config-mismatch and no effect', async () => {
  const noReadGuard = createWorkspace(createMemoryFilesystem().fs, {
    tools: {
      ...WORKSPACE_TOOLS_CONFIG,
      [writeKey]: { enabled: true, name: 'write_file' },
    },
  });
  const dynamic = createWorkspace(() => createMemoryFilesystem().fs);
  for (const perCall of [noReadGuard, dynamic]) {
    const good = createWorkspace(createMemoryFilesystem().fs);
    const bindings = await workspaceToolBindings(good, {
      readTracker: createReadTracker(),
      resolveWorkspace: () => perCall,
    });
    const result = await bindings
      .find((b) => b.name === 'write_file')
      .invoke({ path: 'n.txt', content: 'x' }, ctx());
    assert.deepEqual(result.outcome, {
      kind: 'failed',
      code: 'workspace-config-mismatch',
      effect: 'none',
    });
    assert.deepEqual(result.disposition, { kind: 'known-no-effect' });
  }
});

test('AGT-61 an undeclared input key, including a provider call id, is refused as invalid-input before the tool runs', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'x' } });
  for (const raw of [
    { path: 'a.txt', bogus: 1 },
    { path: 'a.txt', toolCallId: 'call-1' },
  ]) {
    assert.deepEqual((await by.read_file.invoke(raw, ctx())).outcome, {
      kind: 'recoverable',
      code: 'invalid-input',
      detail: 'unknown-key',
    });
  }
  const skill = invokerOf(skillToolBindings(await skillWorkspace()));
  assert.equal(
    (await skill.invoke('skill', { name: 'x', extra: 1 }, ctx())).outcome
      .detail,
    'unknown-key',
  );
  assert.equal(calls.length, 0);
});

test('AGT-61 a valid input runs with the Mastra schema defaults applied', async () => {
  const { by } = await harness({ files: { 'a.txt': 'hello\nworld' } });
  const result = await by.read_file.invoke({ path: 'a.txt' }, ctx());
  assert.equal(result.outcome.kind, 'ok');
  assert.match(result.outcome.output, /1→hello/); // showLineNumbers defaulted to true
  assert.deepEqual(result.custody.effectiveInput, {
    path: 'a.txt',
    showLineNumbers: true,
  });
});

test('AGT-62 custody holds the raw digest, effective input, pinned version and intent digest, independent of the call identity', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'x' } });
  const raw = { path: 'a.txt' };
  const a = await by.read_file.invoke(raw, ctx(undefined, 'effect-A'));
  const b = await by.read_file.invoke(raw, ctx(undefined, 'effect-B'));
  const intent = sha(
    JSON.stringify({
      raw,
      tool: 'read_file',
      toolVersion: MASTRA_TOOL_VERSION,
    }),
  );
  assert.deepEqual(a.custody, {
    rawInputSha256: sha(JSON.stringify(raw)),
    effectiveInput: { path: 'a.txt', showLineNumbers: true },
    toolVersion: MASTRA_TOOL_VERSION,
    intentSha256: intent,
  });
  assert.deepEqual(b.custody, a.custody);
  assert.equal(calls[0].intentSha256, intent);
});

test('AGT-62 a call that passes the input checks but fails the Mastra schema keeps custody with a null effective input', async () => {
  const { by } = await harness();
  for (const raw of [{ path: 5 }, { bogus: 1, path: 'a.txt' }]) {
    const result = await by.read_file.invoke(raw, ctx());
    assert.equal(result.outcome.code, 'invalid-input');
    assert.equal(result.custody.effectiveInput, null);
    assert.equal(result.custody.rawInputSha256, sha(JSON.stringify(raw)));
  }
});

test('AGT-63 the host resolves one workspace per call and receives its effect key, tool name, intent and observer', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'x' } });
  await by.read_file.invoke({ path: 'a.txt' }, ctx(undefined, 'e1'));
  await by.list_files.invoke({ path: '/' }, ctx(undefined, 'e2'));
  assert.deepEqual(
    calls.map((c) => [c.effectKey, c.toolName, typeof c.observe]),
    [
      ['e1', 'read_file', 'function'],
      ['e2', 'list_files', 'function'],
    ],
  );
});

test('AGT-63 a write the provider reports applied is ok with its receipt, after read-before-write', async () => {
  const { by, store } = await harness({ files: { 'a.txt': 'old' } });
  await by.read_file.invoke({ path: 'a.txt' }, ctx());
  const result = await by.write_file.invoke(
    { path: 'a.txt', content: 'new' },
    ctx(),
  );
  assert.equal(result.outcome.kind, 'ok');
  assert.match(result.disposition.receiptRef, /^receipt:/);
  assert.deepEqual(result.custody.effectiveInput, {
    path: 'a.txt',
    content: 'new',
    overwrite: true,
  });
  assert.equal(store.get('/a.txt').content, 'new');
});

test('AGT-63 a write refused before any mutating method is entered has effect none', async () => {
  const { by, store } = await harness({ files: { 'a.txt': 'old' } });
  const blocked = await by.write_file.invoke(
    { path: 'a.txt', content: 'new' },
    ctx(),
  );
  assert.deepEqual(blocked.outcome, {
    kind: 'recoverable',
    code: 'read-required',
  });
  assert.deepEqual(blocked.disposition, { kind: 'known-no-effect' });
  assert.equal(store.get('/a.txt').content, 'old');
});

test('AGT-63 a write that entered a mutating method without a reported fact has an unknown effect', async () => {
  const silent = await harness({ hooks: { silent: true } });
  assert.deepEqual((await write(silent.by)).outcome, unknown);
  const lost = await harness({ hooks: { throwBeforeObserve: true } });
  assert.deepEqual((await write(lost.by)).outcome, unknown);
  assert.equal(lost.store.get('/n.txt').content, 'x'); // it did commit
  const by = await silentMutatorHarness({ 'a.txt': 'old' });
  await by.read_file.invoke({ path: 'a.txt' }, ctx());
  assert.deepEqual((await write(by)).outcome, unknown);
  assert.deepEqual(
    (
      await by.edit_file.invoke(
        { path: 'a.txt', old_string: 'old', new_string: 'new' },
        ctx(),
      )
    ).outcome,
    unknown,
  );
  assert.deepEqual(
    (await by.delete.invoke({ path: 'a.txt', recursive: true }, ctx())).outcome,
    unknown,
  );
});

test('AGT-63 cancellation reports the effect the provider reported, and unknown when it reported none', async () => {
  const mid = new AbortController();
  const applied = await harness({ hooks: { afterWrite: () => mid.abort() } });
  const result = await write(applied.by, mid.signal);
  assert.deepEqual(result.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.match(result.disposition.receiptRef, /^receipt:/);
  const quiet = new AbortController();
  const silent = await harness({
    hooks: { silent: true, beforeWrite: () => quiet.abort() },
  });
  assert.deepEqual((await write(silent.by, quiet.signal)).outcome, unknown);
});

test('AGT-63 a write over its output limit after the commit fails with projection-failed and effect applied', async () => {
  const { by } = await harness({
    tools: { write_file: { maxOutputBytes: 4 } },
  });
  assert.deepEqual((await write(by)).outcome, {
    kind: 'failed',
    code: 'projection-failed',
    effect: 'applied',
  });
});

const MASTRA_REFUSALS = [
  [() => new FileNotFoundError('p'), 'file-not-found'],
  [() => new DirectoryNotFoundError('p'), 'directory-not-found'],
  [() => new FileExistsError('p'), 'file-exists'],
  [() => new IsDirectoryError('p'), 'is-directory'],
  [() => new NotDirectoryError('p'), 'not-directory'],
  [() => new DirectoryNotEmptyError('p'), 'directory-not-empty'],
  [() => new FileReadRequiredError('p', 'r'), 'read-required'],
  [() => new StaleFileError('p', new Date(1), new Date(2)), 'stale-file'],
  [() => new WorkspaceReadOnlyError('write_file'), 'read-only'],
];
const refusedAfterEffect = {
  kind: 'failed',
  code: 'operation-refused-after-effect',
  effect: 'applied',
};

/** The outcomes of a write whose provider throws `make()` with proof of no effect, without a fact, and after the commit. */
async function writeOutcomes(make, refusalOf) {
  const proven = await harness({ hooks: { refuseWith: make }, refusalOf });
  const unproven = await harness({
    hooks: {
      beforeWrite: () => {
        throw make();
      },
    },
    refusalOf,
  });
  const committed = await harness({
    hooks: {
      afterWrite: () => {
        throw make();
      },
    },
    refusalOf,
  });
  return {
    proven: (await write(proven.by)).outcome,
    unproven: (await write(unproven.by)).outcome,
    committed: (await write(committed.by)).outcome,
  };
}

for (const [make, code] of MASTRA_REFUSALS) {
  test(`AGT-64 Mastra's ${make().name} becomes recoverable ${code} only after known no effect`, async () => {
    assert.deepEqual(await writeOutcomes(make, undefined), {
      proven: { kind: 'recoverable', code },
      unproven: unknown,
      committed: refusedAfterEffect,
    });
  });
}

test('AGT-64 a host error classified by the host refusal mapping becomes that refusal only after known no effect', async () => {
  const cases = [
    [
      () => new HostDenied(),
      { kind: 'denied', code: 'authority-denied', effect: 'none' },
    ],
    [() => new HostBusy(), { kind: 'recoverable', code: 'busy' }],
    [
      () => new HostCorrupt(),
      { kind: 'failed', code: 'corrupt', effect: 'none' },
    ],
  ];
  for (const [make, refusal] of cases) {
    assert.deepEqual(await writeOutcomes(make, hostRefusalOf), {
      proven: refusal,
      unproven: unknown,
      committed: refusedAfterEffect,
    });
  }
});

test('AGT-64 an error neither Mastra nor the host mapping classifies is an operation error, not a refusal', async () => {
  const operationError = {
    proven: { kind: 'failed', code: 'operation-error', effect: 'none' },
    unproven: unknown,
    committed: { kind: 'failed', code: 'operation-error', effect: 'applied' },
  };
  assert.deepEqual(
    await writeOutcomes(() => new HostDenied(), undefined),
    operationError,
  );
  assert.deepEqual(
    await writeOutcomes(() => new Error('other'), hostRefusalOf),
    operationError,
  );
});

test('AGT-64 Mastra PermissionError is failed permission-error, never denied, even when the host mapping says denied', async () => {
  const deniesEverything = () =>
    new LocalToolRefusal('denied', 'authority-denied');
  const { proven, unproven } = await writeOutcomes(
    () => new PermissionError('n.txt', 'write'),
    deniesEverything,
  );
  assert.deepEqual(proven, {
    kind: 'failed',
    code: 'permission-error',
    effect: 'none',
  });
  assert.deepEqual(unproven, unknown);
});

/** Replaces readdir with a root of the given directories; each throws its error, or lists nothing. */
function failingTree(fs, dirs) {
  fs.readdir = async (path) => {
    if (path === '/' || path === '.' || path === '') {
      return Object.keys(dirs).map((name) => ({ name, type: 'directory' }));
    }
    const name = Object.keys(dirs).find((dir) => String(path).includes(dir));
    const make = dirs[name];
    if (make !== undefined) {
      throw make();
    }
    return [];
  };
}

test('AGT-65 a listing whose provider swallowed a host denial is denied, also beside a busy directory', async () => {
  for (const other of [undefined, () => new HostBusy()]) {
    const { by, fs } = await harness({ files: { 'a.txt': 'alpha' } });
    failingTree(fs, { busy: other, held: () => new HostDenied() });
    const result = await by.list_files.invoke({ path: '/' }, ctx());
    assert.deepEqual(result.outcome, {
      kind: 'denied',
      code: 'authority-denied',
      effect: 'none',
    });
    assert.deepEqual(result.disposition, { kind: 'known-no-effect' });
  }
});

test('AGT-65 a busy provider read is recoverable busy, also where Mastra swallows it, and succeeds on retry', async () => {
  const { by, fs } = await harness({
    files: { 'a.txt': 'alpha', 'dir/b.txt': 'alpha' },
  });
  const original = { readFile: fs.readFile, readdir: fs.readdir };
  fs.readFile = async () => {
    throw new HostBusy();
  };
  failingTree(fs, { dir: () => new HostBusy() });
  for (const [name, input] of [
    ['read_file', { path: 'a.txt' }],
    ['list_files', { path: '/' }],
    ['grep', { pattern: 'alpha' }],
  ]) {
    const result = await by[name].invoke(input, ctx());
    assert.deepEqual(
      result.outcome,
      { kind: 'recoverable', code: 'busy' },
      name,
    );
    assert.deepEqual(result.disposition, { kind: 'known-no-effect' }, name);
  }
  Object.assign(fs, original);
  assert.equal(
    (await by.read_file.invoke({ path: 'a.txt' }, ctx())).outcome.kind,
    'ok',
  );
});

test('AGT-65 a swallowed error the host mapping does not classify leaves the listing result', async () => {
  const { by, fs } = await harness({ files: { 'a.txt': 'alpha' } });
  failingTree(fs, { odd: () => new Error('unclassified') });
  assert.equal(
    (await by.list_files.invoke({ path: '/' }, ctx())).outcome.kind,
    'ok',
  );
});

test('AGT-65 a Mastra error that Mastra swallows leaves its listing standing, even when the host mapping classifies it', async () => {
  const mapsEverything = () =>
    new LocalToolRefusal('denied', 'authority-denied');
  const { by, fs } = await harness({
    files: { 'a.txt': 'alpha' },
    refusalOf: mapsEverything,
  });
  failingTree(fs, { vanished: () => new FileNotFoundError('/vanished') });
  assert.equal(
    (await by.list_files.invoke({ path: '/' }, ctx())).outcome.kind,
    'ok',
  );
});

test('AGT-65 a host error that extends Mastra FilesystemError is still the host refusal when swallowed', async () => {
  class HostHeld extends FilesystemError {
    constructor(path) {
      super('held', 'EHELD', path); // inherits the name 'FilesystemError'
    }
  }
  const { by, fs } = await harness({
    files: { 'a.txt': 'alpha' },
    refusalOf: (error) =>
      error instanceof HostHeld
        ? new LocalToolRefusal('recoverable', 'held')
        : undefined,
  });
  failingTree(fs, { held: () => new HostHeld('/held') });
  assert.deepEqual((await by.list_files.invoke({ path: '/' }, ctx())).outcome, {
    kind: 'recoverable',
    code: 'held',
  });
});

test('AGT-64 AGT-65 missing content and corruption on a read are reported as themselves, not as busy or denied', async () => {
  const cases = [
    [
      () => new FileNotFoundError('p'),
      { kind: 'recoverable', code: 'file-not-found' },
    ],
    [
      () => new HostCorrupt(),
      { kind: 'failed', code: 'corrupt', effect: 'none' },
    ],
    [
      () => new Error('unclassified'),
      { kind: 'failed', code: 'operation-error', effect: 'none' },
    ],
  ];
  for (const [make, expected] of cases) {
    const { by, fs } = await harness({ files: { 'a.txt': 'alpha' } });
    fs.readFile = async () => {
      throw make();
    };
    assert.deepEqual(
      (await by.read_file.invoke({ path: 'a.txt' }, ctx())).outcome,
      expected,
    );
  }
});

test('AGT-66 MASTRA_TOOL_VERSION equals the installed @mastra/core version', () => {
  let dir = createRequire(import.meta.url).resolve('@mastra/core/workspace');
  let manifest;
  while (manifest === undefined) {
    dir = dir.replace(/\/[^/]+$/, '');
    try {
      const parsed = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
      if (parsed.name === '@mastra/core') {
        manifest = parsed;
      }
    } catch {
      // keep climbing
    }
  }
  assert.equal(MASTRA_TOOL_VERSION, `@mastra/core@${manifest.version}`);
});

test('AGT-64 a failed edit or search that Mastra reports in text is a refusal holding its words', async () => {
  const { by } = await harness({ files: { 'a.txt': 'old' } });
  await by.read_file.invoke({ path: 'a.txt' }, ctx());
  const edit = await by.edit_file.invoke(
    { path: 'a.txt', old_string: 'absent', new_string: 'new' },
    ctx(),
  );
  assert.equal(edit.outcome.kind, 'recoverable');
  assert.equal(edit.outcome.code, 'not-applied');
  assert.match(edit.outcome.detail, /not found/);
  assert.deepEqual(edit.disposition, { kind: 'known-no-effect' });
  const search = await by.grep.invoke({ pattern: '(' }, ctx());
  assert.equal(search.outcome.code, 'invalid-pattern');
  assert.match(search.outcome.detail, /Invalid regex/);
});
