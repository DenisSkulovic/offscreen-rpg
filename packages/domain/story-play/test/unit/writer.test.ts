import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FileNotFoundError,
  type WorkspaceFilesystem,
} from '@mastra/core/workspace';
import { CONTEXT_CAPS, type TurnPorts } from '@offscreen/agents/turn';
import type { Db } from '@offscreen/document-collections';
import { CodecBusyError } from '@offscreen/text-versioning';
import type { Invocation } from '../../src/effects/effects.js';
import {
  composeWriter,
  runWriterTurn,
  type WriterMission,
  type WriterParts,
} from '../../src/writer/compose.js';
import type { GrepMount } from '../../src/writer/grep.js';
import {
  admitWriterContext,
  WRITER_PURPOSES,
  type WriterPurpose,
} from '../../src/writer/policy.js';
import { proposalSchemaFor } from '../../src/writer/proposal.js';

const encoder = new TextEncoder();

/** A working-area filesystem double that reports served and applied facts like the real provider. */
function memoryArea(
  files: Record<string, string>,
  invocation: Invocation,
): WorkspaceFilesystem {
  const store = new Map(Object.entries(files));
  let clock = 1000;
  const key = (p: string) => p.replace(/^\/+/, '');
  const fs = {
    id: 'mem',
    name: 'mem',
    provider: 'memory',
    status: 'ready',
    readOnly: false,
    async init() {},
    async destroy() {},
    async isReady() {
      return true;
    },
    async getInfo() {
      return { id: 'mem', name: 'mem', provider: 'memory', status: 'ready' };
    },
    async readFile(path: string) {
      const text = store.get(key(path));
      if (text === undefined) throw new FileNotFoundError(path);
      invocation.observe({
        kind: 'served',
        scope: 'working:candidate',
        documentId: 'd1',
        revision: clock,
      });
      return text;
    },
    async writeFile(path: string, content: string) {
      clock += 1;
      store.set(key(path), String(content));
      invocation.observe({ kind: 'known-applied' });
    },
    async stat(path: string) {
      const text = store.get(key(path));
      if (text === undefined) throw new FileNotFoundError(path);
      return {
        name: key(path),
        path,
        type: 'file',
        size: text.length,
        createdAt: new Date(clock),
        modifiedAt: new Date(clock),
      };
    },
    async exists(path: string) {
      return store.has(key(path));
    },
    async readdir() {
      return [];
    },
  };
  return fs as unknown as WorkspaceFilesystem;
}

function parts(
  purpose: WriterPurpose,
  over: Partial<WriterParts['context']> = {},
): WriterParts {
  const atHand = Array.from({ length: 20 }, (_, i) => ({
    path: `/story/chapter-${i}.md`,
    versionId: '00000000-0000-4000-8000-000000000000',
    title: `Chapter ${i}`,
  }));
  let revision = 1000;
  return {
    purpose,
    db: undefined as unknown as Db,
    storyId: 's',
    setId: 'w',
    fence: undefined as never,
    readFence: undefined as never,
    context: {
      profileBody: 'p'.repeat(8 * 1024),
      missionContext: 'The premise.',
      direction: 'd'.repeat(8 * 1024),
      atHand,
      ...over,
    },
    filesystemFor: (area, invocation) =>
      memoryArea(area === 'candidate' ? { 'a.md': 'alpha beta\ngamma' } : {}, {
        ...invocation,
        observe: (o) => {
          if (o.kind === 'served') revision = o.revision;
          if (o.kind === 'known-applied') revision += 1;
          invocation.observe(o);
        },
      }),
    readOnlyMounts: {},
    grepMounts: (): GrepMount[] => [
      {
        prefix: '/story',
        run: async () => ({
          matches: [{ path: 'a.md', line: 1, column: 7, text: 'alpha beta' }],
          incomplete: null,
        }),
      },
      {
        prefix: '/scratch',
        run: async () => ({ matches: [], incomplete: null }),
      },
    ],
    research: {
      search: async () => ({ kind: 'ok', items: [] }),
      history: async () => ({ kind: 'ok', versions: [] }),
    },
    seal: async (_proposal, _signal, observe, effectKey) => {
      observe({ kind: 'known-applied', receiptRef: effectKey });
      return { sealed: 'sealed-ref' };
    },
    resolveDocument: async (path) =>
      path === '/story/a.md'
        ? { scope: 'working:candidate', documentId: 'd1', revision }
        : undefined,
  };
}

