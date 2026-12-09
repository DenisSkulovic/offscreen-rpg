import assert from 'node:assert/strict';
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
  IsDirectoryError,
  NotDirectoryError,
  PermissionError,
  StaleFileError,
  WorkspaceReadOnlyError,
} from '@mastra/core/workspace';
import { createHash } from 'node:crypto';
import { assembleAgent } from '../../dist/composition/assemble.js';
import {
  createLocalToolInvoker,
  bindLocalTool,
} from '../../dist/tools/local-tool.js';
import {
  AUTHORITY_DENIED_MARKER,
  MASTRA_TOOL_VERSION,
  WORKSPACE_TOOLS_CONFIG,
  skillToolBindings,
  workspaceToolBindings,
} from '../../dist/tools/workspace-tools.js';
import {
  createMemoryFilesystem,
  createReadTracker,
  createWorkspace,
} from '../fixtures/mastra/memory-filesystem.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const ctx = (
  signal = new AbortController().signal,
  effectKey = 'effect-1',
) => ({ effectKey, signal });

/** Observing stub provider: one workspace; the filesystem reports facts to the current call's sink from inside its write path. */
async function harness({
  files = {},
  hooks = {},
  tools,
  tracker = createReadTracker(),
} = {}) {
  let current;
  const shared = createMemoryFilesystem({ files, hooks, sink: () => current });
  const calls = [];
  const workspace = createWorkspace(shared.fs);
  const bindings = await workspaceToolBindings(workspace, {
    readTracker: tracker,
    tools,
    resolveWorkspace: (call) => {
      calls.push(call);
      current = call.observe;
      return workspace;
    },
  });
  const invoker = createLocalToolInvoker(bindings);
  const by = Object.fromEntries(bindings.map((b) => [b.name, b]));
  return {
    bindings,
    by,
    invoker,
    calls,
    store: shared.store,
    tracker,
    fs: shared.fs,
  };
}

test('six file tools under plain names; apply_patch, search, mkdir, file_stat and ast_edit are absent', async () => {
  const { bindings, invoker } = await harness();
  assert.deepEqual(
    bindings.map((b) => b.name),
    ['read_file', 'write_file', 'edit_file', 'list_files', 'delete', 'grep'],
  );
  assert.deepEqual(
    bindings.map((b) => b.kind),
    ['read', 'write', 'write', 'read', 'write', 'read'],
  );
  for (const absent of [
    'apply_patch',
    'search',
    'mkdir',
    'file_stat',
    'ast_edit',
  ])
    assert.equal(absent in invoker.definitions, false);
  for (const definition of Object.values(invoker.definitions)) {
    assert.equal('execute' in definition, false);
    assert.ok(Object.isFrozen(definition));
    assert.doesNotThrow(() => z.toJSONSchema(definition.inputSchema)); // Zod 4 schema accepted by assembly
  }
});

test('read through the invoker: defaulted field recorded as effective input, intent from raw and the pinned version', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'hello\nworld' } });
  const raw = { path: 'a.txt' };
  const result = await by.read_file.invoke(raw, ctx());
  assert.equal(result.outcome.kind, 'ok');
  assert.match(result.outcome.output, /1→hello/);
  assert.deepEqual(result.custody.effectiveInput, {
    path: 'a.txt',
    showLineNumbers: true,
  });
  assert.notDeepEqual(result.custody.effectiveInput, raw);
  const intent = sha(
    JSON.stringify({
      raw: { path: 'a.txt' },
      tool: 'read_file',
      toolVersion: MASTRA_TOOL_VERSION,
    }),
  );
  assert.equal(result.custody.intentSha256, intent);
  assert.equal(result.custody.rawInputSha256, sha(JSON.stringify(raw)));
  assert.equal(result.custody.toolVersion, '@mastra/core@1.82.0');
  assert.equal(calls[0].intentSha256, intent);
  assert.equal(calls[0].effectKey, 'effect-1');
  assert.equal(calls[0].toolName, 'read_file');
});

test('per-invocation workspace (context.workspace) is honoured; each call gets its own', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'x' } });
  await by.read_file.invoke({ path: 'a.txt' }, ctx(undefined, 'e1'));
  await by.read_file.invoke({ path: 'a.txt' }, ctx(undefined, 'e2'));
  assert.deepEqual(
    calls.map((c) => c.effectKey),
    ['e1', 'e2'],
  );
});

