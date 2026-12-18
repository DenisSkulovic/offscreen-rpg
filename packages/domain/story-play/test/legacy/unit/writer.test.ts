import assert from 'node:assert/strict';
import { unusedFence } from '../../fixtures/fences.js';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  FileNotFoundError,
  StaleFileError,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import {
  CONTEXT_CAPS,
  type ProposedCall,
  type TurnPorts,
} from '@offscreen/agents/turn';
import type {
  Disclosure,
  Invocation,
} from '../../../src/legacy/writing/tool-effects/records.js';
import { draftsFilesystem } from '../../../src/legacy/workspace/drafts/filesystem.js';
import { CodecBusyError } from '@offscreen/text-versioning';
import { settlementDouble } from '../../fixtures/settlement.js';
import { headRow } from '../../fixtures/rows.js';
import { AuthorityDenied } from '@offscreen/stories';
import { settledFileRead } from '../../../src/legacy/writing/tools/file-reads.js';
import { z } from 'zod';
import {
  composeWriter,
  type WriterMission,
  type WriterParts,
} from '../../../src/legacy/writing/compose.js';
import { runWriterTurn } from '../../../src/legacy/writing/run.js';
import {
  admitWriterContext,
  WRITER_PURPOSES,
  type WriterPurpose,
} from '../../../src/legacy/writing/policy.js';
import { proposalSchemaFor } from '../../../src/legacy/publication/proposal.js';

const encoder = new TextEncoder();

/** The view the writer's paths resolve through, and what a test does around a read. */
interface World {
  documentId: string;
  revision: number;
  /** False for a provider that returns a body without identifying it. */
  discloses?: boolean;
  /** Replaces the write's outcome. */
  onWrite?: (observe: Invocation['observe']) => never;
  /** Runs after the body was read and identified, before the tool finishes. */
  afterRead?: () => void | Promise<void>;
  text?: string;
}

/** A filesystem operation the writer's tools never reach. */
const unusedOperation = () =>
  Promise.reject(new Error('not used by these tests'));

/** A working-area filesystem double that discloses reads and reports applied writes like the provider. */
function memoryArea(
  files: Record<string, string>,
  invocation: Invocation,
  world: World,
  disclose?: (disclosure: Disclosure) => void,
): WorkspaceFilesystem {
  const store = new Map(Object.entries(files));
  const key = (p: string) => p.replace(/^\/+/, '');
  const fs: WorkspaceFilesystem = {
    id: 'mem',
    name: 'mem',
    provider: 'memory',
    status: 'ready',
    readOnly: false,
    init() {
      return Promise.resolve();
    },
    destroy() {
      return Promise.resolve();
    },
    getInfo() {
      return Promise.resolve({
        id: 'mem',
        name: 'mem',
        provider: 'memory',
        status: 'ready',
      });
    },
    async readFile(path: string) {
      const text = store.get(key(path));
      if (text === undefined) {
        throw new FileNotFoundError(path);
      }
      if (world.discloses !== false) {
        disclose?.({
          observation: {
            scope: 'working:candidate',
            document_id: world.documentId,
            revision: world.revision,
          },
        });
      }
      await world.afterRead?.();
      return world.text ?? text;
    },
    writeFile(path: string, content: string) {
      world.onWrite?.(invocation.observe);
      world.revision += 1;
      store.set(key(path), content);
      invocation.observe({ kind: 'known-applied' });
      return Promise.resolve();
    },
    stat(path: string) {
      const text = store.get(key(path));
      if (text === undefined) {
        throw new FileNotFoundError(path);
      }
      return Promise.resolve({
        name: key(path),
        path,
        type: 'file',
        size: text.length,
        createdAt: new Date(world.revision),
        modifiedAt: new Date(world.revision),
      });
    },
    exists(path: string) {
      return Promise.resolve(store.has(key(path)));
    },
    readdir() {
      return Promise.resolve([]);
    },
    appendFile: unusedOperation,
    deleteFile: unusedOperation,
    copyFile: unusedOperation,
    moveFile: unusedOperation,
    mkdir: unusedOperation,
    rmdir: unusedOperation,
  };
  return fs;
}