const call = (
  id: string,
  toolName: string,
  input: Record<string, unknown>,
) => ({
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
});

function scripted(
  mission: WriterMission,
  generate: ReturnType<typeof proposals>[],
) {
  const log: { name: string; kind: string }[] = [];
  let step = 0;
  const ports: TurnPorts = {
    async generateStep() {
      const entry = generate[step++];
      if (entry === undefined) throw new Error('unscripted generateStep');
      return entry as never;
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
    taskId: 't',
    runId: 'r',
    turnId: 'u',
    deadlineAt: Date.now() + 60_000,
  });
  assert.deepEqual(log, [
    { name: 'read_file', kind: 'ok' },
    { name: 'grep', kind: 'ok' },
    { name: 'edit_file', kind: 'ok' },
    { name: 'submit_proposal', kind: 'ok' },
  ]);
  assert.equal(outcome.status, 'completed', JSON.stringify(outcome));
  // The edit passed read-before-write only because the read's served revision was observed.
});

test('saturated reads, listing and ranked search are recoverable busy, never an empty success', async () => {
  let saturated = true;
  const guard = <T>(value: T): T => {
    if (saturated) throw new CodecBusyError();
    return value;
  };
  const base = parts('opening');
  const drafts = {
    id: 'drafts',
    name: 'drafts',
    provider: 'memory',
    status: 'ready',
    readOnly: true,
    readFile: async () => guard('kept draft'),
    readdir: async () => guard([{ name: 'd.md', type: 'file' }]),
    stat: async () =>
      guard({
        name: 'd.md',
        path: '/d.md',
        type: 'file',
        size: 10,
        createdAt: new Date(0),
        modifiedAt: new Date(0),
      }),
    exists: async () => true,
  } as unknown as WorkspaceFilesystem;
  const mission = await composeWriter({
    ...base,
    readOnlyMounts: { '/drafts': drafts },
    research: {
      ...base.research,
      search: async () => guard({ kind: 'ok' as const, items: [] }),
    },
  });
  const invoke = (name: string, input: Record<string, unknown>) =>
    mission.bindings.invoke(name, input, {
      effectKey: `busy-${name}`,
      signal: new AbortController().signal,
    });
  const calls = [
    ['read_file', { path: '/drafts/d.md' }],
    ['list_files', { path: '/drafts' }],
    ['list_files', { path: '/' }],
    ['search_documents', { query: 'alpha' }],
  ] as const;
  for (const [name, input] of calls)
    assert.deepEqual(
      (await invoke(name, input)).outcome,
      { kind: 'recoverable', code: 'busy' },
      `${name} ${JSON.stringify(input)}`,
    );
  saturated = false;
  for (const [name, input] of calls)
    assert.equal((await invoke(name, input)).outcome.kind, 'ok', name);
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

test('the real manifest has the writer tools and none of the retired or unsafe ones', async () => {
  for (const purpose of WRITER_PURPOSES) {
    const { manifest } = await composeWriter(parts(purpose));
    const names = manifest.tools.map((t) => t.name);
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
    ])
      assert.equal(names.includes(absent), false, absent);
    assert.deepEqual(manifest.terminal, { tool: 'submit_proposal' });
    // One grep, and it is the Story Play tool (its schema has `contextLines`).
    assert.equal(names.filter((n) => n === 'grep').length, 1);
  }
});

test('an initialization proposal has no passage; an opening has one', () => {
  const init = JSON.stringify(
    (
      proposalSchemaFor('initialization') as unknown as {
        toJSONSchema(): unknown;
      }
    ).toJSONSchema?.() ??
      Object.keys(proposalSchemaFor('initialization').shape),
  );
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
    const { manifest, definition } = mission;
    const descriptorBytes = manifest.tools.reduce((n, t) => n + t.bytes, 0);
    const instructionsBytes = encoder.encode(definition.instructions).length;
    const admit = (instructions: string) =>
      admitWriterContext({
        manifest,
        instructions,
        mission: mission.mission,
        direction: mission.direction,
      });
    assert.equal(admit(definition.instructions).ok, true);
    const room =
      CONTEXT_CAPS.instructionsBytes - descriptorBytes - instructionsBytes;
    assert.ok(room > 0, `no headroom: ${room}`);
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
        manifest,
        instructions: definition.instructions,
        mission: mission.mission,
        direction: 'd'.repeat(CONTEXT_CAPS.missionInputBytes),
      }),
      { ok: false, code: 'text-too-large' },
    );
  });
}