test('provider toolCallId is ignored; identity is the code-owned effect key and raw digest', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'x' } });
  const a = await by.read_file.invoke(
    { path: 'a.txt', toolCallId: 'call-1' },
    ctx(),
  );
  assert.deepEqual(a.outcome, {
    kind: 'recoverable',
    code: 'invalid-input',
    detail: 'unknown-key',
  });
  const b = await by.read_file.invoke(
    { path: 'a.txt' },
    ctx(undefined, 'effect-A'),
  );
  const c = await by.read_file.invoke(
    { path: 'a.txt' },
    ctx(undefined, 'effect-B'),
  );
  assert.equal(b.custody.intentSha256, c.custody.intentSha256); // same call content, same digest
  assert.deepEqual(
    calls.map((x) => x.effectKey),
    ['effect-A', 'effect-B'],
  );
});

test('unknown, unsafe, duplicate-key, not-object and over-size inputs are refused before the provider', async () => {
  const { by, calls } = await harness({
    tools: { read_file: { maxInputBytes: 64 } },
  });
  const kinds = async (promise) => (await promise).outcome;
  assert.deepEqual(
    await kinds(by.read_file.invoke({ path: 'a', bogus: 1 }, ctx())),
    { kind: 'recoverable', code: 'invalid-input', detail: 'unknown-key' },
  );
  assert.deepEqual(
    await kinds(
      by.read_file.invoke(
        JSON.parse('{"path":"a","__proto__":{"x":1}}'),
        ctx(),
      ),
    ),
    { kind: 'recoverable', code: 'invalid-input', detail: 'unsafe-key' },
  );
  assert.deepEqual(
    await kinds(by.read_file.invokeText('{"path":"a","path":"b"}', ctx())),
    { kind: 'recoverable', code: 'invalid-input', detail: 'duplicate-key' },
  );
  assert.deepEqual(await kinds(by.read_file.invokeText('not json', ctx())), {
    kind: 'recoverable',
    code: 'invalid-input',
    detail: 'not-json',
  });
  assert.deepEqual(
    await kinds(by.read_file.invoke({ path: 'a'.repeat(200) }, ctx())),
    { kind: 'recoverable', code: 'input-too-large' },
  );
  assert.deepEqual(
    await kinds(
      by.read_file.invokeText(`{"path":"${'a'.repeat(200)}"}`, ctx()),
    ),
    { kind: 'recoverable', code: 'input-too-large' },
  );
  assert.equal(
    (await by.read_file.invoke([1], ctx())).outcome.code,
    'invalid-input',
  );
  assert.equal(
    (await by.read_file.invoke({ path: 5 }, ctx())).outcome.code,
    'invalid-input',
  );
  assert.equal(calls.length, 0);
});

const codecBusy = () =>
  Object.assign(new Error('codec admission queue is full'), {
    name: 'CodecBusyError',
  });
const contentBusy = () =>
  Object.assign(new Error('busy'), { name: 'Error', code: 'ECONTENT_BUSY' });
const denial = () =>
  Object.assign(new Error('x'), {
    name: 'AuthorityDenied',
    [AUTHORITY_DENIED_MARKER]: true,
  });