function parts(
  purpose: WriterPurpose,
  over: Partial<WriterParts['context']> = {},
  world: World = { documentId: 'd1', revision: 1000 },
  double = settlementDouble(),
): WriterParts {
  const atHand = Array.from({ length: 20 }, (_, i) => ({
    path: `/story/chapter-${String(i)}.md`,
    versionId: '00000000-0000-4000-8000-000000000000',
    title: `Chapter ${String(i)}`,
  }));
  return {
    purpose,
    db: double.effect.db,
    storyId: 's',
    setId: 'w',
    fence: double.effect.fence,
    readFence: unusedFence,
    context: {
      profileBody: 'p'.repeat(8 * 1024),
      missionContext: 'The premise.',
      direction: 'd'.repeat(8 * 1024),
      atHand,
      ...over,
    },
    filesystemFor: (area, invocation, disclose) =>
      memoryArea(
        area === 'candidate' ? { 'a.md': 'alpha beta\ngamma' } : {},
        invocation,
        world,
        disclose,
      ),
    readOnlyMounts: () => ({}),
    grep: () =>
      Promise.resolve({
        matches: [
          { path: '/story/a.md', line: 1, column: 7, text: 'alpha beta' },
        ],
        incomplete: null,
      }),
    research: {
      search: () => Promise.resolve({ items: [] }),
      history: () => Promise.resolve({ versions: [] }),
    },
    seal: (_proposal, _signal, observe, effectKey) => {
      observe({ kind: 'known-applied', receiptRef: effectKey });
      return Promise.resolve({ sealed: 'sealed-ref' });
    },
    resolveDocument: (path) =>
      Promise.resolve(
        path === '/story/a.md'
          ? {
              scope: 'working:candidate',
              documentId: world.documentId,
              revision: world.revision,
            }
          : undefined,
      ),
  };
}

const call = (
  id: string,
  toolName: string,
  input: ProposedCall['input'],
): ProposedCall => ({
  toolCallId: id,
  toolName,
  input,
});
const proposals = (...calls: ReturnType<typeof call>[]) => ({
  kind: 'proposals' as const,
  calls,
  responseMessages: [
    {
      role: 'assistant' as const,
      content: calls.map((c) => ({
        type: 'tool-call' as const,
        toolCallId: c.toolCallId,
        toolName: c.toolName,
        input: c.input,
      })),
    },
  ],
  usage: { inputTokens: 100, outputTokens: 50 },
});

function scripted(
  mission: WriterMission,
  generate: ReturnType<typeof proposals>[],
) {
  const log: { name: string; kind: string }[] = [];
  let step = 0;
  const ports: TurnPorts = {
    generateStep() {
      const entry = generate[step++];
      if (entry === undefined) {
        throw new Error('unscripted generateStep');
      }
      return Promise.resolve(entry);
    },
    async invokeTool(invocation) {
      const result = await mission.bindings.invoke(
        invocation.toolName,
        invocation.input,
        {
          effectKey: invocation.effectKey,
          signal: new AbortController().signal,
        },
      );
      log.push({ name: invocation.toolName, kind: result.outcome.kind });
      return result.outcome;
    },
    now: () => 0,
    isCancelled: () => false,
  };
  return { ports, log };
}

test('the scripted model reads, greps and edits through the real bindings, then submits', async () => {
  const mission = await composeWriter(parts('opening'));
  const { ports, log } = scripted(mission, [
    proposals(call('c1', 'read_file', { path: '/story/a.md' })),
    proposals(call('c2', 'grep', { pattern: 'alpha' })),
    proposals(
      call('c3', 'edit_file', {
        path: '/story/a.md',
        old_string: 'alpha',
        new_string: 'omega',
      }),
    ),
    proposals(
      call('c4', 'submit_proposal', {
        passage: { kind: 'selected-file', path: '/story/a.md' },
        changes: [{ path: '/story/a.md' }],
        offeredIntentions: [{ label: 'Go on', intent: 'Continue the scene.' }],
        privateRetain: [],
        releaseDrafts: [],
      }),
    ),
  ]);
  const outcome = await runWriterTurn(ports, mission, {
    turnId: 'u',
    deadlineAt: Date.now() + 60_000,
  });
  assert.deepEqual(log, [
    { name: 'read_file', kind: 'ok' },
    { name: 'grep', kind: 'ok' },
    { name: 'edit_file', kind: 'ok' },
    { name: 'submit_proposal', kind: 'ok' },
  ]);
  assert.equal(outcome.code, 'ok', JSON.stringify(outcome));
  // The edit passed read-before-write only because the settled read recorded its revision.
});

