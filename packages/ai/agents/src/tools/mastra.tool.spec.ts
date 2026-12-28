// Specification of one Mastra tool call: its input and custody (AGT-61, AGT-62), its effect
// (AGT-63) and what its failures become (AGT-64, AGT-65).
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  FileNotFoundError,
  DirectoryNotEmptyError,
  DirectoryNotFoundError,
  FileExistsError,
  FileReadRequiredError,
  FilesystemError,
  IsDirectoryError,
  NotDirectoryError,
  PermissionError,
  StaleFileError,
  WorkspaceReadOnlyError,
} from '@mastra/core/workspace';
import { z } from 'zod';
import {
  HostBusyError,
  HostCorruptError,
  HostDeniedError,
  byName,
  harness,
  hostRefusalOf,
  sha,
  skillWorkspace,
} from '../../test/fixtures/file-tools.js';
import { ctx } from '../../test/fixtures/invocation.js';
import {
  createMemoryFilesystem,
  createReadTracker,
  createWorkspace,
} from '../../test/fixtures/memory-filesystem.js';
import { LocalToolRefusal } from './invocation.errors.js';
import { MastraBoundTool } from './mastra.tool.js';
import { InvocationSettlementService } from './invocation-settlement.service.js';
import { WorkspaceToolService } from './workspace-tool.service.js';
import type { RefusalOf } from './workspace-tool.types.js';

const settlement = new InvocationSettlementService();
const service = new WorkspaceToolService(settlement);
const unknown = { kind: 'unknown', recoveryRef: 'effect-1' };
const context = (signal?: AbortSignal, effectKey = 'effect-1') =>
  ctx(signal, effectKey);
type By = ReturnType<typeof byName>;
const write = (by: By, signal?: AbortSignal) =>
  by('write_file').invoke({ path: 'n.txt', content: 'x' }, context(signal));
const okOutput = (outcome: { kind: string; output?: unknown }) => {
  assert.equal(outcome.kind, 'ok');
  return String(outcome.output);
};

/** A memory filesystem whose mutators throw without ever reporting a fact. */
async function silentMutatorHarness(files: Record<string, string>) {
  const shared = createMemoryFilesystem({ files });
  const died = () => Promise.reject(new Error('mutator-died'));
  Object.assign(shared.fs, {
    writeFile: died,
    deleteFile: died,
    rmdir: died,
  });
  const workspace = createWorkspace(shared.fs);
  const bindings = await service.bindFileTools(workspace, {
    readTracker: createReadTracker(),
    resolveWorkspace: () => workspace,
  });
  return byName(bindings);
}

test('AGT-62 a tool is called with the effective input and the call’s abort signal, and needs no workspace', async () => {
  const seen: unknown[] = [];
  const bound = new MastraBoundTool(
    {
      name: 'echo',
      kind: 'read',
      tool: {
        inputSchema: z.object({ text: z.string().default('d') }),
        execute: (input, given) => {
          seen.push(input, given);
          return Promise.resolve('done');
        },
      },
      maxInputBytes: 100,
      maxOutputBytes: 100,
    },
    settlement,
  );
  assert.equal(bound.definition.description, '');
  const controller = new AbortController();
  const result = await bound.invoke({}, context(controller.signal));
  assert.deepEqual(result.outcome, { kind: 'ok', output: 'done' });
  assert.deepEqual(seen, [
    { text: 'd' },
    { workspace: undefined, abortSignal: controller.signal },
  ]);
});

test('AGT-52 AGT-63 an output with no JSON form, or one that cannot be serialized, is projection-failed', async () => {
  for (const value of [undefined, 1n]) {
    const bound = new MastraBoundTool(
      {
        name: 'echo',
        kind: 'read',
        tool: {
          inputSchema: z.object({}),
          execute: () => Promise.resolve(value),
        },
        maxInputBytes: 100,
        maxOutputBytes: 100,
      },
      settlement,
    );
    assert.deepEqual((await bound.invoke({}, context())).outcome, {
      kind: 'failed',
      code: 'projection-failed',
      effect: 'none',
    });
  }
});

test('AGT-61 an undeclared input key, including a provider call id, is refused as invalid-input before the tool runs', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'x' } });
  for (const raw of [
    { path: 'a.txt', bogus: 1 },
    { path: 'a.txt', toolCallId: 'call-1' },
  ]) {
    assert.deepEqual((await by('read_file').invoke(raw, context())).outcome, {
      kind: 'recoverable',
      code: 'invalid-input',
      detail: 'unknown-key',
    });
  }
  const skill = byName(service.bindSkillTools(await skillWorkspace()));
  const refused = await skill('skill').invoke(
    { name: 'x', extra: 1 },
    context(),
  );
  assert.ok(refused.outcome.kind === 'recoverable');
  assert.equal(refused.outcome.detail, 'unknown-key');
  assert.equal(calls.length, 0);
});