const errors = [
  ['CodecBusyError', codecBusy, { kind: 'recoverable', code: 'busy' }],
  [
    'ContentBusyRefusal (ECONTENT_BUSY)',
    contentBusy,
    { kind: 'recoverable', code: 'busy' },
  ],
  [
    'ContentErasedRefusal (ECONTENT_ERASED)',
    () =>
      Object.assign(new Error('x'), { name: 'Error', code: 'ECONTENT_ERASED' }),
    { kind: 'recoverable', code: 'content-erased' },
  ],
  [
    'FileNotFoundError',
    () => new FileNotFoundError('p'),
    { kind: 'recoverable', code: 'file-not-found' },
  ],
  [
    'DirectoryNotFoundError',
    () => new DirectoryNotFoundError('p'),
    { kind: 'recoverable', code: 'directory-not-found' },
  ],
  [
    'FileExistsError',
    () => new FileExistsError('p'),
    { kind: 'recoverable', code: 'file-exists' },
  ],
  [
    'IsDirectoryError',
    () => new IsDirectoryError('p'),
    { kind: 'recoverable', code: 'is-directory' },
  ],
  [
    'NotDirectoryError',
    () => new NotDirectoryError('p'),
    { kind: 'recoverable', code: 'not-directory' },
  ],
  [
    'DirectoryNotEmptyError',
    () => new DirectoryNotEmptyError('p'),
    { kind: 'recoverable', code: 'directory-not-empty' },
  ],
  [
    'FileReadRequiredError',
    () => new FileReadRequiredError('p', 'r'),
    { kind: 'recoverable', code: 'read-required' },
  ],
  [
    'StaleFileError',
    () => new StaleFileError('p', new Date(1), new Date(2)),
    { kind: 'recoverable', code: 'stale-file' },
  ],
  [
    'WorkspaceReadOnlyError',
    () => new WorkspaceReadOnlyError('write_file'),
    { kind: 'recoverable', code: 'read-only' },
  ],
  [
    'PermissionError (never denied)',
    () => new PermissionError('p', 'write'),
    { kind: 'failed', code: 'permission-error', effect: 'none' },
  ],
  [
    'MoveRefusal cross-area-move',
    () =>
      Object.assign(new Error('cross-area-move'), {
        name: 'MoveRefusal',
        code: 'cross-area-move',
      }),
    { kind: 'recoverable', code: 'cross-area-move' },
  ],
  [
    'MoveRefusal unknown-mount',
    () =>
      Object.assign(new Error('unknown-mount'), {
        name: 'MoveRefusal',
        code: 'unknown-mount',
      }),
    { kind: 'recoverable', code: 'unknown-mount' },
  ],
  [
    'MoveRefusal published-passage',
    () =>
      Object.assign(new Error('published-passage'), {
        name: 'MoveRefusal',
        code: 'published-passage',
      }),
    { kind: 'recoverable', code: 'published-passage' },
  ],
  [
    'MoveRefusal unknown code',
    () =>
      Object.assign(new Error('x'), {
        name: 'MoveRefusal',
        code: 'not-a-refusal',
      }),
    { kind: 'failed', code: 'operation-error', effect: 'none' },
    'operation-error',
  ],
  [
    'MoveRefusal without a code',
    () => Object.assign(new Error('x'), { name: 'MoveRefusal' }),
    { kind: 'failed', code: 'operation-error', effect: 'none' },
    'operation-error',
  ],
  [
    'AuthorityDenied with marker',
    () =>
      Object.assign(new Error('x'), {
        name: 'AuthorityDenied',
        [AUTHORITY_DENIED_MARKER]: true,
      }),
    { kind: 'denied', code: 'authority-denied', effect: 'none' },
  ],
  [
    'AuthorityDenied lookalike without marker',
    () => Object.assign(new Error('x'), { name: 'AuthorityDenied' }),
    { kind: 'failed', code: 'operation-error', effect: 'none' },
    'operation-error',
  ],
];

for (const [
  label,
  make,
  expected,
  afterCommitCode = 'operation-refused-after-effect',
] of errors) {
  test(`error mapping: ${label} maps only after the provider proved no effect`, async () => {
    const proven = await harness({ hooks: { refuseWith: make } });
    assert.deepEqual(
      (
        await proven.by.write_file.invoke(
          { path: 'n.txt', content: 'x' },
          ctx(),
        )
      ).outcome,
      expected,
    );
    // a write entered and the provider reported no fact: an unproven refusal is unknown
    const unproven = await harness({
      hooks: {
        beforeWrite: () => {
          throw make();
        },
      },
    });
    assert.deepEqual(
      (
        await unproven.by.write_file.invoke(
          { path: 'n.txt', content: 'x' },
          ctx(),
        )
      ).outcome,
      { kind: 'unknown', recoveryRef: 'effect-1' },
    );
    // thrown after the commit fact: applied, never a refusal and never unknown
    const { by, store } = await harness({
      hooks: {
        afterWrite: () => {
          throw make();
        },
      },
    });
    const applied = await by.write_file.invoke(
      { path: 'n.txt', content: 'x' },
      ctx(),
    );
    assert.deepEqual(applied.outcome, {
      kind: 'failed',
      code: afterCommitCode,
      effect: 'applied',
    });
    assert.equal(applied.disposition.kind, 'known-applied');
    assert.equal(store.get('/n.txt').content, 'x');
  });
}