test('an edit without a prior read is refused by read-before-write', async () => {
  const mission = await composeWriter(parts('opening'));
  const result = await mission.bindings.invoke(
    'edit_file',
    { path: '/story/a.md', old_string: 'alpha', new_string: 'omega' },
    { effectKey: 'k', signal: new AbortController().signal },
  );
  assert.deepEqual(result.outcome, {
    kind: 'recoverable',
    code: 'read-required',
  });
});

test('the real tool definition has the writer tools and none of the retired or unsafe ones', async () => {
  for (const purpose of WRITER_PURPOSES) {
    const { definition } = await composeWriter(parts(purpose));
    const names = definition.tools.map((t) => t.name);
    // Full admitted-span tool list for agent tracing (OBS-03 T01) includes `skill` and
    // `skill_read` from workspace tool bindings; this manifest assertion is writer tools only.
    assert.deepEqual(names, [
      'read_file',
      'write_file',
      'edit_file',
      'list_files',
      'delete',
      'move_file',
      'list_changes',
      'discard_change',
      'grep',
      'search_documents',
      'document_history',
      'submit_proposal',
    ]);
    for (const absent of [
      'apply_patch',
      'research',
      'select_tool_group',
      'select_tool_group_v1',
      'mastra_workspace_grep',
    ]) {
      assert.equal(names.includes(absent), false, absent);
    }
    assert.deepEqual(definition.terminal, { tool: 'submit_proposal' });
    // One grep, and it is the Story Play tool (its schema has `contextLines`).
    assert.equal(names.filter((n) => n === 'grep').length, 1);
  }
});

test('an initialization proposal has no passage; an opening has one', () => {
  const initializationSchema = proposalSchemaFor('initialization');
  const initShape =
    'toJSONSchema' in initializationSchema &&
    typeof initializationSchema.toJSONSchema === 'function'
      ? initializationSchema.toJSONSchema()
      : Object.keys(initializationSchema.shape);
  const init = JSON.stringify(initShape);
  assert.equal(init.includes('passage'), false);
  assert.equal(init.includes('offeredIntentions'), false);
  assert.ok('passage' in proposalSchemaFor('opening').shape);
  assert.equal(
    proposalSchemaFor('initialization').safeParse({
      passage: { kind: 'direct', text: 'x' },
      changes: [],
      privateRetain: [],
      releaseDrafts: [],
    }).success,
    false,
  );
});

for (const purpose of WRITER_PURPOSES) {
  test(`${purpose}: the maximum supported prompt is admitted and one byte more is refused`, async () => {
    const mission = await composeWriter(parts(purpose));
    const { definition } = mission;
    const descriptorBytes = definition.tools.reduce((n, t) => n + t.bytes, 0);
    const instructionsBytes = encoder.encode(definition.instructions).length;
    const admit = (instructions: string) =>
      admitWriterContext({
        tools: definition.tools,
        instructions,
        mission: mission.mission,
        direction: mission.direction,
      });
    assert.equal(admit(definition.instructions).ok, true);
    const room =
      CONTEXT_CAPS.instructionsBytes - descriptorBytes - instructionsBytes;
    assert.ok(room > 0, `no headroom: ${String(room)}`);
    assert.equal(
      admit(`${definition.instructions}${'x'.repeat(room)}`).ok,
      true,
    );
    assert.deepEqual(
      admit(`${definition.instructions}${'x'.repeat(room + 1)}`),
      {
        ok: false,
        code: 'text-too-large',
      },
    );
    // The direction ceiling is the mission-input cap.
    assert.deepEqual(
      admitWriterContext({
        tools: definition.tools,
        instructions: definition.instructions,
        mission: mission.mission,
        direction: 'd'.repeat(CONTEXT_CAPS.missionInputBytes),
      }),
      { ok: false, code: 'text-too-large' },
    );
  });
}