test('AGT-147 a valid input runs with the Mastra schema defaults applied', async () => {
  const { by } = await harness({ files: { 'a.txt': 'hello\nworld' } });
  const result = await by('read_file').invoke({ path: 'a.txt' }, context());
  // showLineNumbers defaulted to true
  assert.match(okOutput(result.outcome), /1→hello/);
  assert.deepEqual(result.custody?.effectiveInput, {
    path: 'a.txt',
    showLineNumbers: true,
  });
});

test('AGT-62 custody holds the raw digest, effective input, pinned version and intent digest, independent of the call identity', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'x' } });
  const raw = { path: 'a.txt' };
  const a = await by('read_file').invoke(raw, context(undefined, 'effect-A'));
  const b = await by('read_file').invoke(raw, context(undefined, 'effect-B'));
  const version = '@mastra/core@1.82.0';
  const intent = sha(
    JSON.stringify({ raw, tool: 'read_file', toolVersion: version }),
  );
  assert.deepEqual(a.custody, {
    rawInputSha256: sha(JSON.stringify(raw)),
    effectiveInput: { path: 'a.txt', showLineNumbers: true },
    toolVersion: version,
    intentSha256: intent,
  });
  assert.deepEqual(b.custody, a.custody);
  assert.equal(calls[0]?.intentSha256, intent);
});

test('AGT-62 a call that passes the input checks but fails the Mastra schema keeps custody with a null effective input', async () => {
  const { by, calls } = await harness();
  for (const raw of [{ path: 5 }, { bogus: 1, path: 'a.txt' }]) {
    const result = await by('read_file').invoke(raw, context());
    assert.ok(result.outcome.kind === 'recoverable');
    assert.equal(result.outcome.code, 'invalid-input');
    assert.equal(result.custody?.effectiveInput, null);
    assert.equal(result.custody.rawInputSha256, sha(JSON.stringify(raw)));
  }
  assert.equal(calls.length, 0);
});

test('AGT-146 the host resolves one workspace per call and receives its effect key, tool name, intent and observer', async () => {
  const { by, calls } = await harness({ files: { 'a.txt': 'x' } });
  await by('read_file').invoke({ path: 'a.txt' }, context(undefined, 'e1'));
  await by('list_files').invoke({ path: '/' }, context(undefined, 'e2'));
  assert.deepEqual(
    calls.map((c) => [c.effectKey, c.toolName, typeof c.observe]),
    [
      ['e1', 'read_file', 'function'],
      ['e2', 'list_files', 'function'],
    ],
  );
});

test('AGT-141 AGT-146 a write the provider reports applied is ok with its receipt, after read-before-write', async () => {
  const { by, store } = await harness({ files: { 'a.txt': 'old' } });
  await by('read_file').invoke({ path: 'a.txt' }, context());
  const result = await by('write_file').invoke(
    { path: 'a.txt', content: 'new' },
    context(),
  );
  assert.equal(result.outcome.kind, 'ok');
  assert.ok(result.disposition.kind === 'known-applied');
  assert.match(result.disposition.receiptRef, /^receipt:/);
  assert.deepEqual(result.custody?.effectiveInput, {
    path: 'a.txt',
    content: 'new',
    overwrite: true,
  });
  assert.equal(store.get('/a.txt')?.content, 'new');
});

test('AGT-63 AGT-141 a write refused before any mutating method is entered has effect none', async () => {
  const { by, store } = await harness({ files: { 'a.txt': 'old' } });
  const blocked = await by('write_file').invoke(
    { path: 'a.txt', content: 'new' },
    context(),
  );
  assert.deepEqual(blocked.outcome, {
    kind: 'recoverable',
    code: 'read-required',
  });
  assert.deepEqual(blocked.disposition, { kind: 'known-no-effect' });
  assert.equal(store.get('/a.txt')?.content, 'old');
});

test('AGT-63 a write that entered a mutating method without a reported fact has an unknown effect', async () => {
  const silent = await harness({ hooks: { silent: true } });
  assert.deepEqual((await write(silent.by)).outcome, unknown);
  const lost = await harness({ hooks: { throwBeforeObserve: true } });
  assert.deepEqual((await write(lost.by)).outcome, unknown);
  assert.equal(lost.store.get('/n.txt')?.content, 'x'); // it did commit
  const by = await silentMutatorHarness({ 'a.txt': 'old' });
  await by('read_file').invoke({ path: 'a.txt' }, context());
  assert.deepEqual((await write(by)).outcome, unknown);
  const edit = await by('edit_file').invoke(
    { path: 'a.txt', old_string: 'old', new_string: 'new' },
    context(),
  );
  assert.deepEqual(edit.outcome, unknown);
  const removed = await by('delete').invoke(
    { path: 'a.txt', recursive: true },
    context(),
  );
  assert.deepEqual(removed.outcome, unknown);
});