test('Mastra-internal refusal before any write entered is recoverable with no effect (read-required, stat not-found)', async () => {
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
  const missing = await by.read_file.invoke({ path: 'nope.txt' }, ctx());
  assert.deepEqual(missing.outcome, {
    kind: 'recoverable',
    code: 'file-not-found',
  });
  const edit = await by.edit_file.invoke(
    { path: 'a.txt', old_string: 'old', new_string: 'z' },
    ctx(),
  );
  assert.equal(edit.outcome.kind, 'recoverable');
});

test('a provider that commits then throws before observing is unknown, never no-effect', async () => {
  const { by, store } = await harness({ hooks: { throwBeforeObserve: true } });
  const result = await by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(),
  );
  assert.deepEqual(result.outcome, {
    kind: 'unknown',
    recoveryRef: 'effect-1',
  });
  assert.equal(store.get('/n.txt').content, 'x'); // it did commit
});

test('a workspace whose tool configuration differs is refused: throw at bind time, failed/no-effect at call time', async () => {
  const tracker = createReadTracker();
  const bad = createWorkspace(createMemoryFilesystem().fs, {
    tools: { enabled: true },
  });
  await assert.rejects(
    workspaceToolBindings(bad, {
      tracker,
      readTracker: tracker,
      resolveWorkspace: () => bad,
    }),
    /WORKSPACE_TOOLS_CONFIG/,
  );
  const good = createWorkspace(
    createMemoryFilesystem({ files: { 'a.txt': 'x' } }).fs,
  );
  const noReadGuard = createWorkspace(createMemoryFilesystem().fs, {
    tools: {
      ...WORKSPACE_TOOLS_CONFIG,
      mastra_workspace_write_file: { enabled: true, name: 'write_file' },
    },
  });
  const bindings = await workspaceToolBindings(good, {
    readTracker: tracker,
    resolveWorkspace: () => noReadGuard,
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
});

test('a write commits and reports the receipt; read-before-write is enforced', async () => {
  const { by, store, tracker } = await harness({ files: { 'a.txt': 'old' } });
  const blocked = await by.write_file.invoke(
    { path: 'a.txt', content: 'new' },
    ctx(),
  );
  assert.deepEqual(blocked.outcome, {
    kind: 'recoverable',
    code: 'read-required',
  });
  assert.equal(blocked.disposition.kind, 'known-no-effect');
  assert.equal(store.get('/a.txt').content, 'old');
  await by.read_file.invoke({ path: 'a.txt' }, ctx());
  assert.ok(tracker.records.size > 0);
  const ok = await by.write_file.invoke(
    { path: 'a.txt', content: 'new' },
    ctx(undefined, 'effect-2'),
  );
  assert.equal(ok.outcome.kind, 'ok');
  assert.equal(ok.disposition.kind, 'known-applied');
  assert.match(ok.disposition.receiptRef, /^receipt:/);
  assert.deepEqual(ok.custody.effectiveInput, {
    path: 'a.txt',
    content: 'new',
    overwrite: true,
  });
  assert.equal(store.get('/a.txt').content, 'new');
});

test('cancellation before commit: cancelled, effect none', async () => {
  const { by, store, calls } = await harness();
  const controller = new AbortController();
  controller.abort();
  const result = await by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(controller.signal),
  );
  assert.deepEqual(result.outcome, { kind: 'cancelled', effect: 'none' });
  assert.equal(calls.length, 0);
  assert.equal(store.has('/n.txt'), false);
  // abort during the run, before the provider commits
  const mid = new AbortController();
  const h = await harness({ hooks: { beforeWrite: () => mid.abort() } });
  const during = await h.by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(mid.signal),
  );
  assert.equal(during.outcome.kind, 'cancelled');
});

test('cancellation after commit: cancelled, effect applied, receipt kept', async () => {
  const controller = new AbortController();
  const { by, store } = await harness({
    hooks: { afterWrite: () => controller.abort() },
  });
  const result = await by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(controller.signal),
  );
  assert.deepEqual(result.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.match(result.disposition.receiptRef, /^receipt:/);
  assert.equal(store.get('/n.txt').content, 'x');
});