const world = (over: Partial<World> = {}): World => ({
  documentId: 'd1',
  revision: 1000,
  ...over,
});

const run = async (
  mission: WriterMission,
  name: string,
  input: Record<string, unknown>,
  signal = new AbortController().signal,
) =>
  (
    await mission.bindings.invoke(name, input, {
      effectKey: `${name}-${String((calls += 1))}`,
      signal,
    })
  ).outcome;
let calls = 0;

const READ = { path: '/story/a.md' };
const EDIT = { path: '/story/a.md', old_string: 'alpha', new_string: 'omega' };
const READ_REQUIRED = { kind: 'recoverable', code: 'read-required' };

const writer = (
  state: World,
  double = settlementDouble(),
  mounts?: WriterParts['readOnlyMounts'],
) =>
  composeWriter({
    ...parts('opening', {}, state, double),
    ...(mounts && { readOnlyMounts: mounts }),
  });

test('a document put at the path after the read is not authorized for edit', async () => {
  const state = world();
  state.afterRead = () => {
    state.documentId = 'd2';
  };
  const mission = await writer(state);
  assert.equal((await run(mission, 'read_file', READ)).kind, 'ok');
  delete state.afterRead;
  assert.deepEqual(await run(mission, 'edit_file', EDIT), READ_REQUIRED);
});

test('an unidentified, failed or cancelled read records nothing', async () => {
  const controller = new AbortController();
  const cases: [Partial<World>, AbortSignal | undefined, string][] = [
    [{ discloses: false }, undefined, 'ok'],
    [
      {
        afterRead: () => {
          throw new FileNotFoundError('a.md');
        },
      },
      undefined,
      'recoverable',
    ],
    [
      {
        afterRead: () => {
          controller.abort();
        },
      },
      controller.signal,
      'cancelled',
    ],
  ];
  for (const [over, signal, kind] of cases) {
    const state = world(over);
    const mission = await writer(state);
    const outcome = await run(mission, 'read_file', READ, signal);
    assert.equal(outcome.kind, kind, JSON.stringify(over));
    assert.deepEqual(mission.tracker.observations(), [], kind);
  }
});

test('an oversized read result is refused and records nothing', async () => {
  // Mastra truncates a long file itself, so the byte bound is driven on the settlement.
  const double = settlementDouble();
  const buffers = new Map<string, Disclosure[]>();
  const recorded: unknown[] = [];
  const inner = (_input: unknown, context: { effectKey: string }) => {
    const bucket = buffers.get(context.effectKey) ?? [];
    bucket.push({
      observation: {
        scope: 'working:candidate',
        document_id: 'd1',
        revision: 1,
      },
    });
    buffers.set(context.effectKey, bucket);
    return Promise.resolve({
      outcome: { kind: 'ok' as const, output: 'a result over the bound' },
      disposition: { kind: 'known-no-effect' as const },
      custody: {
        rawInputSha256: 'r',
        effectiveInput: {},
        toolVersion: 'v',
        intentSha256: 'i',
      },
    });
  };
  const read = settledFileRead(
    {
      name: 'read_file',
      kind: 'read',
      definition: { inputSchema: z.object({}) },
      invoke: inner,
    },
    {
      db: double.effect.db,
      storyId: 's',
      fence: double.effect.fence,
      tracker: { record: (o) => void recorded.push(o) },
      buffers,
    },
    8,
  );
  const result = await read.invoke(
    {},
    { effectKey: 'big', signal: new AbortController().signal },
  );
  assert.deepEqual(result.outcome, {
    kind: 'failed',
    code: 'projection-failed',
    effect: 'none',
  });
  assert.deepEqual(recorded, []);
  assert.equal(double.contentRows(), 0);
  assert.equal(buffers.size, 0);
});

test('grep and listing do not authorize an edit', async () => {
  const mission = await writer(world());
  assert.equal((await run(mission, 'grep', { pattern: 'alpha' })).kind, 'ok');
  assert.equal((await run(mission, 'list_files', { path: '/' })).kind, 'ok');
  assert.deepEqual(await run(mission, 'edit_file', EDIT), READ_REQUIRED);
});