test('AGT-63 cancellation reports the effect the provider reported, and unknown when it reported none', async () => {
  const mid = new AbortController();
  const applied = await harness({
    hooks: {
      afterWrite: () => {
        mid.abort();
      },
    },
  });
  const result = await write(applied.by, mid.signal);
  assert.deepEqual(result.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.ok(result.disposition.kind === 'known-applied');
  assert.match(result.disposition.receiptRef, /^receipt:/);
  const quiet = new AbortController();
  const silent = await harness({
    hooks: {
      silent: true,
      beforeWrite: () => {
        quiet.abort();
      },
    },
  });
  assert.deepEqual((await write(silent.by, quiet.signal)).outcome, unknown);
});

test('AGT-186 AGT-184 a write over its output limit after the commit is ok with a note that the change was made', async () => {
  const { by } = await harness({
    tools: { write_file: { maxOutputBytes: 4 } },
  });
  const { outcome } = await write(by);
  assert.equal(outcome.kind, 'ok');
  const note: unknown = Reflect.get(outcome, 'output');
  assert.equal(Reflect.get(Object(note), 'code'), 'result-too-large');
  assert.match(
    String(Reflect.get(Object(note), 'detail')),
    /change was made.*(do not|not to be) repeat/i,
  );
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
] as const;
const refusedAfterEffect = {
  kind: 'failed',
  code: 'operation-refused-after-effect',
  effect: 'applied',
};

/** The outcomes of a write whose provider throws `make()` with proof of no effect, without a fact, and after the commit. */
async function writeOutcomes(
  make: () => Error,
  refusalOf: RefusalOf | undefined,
) {
  const fail = () => {
    throw make();
  };
  const proven = await harness({ hooks: { refuseWith: make }, refusalOf });
  const unproven = await harness({ hooks: { beforeWrite: fail }, refusalOf });
  const committed = await harness({ hooks: { afterWrite: fail }, refusalOf });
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

test('AGT-137 AGT-151 a host error classified by the host refusal mapping becomes that refusal only after known no effect', async () => {
  const cases = [
    [
      () => new HostDeniedError(),
      { kind: 'denied', code: 'authority-denied', effect: 'none' },
    ],
    [() => new HostBusyError(), { kind: 'recoverable', code: 'busy' }],
    [
      () => new HostCorruptError(),
      { kind: 'failed', code: 'corrupt', effect: 'none' },
    ],
  ] as const;
  for (const [make, refusal] of cases) {
    assert.deepEqual(await writeOutcomes(make, hostRefusalOf), {
      proven: refusal,
      unproven: unknown,
      committed: refusedAfterEffect,
    });
  }
});

test('AGT-138 AGT-151 an error neither Mastra nor the host mapping classifies is an operation error, not a refusal', async () => {
  const operationError = {
    proven: { kind: 'failed', code: 'operation-error', effect: 'none' },
    unproven: unknown,
    committed: { kind: 'failed', code: 'operation-error', effect: 'applied' },
  };
  assert.deepEqual(
    await writeOutcomes(() => new HostDeniedError(), undefined),
    operationError,
  );
  assert.deepEqual(
    await writeOutcomes(() => new Error('other'), hostRefusalOf),
    operationError,
  );
});

test('AGT-150 Mastra PermissionError is failed permission-error, never denied, even when the host mapping says denied', async () => {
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
function failingTree(
  fs: ReturnType<typeof createMemoryFilesystem>['fs'],
  dirs: Readonly<Record<string, (() => Error) | undefined>>,
): void {
  fs.readdir = (path) =>
    new Promise((resolve) => {
      if (path === '/' || path === '.' || path === '') {
        resolve(Object.keys(dirs).map((name) => ({ name, type: 'directory' })));
        return;
      }
      const name = Object.keys(dirs).find((dir) => path.includes(dir));
      const make = name === undefined ? undefined : dirs[name];
      if (make !== undefined) {
        throw make();
      }
      resolve([]);
    });
}
const list = (by: By) => by('list_files').invoke({ path: '/' }, context());

test('AGT-65 a listing whose provider swallowed a host denial is denied, also beside a busy directory', async () => {
  for (const other of [undefined, () => new HostBusyError()]) {
    const { by, fs } = await harness({ files: { 'a.txt': 'alpha' } });
    failingTree(fs, { busy: other, held: () => new HostDeniedError() });
    const result = await list(by);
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
  fs.readFile = () => Promise.reject(new HostBusyError());
  failingTree(fs, { dir: () => new HostBusyError() });
  for (const [name, input] of [
    ['read_file', { path: 'a.txt' }],
    ['list_files', { path: '/' }],
    ['grep', { pattern: 'alpha' }],
  ] as const) {
    const result = await by(name).invoke(input, context());
    assert.deepEqual(
      result.outcome,
      { kind: 'recoverable', code: 'busy' },
      name,
    );
    assert.deepEqual(result.disposition, { kind: 'known-no-effect' }, name);
  }
  Object.assign(fs, original);
  const retried = await by('read_file').invoke({ path: 'a.txt' }, context());
  assert.equal(retried.outcome.kind, 'ok');
});

test('AGT-65 a swallowed error the host mapping does not classify leaves the listing result', async () => {
  const { by, fs } = await harness({ files: { 'a.txt': 'alpha' } });
  failingTree(fs, { odd: () => new Error('unclassified') });
  assert.equal((await list(by)).outcome.kind, 'ok');
});

test('AGT-154 a Mastra error that Mastra swallows leaves its listing standing, even when the host mapping classifies it', async () => {
  const mapsEverything = () =>
    new LocalToolRefusal('denied', 'authority-denied');
  const { by, fs } = await harness({
    files: { 'a.txt': 'alpha' },
    refusalOf: mapsEverything,
  });
  failingTree(fs, { vanished: () => new FileNotFoundError('/vanished') });
  assert.equal((await list(by)).outcome.kind, 'ok');
});

test('AGT-65 a host error that extends Mastra FilesystemError is still the host refusal when swallowed', async () => {
  class HostHeldError extends FilesystemError {
    constructor(path: string) {
      super('held', 'EHELD', path); // inherits the name 'FilesystemError'
    }
  }
  const { by, fs } = await harness({
    files: { 'a.txt': 'alpha' },
    refusalOf: (error) =>
      error instanceof HostHeldError
        ? new LocalToolRefusal('recoverable', 'held')
        : undefined,
  });
  failingTree(fs, { held: () => new HostHeldError('/held') });
  assert.deepEqual((await list(by)).outcome, {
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
      () => new HostCorruptError(),
      { kind: 'failed', code: 'corrupt', effect: 'none' },
    ],
    [
      () => new Error('unclassified'),
      { kind: 'failed', code: 'operation-error', effect: 'none' },
    ],
  ] as const;
  for (const [make, expected] of cases) {
    const { by, fs } = await harness({ files: { 'a.txt': 'alpha' } });
    fs.readFile = () => Promise.reject(make());
    const result = await by('read_file').invoke({ path: 'a.txt' }, context());
    assert.deepEqual(result.outcome, expected);
  }
});

test('AGT-152 AGT-153 a failed edit or search that Mastra reports in text is a refusal holding its words', async () => {
  const { by } = await harness({ files: { 'a.txt': 'old' } });
  await by('read_file').invoke({ path: 'a.txt' }, context());
  const edit = await by('edit_file').invoke(
    { path: 'a.txt', old_string: 'absent', new_string: 'new' },
    context(),
  );
  assert.ok(edit.outcome.kind === 'recoverable');
  assert.equal(edit.outcome.code, 'not-applied');
  assert.match(String(edit.outcome.detail), /not found/);
  assert.deepEqual(edit.disposition, { kind: 'known-no-effect' });
  const search = await by('grep').invoke({ pattern: '(' }, context());
  assert.ok(search.outcome.kind === 'recoverable');
  assert.equal(search.outcome.code, 'invalid-pattern');
  assert.match(String(search.outcome.detail), /Invalid regex/);
});

test('AGT-155 a tool call writes no input or file text to the console', async () => {
  const written = (
    ['debug', 'error', 'info', 'log', 'trace', 'warn'] as const
  ).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );
  const { by, fs } = await harness({ files: { 'a.txt': 'secret text' } });
  await by('read_file').invoke({ path: 'a.txt' }, context());
  await by('write_file').invoke({ path: 'n.txt', content: 's' }, context());
  fs.readFile = () => Promise.reject(new Error('secret provider text'));
  await by('read_file').invoke({ path: 'a.txt' }, context());
  assert.equal(
    written.reduce((n, method) => n + method.mock.calls.length, 0),
    0,
  );
});