test('a throw after commit is an applied failure, not unknown', async () => {
  const { by, store } = await harness({ hooks: { throwAfterCommit: true } });
  const result = await by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(),
  );
  assert.deepEqual(result.outcome, {
    kind: 'failed',
    code: 'operation-error',
    effect: 'applied',
  });
  assert.equal(store.get('/n.txt').content, 'x');
});

test('output over maxOutputBytes after commit is projection-failed with the effect applied', async () => {
  const { by } = await harness({
    tools: { write_file: { maxOutputBytes: 4 } },
  });
  const result = await by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(),
  );
  assert.deepEqual(result.outcome, {
    kind: 'failed',
    code: 'projection-failed',
    effect: 'applied',
  });
  assert.equal(result.disposition.kind, 'known-applied');
});

test('a write that returned with no provider fact is unknown, never ok', async () => {
  const { by } = await harness({ hooks: { silent: true } });
  const result = await by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(),
  );
  assert.equal(result.outcome.kind, 'unknown');
});

test('list_files and grep read tools run through the invoker; no host path appears in the descriptors', async () => {
  const { by, invoker } = await harness({
    files: { 'a.txt': 'needle\n', 'b.txt': 'hay' },
  });
  const listed = await by.list_files.invoke({ path: '/' }, ctx());
  assert.equal(listed.outcome.kind, 'ok');
  const text = JSON.stringify(
    Object.values(invoker.definitions).map((d) => [
      d.description,
      z.toJSONSchema(d.inputSchema),
    ]),
  );
  assert.equal(/\/home\/|\/mnt\/|[A-Z]:\\\\/.test(text), false);
});

test('a local write operation receives context.effectKey (LocalOperation fourth parameter)', async () => {
  let seen;
  const binding = bindLocalTool(
    {
      name: 'note_v1',
      description: 'x',
      kind: 'write',
      inputSchema: z.strictObject({ n: z.number() }),
      outputSchema: z.strictObject({ ok: z.boolean() }),
    },
    async (_input, _signal, observe, context) => {
      seen = context;
      observe({
        kind: 'known-applied',
        receiptRef: `receipt:${context.effectKey}`,
      });
      return { ok: true };
    },
  );
  const signal = new AbortController().signal;
  const result = await binding.invoke(
    { n: 1 },
    { effectKey: 'effect-9', signal },
  );
  assert.equal(result.outcome.kind, 'ok');
  assert.equal(seen.effectKey, 'effect-9');
  assert.equal(result.disposition.receiptRef, 'receipt:effect-9');
  assert.equal('custody' in result, false);
});

// T02 skill bindings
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

test('skill and skill_read serve the pinned bytes; both are reads; skill_search is not offered', async () => {
  const bindings = skillToolBindings(await skillWorkspace());
  assert.deepEqual(
    bindings.map((b) => [b.name, b.kind]),
    [
      ['skill', 'read'],
      ['skill_read', 'read'],
    ],
  );
  const invoker = createLocalToolInvoker(bindings);
  assert.equal('skill_search' in invoker.definitions, false);
  const activated = await invoker.invoke(
    'skill',
    { name: 'evidence-review' },
    ctx(),
  );
  assert.equal(activated.outcome.kind, 'ok');
  assert.match(activated.outcome.output, /Pinned instruction body\./);
  assert.equal(activated.custody.toolVersion, MASTRA_TOOL_VERSION);
  const read = await invoker.invoke(
    'skill_read',
    { skillName: 'evidence-review', path: 'references/checklist.md' },
    ctx(),
  );
  assert.equal(read.outcome.output, 'line one\nline two\n');
  const missing = await invoker.invoke(
    'skill_read',
    { skillName: 'evidence-review', path: 'references/none.md' },
    ctx(),
  );
  assert.match(missing.outcome.output, /not found/);
  assert.equal(
    (await invoker.invoke('skill_search', { query: 'x' }, ctx())).outcome.code,
    'unknown-tool',
  );
  assert.equal(
    (await invoker.invoke('skill', { name: 'x', extra: 1 }, ctx())).outcome
      .detail,
    'unknown-key',
  );
});