test('a served revision stays stale after a concurrent edit until it is read again', async () => {
  const state = world();
  const mission = await writer(state);
  await run(mission, 'read_file', READ);
  state.revision += 1;
  assert.deepEqual(await run(mission, 'edit_file', EDIT), READ_REQUIRED);
  await run(mission, 'read_file', READ);
  assert.equal((await run(mission, 'edit_file', EDIT)).kind, 'ok');
});

test('a read denied at settlement delivers nothing and records no permission', async () => {
  const mission = await writer(world(), settlementDouble({ denied: true }));
  assert.deepEqual(await run(mission, 'read_file', READ), {
    kind: 'denied',
    code: 'authority-denied',
    effect: 'none',
  });
  assert.deepEqual(mission.tracker.observations(), []);
});

test('a denial a listing swallows is denied, from the real authority error', async () => {
  const double = settlementDouble();
  const denied: WriterParts['readOnlyMounts'] = () => ({
    '/drafts': draftsFilesystem({
      load: () => {
        return Promise.reject(new AuthorityDenied());
      },
    }),
  });
  const mission = await writer(world(), double, denied);
  // The final fence of the double passes: only the provider's denial can deny this call.
  assert.deepEqual(await run(mission, 'list_files', { path: '/' }), {
    kind: 'denied',
    code: 'authority-denied',
    effect: 'none',
  });
});

const draftMounts: WriterParts['readOnlyMounts'] = (disclose) => ({
  '/drafts': draftsFilesystem({
    load: () =>
      Promise.resolve([
        {
          id: 'draft-1',
          digest: 'a'.repeat(64),
          createdAtSequence: 4,
          path: 'idea.md',
          text: 'a draft',
          createdAt: new Date(0),
        },
      ]),
    ...(disclose && {
      onRead: (draft) => {
        disclose({
          observation: {
            scope: 'draft',
            document_id: draft.id,
            revision: draft.createdAtSequence,
          },
          source: draft.digest,
        });
      },
    }),
  }),
});

test('a file read settles exactly once, with the served identity and the returned result digest', async () => {
  const live = (query: string) =>
    query.includes('from story_play_content')
      ? [{ digest: 'a'.repeat(64), erased: false }]
      : [];
  const double = settlementDouble({ rows: live });
  const mission = await writer(world(), double, draftMounts);
  const outcome = await run(mission, 'read_file', { path: '/drafts/idea.md' });
  assert.equal(outcome.kind, 'ok');
  assert.equal(double.rows().length, 1);
  assert.equal(double.contentRows(), 1);
  const digest = createHash('sha256')
    .update(JSON.stringify((outcome as { kind: 'ok'; output: unknown }).output))
    .digest('hex');
  const row = headRow(double.rows(), 'expected settle row');
  assert.ok(row.includes(digest));
  assert.ok(row.includes('draft-1'));
  assert.deepEqual(mission.tracker.observations(), []);
});

test('a source erased or missing at settlement refuses the read', async () => {
  for (const [rows, expected] of [
    [
      [{ digest: 'a'.repeat(64), erased: true }],
      { kind: 'recoverable', code: 'content-erased' },
    ],
    [[], { kind: 'failed', code: 'corrupt', effect: 'none' }],
  ] as const) {
    const double = settlementDouble({
      rows: (query) =>
        query.includes('from story_play_content') ? [...rows] : [],
    });
    const mission = await writer(world(), double, draftMounts);
    assert.deepEqual(
      await run(mission, 'read_file', { path: '/drafts/idea.md' }),
      expected,
    );
    assert.equal(double.contentRows(), 0);
  }
});

test('a refusal does not overwrite the committed success of the same call', async () => {
  const double = settlementDouble({ held: { status: 'ok' } });
  const mission = await writer(world({ discloses: false }), double);
  const outcome = await run(mission, 'read_file', { path: '/story/none.md' });
  assert.equal(outcome.kind, 'recoverable');
  assert.deepEqual(double.rows(), []);
});