// T04: the real Mastra descriptors assemble into one manifest .
test('six file tools and two skill tools assemble with their real descriptors; bytes are recorded', async (t) => {
  const { bindings } = await harness();
  const skills = skillToolBindings(await skillWorkspace());
  const all = [...bindings, ...skills];
  const base = { id: 'mastra-tools', version: '1.0.0' };
  const result = assembleAgent({
    definition: {
      ref: { id: 'writer-fixture', version: '1.0.0' },
      attachments: [base],
      modelPolicy: { id: 'policy-fixture', version: '1' },
      limits: { maxSteps: 8, maxToolCalls: 16 },
      terminal: 'text',
    },
    admittedTask: { taskId: 'task-1' },
    contributions: [
      {
        ref: base,
        tools: all.map((binding) => ({ binding, version: '1.82.0' })),
      },
    ],
  });
  assert.ok(result.ok, JSON.stringify(result));
  const sizes = Object.fromEntries(
    result.manifest.tools.map((entry) => [entry.name, entry.bytes]),
  );
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  t.diagnostic(`descriptor bytes ${JSON.stringify(sizes)} total ${total}`);
  assert.deepEqual(Object.keys(sizes), [
    'read_file',
    'write_file',
    'edit_file',
    'list_files',
    'delete',
    'grep',
    'skill',
    'skill_read',
  ]);
  assert.ok(Object.values(sizes).every((bytes) => bytes > 0));
  assert.deepEqual(
    result.manifest.tools.map((entry) => entry.name),
    Object.keys(sizes),
  );
});

// ---- WVW-R01 hardening (M1-M3, L4, L5)

test('MASTRA_TOOL_VERSION equals the installed @mastra/core version', async () => {
  const { readFileSync } = await import('node:fs');
  const { createRequire } = await import('node:module');
  const entry = createRequire(import.meta.url).resolve(
    '@mastra/core/workspace',
  );
  let dir = entry;
  let manifest;
  while (manifest === undefined) {
    dir = dir.replace(/\/[^/]+$/, '');
    try {
      const parsed = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'));
      if (parsed.name === '@mastra/core') manifest = parsed;
    } catch {
      /* keep climbing */
    }
  }
  assert.equal(MASTRA_TOOL_VERSION, `@mastra/core@${manifest.version}`);
});

/** A memory filesystem whose mutators throw without ever reporting a provider fact. */
async function silentThrowHarness(files) {
  const shared = createMemoryFilesystem({ files, sink: () => undefined });
  const boom = async () => {
    throw new Error('mutator-died');
  };
  shared.fs.writeFile = boom;
  shared.fs.deleteFile = boom;
  shared.fs.rmdir = boom;
  const tracker = createReadTracker();
  const workspace = createWorkspace(shared.fs);
  const bindings = await workspaceToolBindings(workspace, {
    readTracker: tracker,
    resolveWorkspace: () => workspace,
  });
  return {
    by: Object.fromEntries(bindings.map((b) => [b.name, b])),
    store: shared.store,
  };
}

test('provider reports nothing, then the mutator throws: unknown for write_file, edit_file and recursive delete', async () => {
  const { by } = await silentThrowHarness({ 'a.txt': 'old' });
  await by.read_file.invoke({ path: 'a.txt' }, ctx());
  const unknown = { kind: 'unknown', recoveryRef: 'effect-1' };
  assert.deepEqual(
    (await by.write_file.invoke({ path: 'n.txt', content: 'x' }, ctx()))
      .outcome,
    unknown,
  );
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

test('abort after a write entered with no provider fact is unknown, never no-effect', async () => {
  const controller = new AbortController();
  const { by } = await harness({
    hooks: { silent: true, beforeWrite: () => controller.abort() },
  });
  const result = await by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(controller.signal),
  );
  assert.deepEqual(result.outcome, {
    kind: 'unknown',
    recoveryRef: 'effect-1',
  });
  assert.notEqual(result.disposition.kind, 'known-no-effect');
});

test('abort before the provider commits, with its own fact, reports the exact effect', async () => {
  const mid = new AbortController();
  const { by, store } = await harness({
    hooks: { beforeWrite: () => mid.abort() },
  });
  const result = await by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(mid.signal),
  );
  assert.deepEqual(result.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.equal(store.get('/n.txt').content, 'x');
});

test('a workspace without a static filesystem is refused at bind time and per call', async () => {
  const tracker = createReadTracker();
  const none = createWorkspace(() => createMemoryFilesystem().fs);
  assert.equal(none.filesystem, undefined);
  await assert.rejects(
    workspaceToolBindings(none, {
      readTracker: tracker,
      resolveWorkspace: () => none,
    }),
    /static filesystem/,
  );
  const good = createWorkspace(createMemoryFilesystem().fs);
  const bindings = await workspaceToolBindings(good, {
    readTracker: tracker,
    resolveWorkspace: () => none,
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
});

test('a workspace tool configuration with hooks or background is refused', async () => {
  const tracker = createReadTracker();
  const fs = createMemoryFilesystem().fs;
  for (const extra of [{ hooks: {} }, { background: {} }]) {
    const bad = createWorkspace(fs, {
      tools: { ...WORKSPACE_TOOLS_CONFIG, ...extra },
    });
    await assert.rejects(
      workspaceToolBindings(bad, {
        readTracker: tracker,
        resolveWorkspace: () => bad,
      }),
      /WORKSPACE_TOOLS_CONFIG/,
    );
  }
});

test('invokeText maps a thrown mutator through the same settlement as invoke', async () => {
  const proven = await harness({
    hooks: { refuseWith: () => new PermissionError('n.txt', 'write') },
  });
  const text = JSON.stringify({ path: 'n.txt', content: 'x' });
  const viaText = await proven.by.write_file.invokeText(text, ctx());
  const viaInvoke = await proven.by.write_file.invoke(
    { path: 'n.txt', content: 'x' },
    ctx(),
  );
  assert.deepEqual(viaText.outcome, {
    kind: 'failed',
    code: 'permission-error',
    effect: 'none',
  });
  assert.deepEqual(viaText.outcome, viaInvoke.outcome);
  const silent = await silentThrowHarness({});
  assert.deepEqual(
    (await silent.by.write_file.invokeText(text, ctx())).outcome,
    { kind: 'unknown', recoveryRef: 'effect-1' },
  );
});

test('a saturated provider read is recoverable busy, also where Mastra swallows the error, and succeeds on retry', async () => {
  const { by, fs } = await harness({
    files: { 'a.txt': 'alpha', 'dir/b.txt': 'alpha' },
  });
  const original = { readFile: fs.readFile, readdir: fs.readdir };
  const calls = [
    ['read_file', { path: 'a.txt' }],
    ['list_files', { path: '/' }],
    ['grep', { pattern: 'alpha' }],
  ];
  for (const make of [codecBusy, contentBusy]) {
    fs.readFile = async () => {
      throw make();
    };
    fs.readdir = async (path) => {
      if (path === '/' || path === '.' || path === '')
        return [{ name: 'dir', type: 'directory' }];
      throw make();
    };
    for (const [name, input] of calls) {
      const result = await by[name].invoke(input, ctx());
      assert.deepEqual(
        result.outcome,
        { kind: 'recoverable', code: 'busy' },
        name,
      );
      assert.deepEqual(result.disposition, { kind: 'known-no-effect' }, name);
    }
    Object.assign(fs, original);
  }
  assert.equal(
    (await by.read_file.invoke({ path: 'a.txt' }, ctx())).outcome.kind,
    'ok',
  );
});

test('a root listing with a swallowed authority denial is denied, also when another directory is busy', async () => {
  for (const other of [undefined, contentBusy]) {
    const { by, fs } = await harness({ files: { 'a.txt': 'alpha' } });
    fs.readdir = async (path) => {
      if (path === '/' || path === '.' || path === '') {
        return [
          { name: 'busy', type: 'directory' },
          { name: 'held', type: 'directory' },
        ];
      }
      if (String(path).includes('held')) throw denial();
      if (other !== undefined) throw other();
      return [];
    };
    const result = await by.list_files.invoke({ path: '/' }, ctx());
    assert.deepEqual(result.outcome, {
      kind: 'denied',
      code: 'authority-denied',
      effect: 'none',
    });
    assert.deepEqual(result.disposition, { kind: 'known-no-effect' });
  }
});

test('missing content and corruption are not reported as busy or denied', async () => {
  const cases = [
    [
      () => new FileNotFoundError('p'),
      { kind: 'recoverable', code: 'file-not-found' },
    ],
    [
      () =>
        Object.assign(new Error('corrupt'), {
          name: 'ContentCorruptRefusal',
          code: 'ECONTENT_CORRUPT',
        }),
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