test('a mutation call records a receiptless row only when it is known to have applied nothing', async () => {
  const stale = (observe: Invocation['observe']): never => {
    observe({ kind: 'known-no-effect', reason: 'StaleFileError' });
    throw new StaleFileError('a.md', new Date(1), new Date(2));
  };
  const lost = (): never => {
    throw new Error('connection lost at commit');
  };
  const cases: [string, Partial<World>, typeof EDIT, string, number][] = [
    [
      'an unmatched edit',
      {},
      { ...EDIT, old_string: 'absent' },
      'recoverable',
      1,
    ],
    ['a stale write', { onWrite: stale }, EDIT, 'recoverable', 1],
    ['an applied edit', {}, EDIT, 'ok', 0],
    ['an unresolved write', { onWrite: lost }, EDIT, 'unknown', 0],
  ];
  for (const [name, over, input, kind, rows] of cases) {
    const double = settlementDouble();
    const mission = await writer(world(over), double);
    await run(mission, 'read_file', READ);
    const before = double.rows().length;
    const outcome = await run(mission, 'edit_file', input);
    assert.equal(outcome.kind, kind, name);
    if (name === 'an unmatched edit') {
      assert.ok(outcome.kind === 'recoverable');
      assert.equal(outcome.code, 'no-change');
      assert.match(outcome.detail ?? '', /not found/i);
      assert.ok((outcome.detail ?? '').length <= 200);
    }
    const added = double.rows().slice(before);
    assert.equal(added.length, rows, name);
    for (const row of added) {
      assert.match(row, /recoverable/, name);
    }
  }
});

test('authority lost at the last fence outranks the refusal being recorded', async () => {
  let lost = false;
  const double = settlementDouble({ denied: () => lost });
  const mission = await writer(world(), double);
  await run(mission, 'read_file', READ);
  const before = double.rows().length;
  lost = true;
  const outcome = await run(mission, 'edit_file', {
    ...EDIT,
    old_string: 'absent',
  });
  assert.deepEqual(outcome, {
    kind: 'denied',
    code: 'authority-denied',
    effect: 'none',
  });
  assert.equal(double.rows().length, before);
});

test('saturated reads, listing and ranked search are recoverable busy, never an empty success', async () => {
  let saturated = true;
  const guard = <T>(value: T): T => {
    if (saturated) {
      throw new CodecBusyError();
    }
    return value;
  };
  const base = parts('opening');
  const drafts: WorkspaceFilesystem = {
    id: 'drafts',
    name: 'drafts',
    provider: 'memory',
    status: 'ready',
    readOnly: true,
    readFile: () => Promise.resolve(guard('kept draft')),
    readdir: () => Promise.resolve(guard([{ name: 'd.md', type: 'file' }])),
    stat: () =>
      Promise.resolve(
        guard({
          name: 'd.md',
          path: '/d.md',
          type: 'file',
          size: 10,
          createdAt: new Date(0),
          modifiedAt: new Date(0),
        }),
      ),
    exists: () => Promise.resolve(true),
    init: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    getInfo: () =>
      Promise.resolve({
        id: 'drafts',
        name: 'drafts',
        provider: 'memory',
        status: 'ready',
      }),
    writeFile: unusedOperation,
    appendFile: unusedOperation,
    deleteFile: unusedOperation,
    copyFile: unusedOperation,
    moveFile: unusedOperation,
    mkdir: unusedOperation,
    rmdir: unusedOperation,
  };
  const mission = await composeWriter({
    ...base,
    readOnlyMounts: () => ({ '/drafts': drafts }),
    research: {
      ...base.research,
      search: () => Promise.resolve(guard({ items: [] })),
    },
  });
  const calls = [
    ['read_file', { path: '/drafts/d.md' }],
    ['list_files', { path: '/drafts' }],
    ['list_files', { path: '/' }],
    ['search_documents', { query: 'alpha' }],
  ] as const;
  for (const [name, input] of calls) {
    assert.deepEqual(
      await run(mission, name, input),
      { kind: 'recoverable', code: 'busy' },
      `${name} ${JSON.stringify(input)}`,
    );
  }
  saturated = false;
  for (const [name, input] of calls) {
    assert.equal((await run(mission, name, input)).kind, 'ok', name);
  }
});
