import assert from 'node:assert/strict';
import { fenceOf, unusedFence } from '../../fixtures/fences.js';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AuthorityDenied } from '@offscreen/stories';
import { CodecBusyError } from '@offscreen/text-versioning';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  refuseRead,
  settleRead,
} from '../../../src/legacy/writing/tool-effects/settle-read.js';
import { settlementDouble } from '../../fixtures/settlement.js';
import { bindResearchTools } from '../../../src/legacy/writing/tools/research.js';
import { createSettledSearch } from '../../../src/legacy/writing/retrieval/search.js';
import { selectChanges } from '../../../src/legacy/workspace/capture.js';
import {
  classifyChange,
  type Change,
} from '../../../src/legacy/workspace/changes.js';
import { occupiesBasePath } from '../../../src/legacy/workspace/discard.js';
import {
  GrepRefusal,
  grepSnapshot,
  mergeHits,
  statementCanceller,
  workingGrepMount,
} from '../../../src/legacy/writing/retrieval/grep.js';
import { splitMountPath } from '../../../src/legacy/workspace/move.js';
import {
  bindWorkingTools,
  type WorkingToolHost,
} from '../../../src/legacy/writing/tools/workspace.js';
import { headRow } from '../../fixtures/rows.js';

const context = () => ({
  effectKey: 'k1',
  signal: new AbortController().signal,
});

function host(moves: string[]): WorkingToolHost {
  return {
    db: scriptedDatabase(() => []).db,
    storyId: 's',
    setId: 'w',
    fence: unusedFence,
    readFence: unusedFence,
    filesystemFor: (area, invocation) => ({
      moveFile: (from: string, to: string) => {
        moves.push(`${area}:${from}->${to}`);
        invocation.observe({ kind: 'known-applied' });
        return Promise.resolve();
      },
    }),
    grep: () => Promise.resolve({ matches: [], incomplete: 'deadline' }),
  };
}

const tool = (moves: string[], name: string) => {
  const found = bindWorkingTools(host(moves)).find((t) => t.name === name);
  assert.ok(found, `expected tool ${name}`);
  return found;
};

test('move_file: a move across areas is refused before any provider call', async () => {
  const moves: string[] = [];
  const double = settlementDouble();
  const moveTool = bindWorkingTools({
    ...host(moves),
    db: double.effect.db,
    fence: double.effect.fence,
  }).find((t) => t.name === 'move_file');
  assert.ok(moveTool, 'expected move_file tool');
  const result = await moveTool.invoke(
    { from: '/story/a.md', to: '/scratch/a.md' },
    context(),
  );
  assert.equal(double.rows().length, 1);
  assert.match(headRow(double.rows(), 'expected effect row'), /recoverable/);
  assert.deepEqual(result.outcome, {
    kind: 'recoverable',
    code: 'cross-area-move',
  });
  assert.deepEqual(result.disposition, { kind: 'known-no-effect' });
  assert.deepEqual(moves, []);
});

test('move_file: inside one area the owning provider moves the file', async () => {
  const moves: string[] = [];
  const result = await tool(moves, 'move_file').invoke(
    { from: '/story/a.md', to: '/story/b/c.md' },
    context(),
  );
  assert.equal(result.outcome.kind, 'ok');
  assert.deepEqual(moves, ['candidate:a.md->b/c.md']);
});

test('the grep tool surfaces an incomplete scan as structured data', async () => {
  const result = await tool([], 'grep').invoke({ pattern: 'a' }, context());
  assert.deepEqual(result.outcome, {
    kind: 'ok',
    output: { matches: [], incomplete: 'deadline' },
  });
  const strict = await tool([], 'grep').invoke(
    { pattern: 'a', extra: 1 },
    context(),
  );
  assert.equal(strict.outcome.kind, 'recoverable');
});

test('mount paths', () => {
  assert.deepEqual(splitMountPath('/story/a/b.md'), {
    area: 'candidate',
    rest: 'a/b.md',
  });
  assert.deepEqual(splitMountPath('/scratch'), { area: 'scratch', rest: '' });
  assert.equal(splitMountPath('/skills/x'), undefined);
  assert.equal(splitMountPath('story/a'), undefined);
});

test('discard: a base path occupied by another live document is path_occupied', () => {
  assert.equal(occupiesBasePath(['a.md', 'z.md'], 'a.md'), true);
  assert.equal(occupiesBasePath(['dir'], 'dir/a.md'), true); // an ancestor file
  assert.equal(occupiesBasePath(['dir/x.md'], 'dir'), true); // a directory in the way
  assert.equal(occupiesBasePath(['b.md'], 'a.md'), false);
});

test('change classification against the base version', () => {
  const base = { area: 'candidate', basePath: 'a.md', baseSha: 'h1' };
  const live = { ...base, state: 'live', path: 'a.md' };
  assert.equal(classifyChange({ ...live, digest: 'h2' }), 'modified');
  assert.equal(classifyChange({ ...live, digest: 'h1' }), undefined);
  assert.equal(
    classifyChange({ ...live, path: 'b.md', digest: 'h1' }),
    'moved',
  );
  assert.equal(
    classifyChange({ ...live, basePath: null, baseSha: null, digest: 'x' }),
    'added',
  );
  assert.equal(
    classifyChange({ ...live, state: 'removed', digest: null }),
    'removed',
  );
  assert.equal(
    classifyChange({ ...live, state: 'discarded', digest: null }),
    undefined,
  );
  assert.equal(
    classifyChange({
      ...live,
      area: 'scratch',
      basePath: null,
      baseSha: null,
      digest: 'x',
    }),
    'scratch',
  );
});

const change = (over: Partial<Change>): Change => ({
  kind: 'added',
  documentId: 'd',
  path: 'p.md',
  basePath: null,
  baseVersionId: null,
  bodySha256: 'h',
  revision: 1,
  ...over,
});

test('captureSelected: reused base path selects both the new document and the removal', () => {
  const changes = [
    change({
      kind: 'removed',
      documentId: 'old',
      path: null,
      basePath: 'a.md',
      baseVersionId: 'v',
      bodySha256: null,
    }),
    change({ kind: 'added', documentId: 'new', path: 'a.md' }),
  ];
  const picked = selectChanges(changes, [
    { path: '/story/a.md' },
    { removed: 'a.md' },
  ]);
  assert.deepEqual(
    picked.map((c) => [c.documentId, c.kind]),
    [
      ['new', 'added'],
      ['old', 'removed'],
    ],
  );
});

test('captureSelected refusals: no change, scratch, duplicate, not removed', () => {
  const changes = [
    change({
      kind: 'moved',
      documentId: 'm',
      path: 'n.md',
      basePath: 'o.md',
      baseVersionId: 'v',
    }),
    change({ kind: 'scratch', documentId: 's', path: 'draft.md' }),
  ];
  const code = (sel: Parameters<typeof selectChanges>[1]) => {
    try {
      selectChanges(changes, sel);
    } catch (e) {
      return e instanceof Error && 'code' in e ? e.code : undefined;
    }
    return 'none';
  };
  assert.equal(code([{ path: 'missing.md' }]), 'no-change');
  assert.equal(code([{ path: '/scratch/draft.md' }]), 'scratch-path');
  assert.equal(
    code([{ path: 'n.md' }, { path: '/story/n.md' }]),
    'duplicate-document',
  );
  assert.equal(code([{ removed: 'o.md' }]), 'not-removed');
  assert.equal(selectChanges(changes, [{ path: 'n.md' }])[0]?.kind, 'moved');
});

test('mergeHits orders by path before the limit and reports truncation', () => {
  const hit = (path: string, n: number) => ({
    path,
    source: { scope: 'working:candidate', document_id: path, revision: 0 },
    matches: Array.from({ length: n }, (_, i) => ({
      line: i + 1,
      column: 0,
      text: 'x',
    })),
  });
  const merged = mergeHits([hit('b.md', 2), hit('a.md', 2)], 3);
  assert.deepEqual(
    merged.matches.map((m) => `${m.path}:${String(m.line)}`),
    ['a.md:1', 'a.md:2', 'b.md:1'],
  );
  assert.equal(merged.truncated, true);
  assert.equal(mergeHits([hit('a.md', 1)], 3).truncated, false);
  assert.equal(mergeHits([hit('a.md', 3)], 5, 40).truncated, true);
});

test('grepSnapshot refuses an invalid or over-long pattern before any permit or query, recording a recoverable row', async () => {
  const { db, statements: driven } = scriptedDatabase(() => []);
  let fences = 0;
  const base = {
    db,
    storyId: 's',
    userId: 'u',
    attemptId: 'a',
    executorRef: 'e',
    fence: (tx: Tx) => {
      fences += 1;
      return fenceOf()(tx);
    },
    invocation: {
      effectKey: 'k',
      intentSha256: 'i',
      toolName: 'grep',
      toolVersion: 'v',
      observe: () => undefined,
    },
    signal: new AbortController().signal,
  };
  const mount = workingGrepMount({
    prefix: '',
    storyId: 's',
    attemptId: 'a',
    setId: 'w',
    area: 'candidate',
  });
  const request = {
    path: '',
    caseSensitive: true,
    contextLines: 0,
    maxResults: 10,
  };
  for (const pattern of ['(', 'a'.repeat(1001)]) {
    await assert.rejects(
      grepSnapshot(base, [mount], { ...request, pattern }),
      GrepRefusal,
    );
  }
  // Only the effect transaction ran: lock, fence, one effect insert per refusal; no page query or set_config.
  const statements = driven.map((s) => `${s.text} ${JSON.stringify(s.values)}`);
  assert.equal(driven.filter((s) => s.text === 'begin').length, 2);
  assert.equal(fences, 2);
  assert.equal(
    statements.filter((q) => q.includes('insert into story_play_tool_effect'))
      .length,
    2,
  );
  assert.equal(
    statements.some((q) => q.includes('set_config') || q.includes('working_')),
    false,
  );
  assert.ok(statements.some((q) => q.includes('recoverable')));
});

test('statementCanceller cancels only a statement in flight, and settle awaits the cancel', async () => {
  let cancels = 0;
  let cancelDone = false;
  const cancelBackend = async () => {
    cancels += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    cancelDone = true;
  };

  // Abort during an in-flight statement: one cancel, awaited by settle().
  const inFlight = new AbortController();
  const a = statementCanceller(cancelBackend, inFlight.signal);
  const running = a.track(
    () => new Promise((resolve) => setTimeout(resolve, 5)),
  );
  inFlight.abort();
  await running;
  await a.settle();
  assert.equal(cancels, 1);
  assert.equal(cancelDone, true);

  // Abort while idle: none.
  const idle = new AbortController();
  const b = statementCanceller(cancelBackend, idle.signal);
  await b.track(() => Promise.resolve());
  idle.abort();
  await b.settle();
  assert.equal(cancels, 1);

  // Abort after settle: none.
  const late = new AbortController();
  const c = statementCanceller(cancelBackend, late.signal);
  await c.settle();
  late.abort();
  assert.equal(cancels, 1);
});

const projection = { schema: z.object({ text: z.string() }), maxBytes: 64 };
const readOf = (output: unknown) => ({
  output,
  served: [{ scope: 'working:candidate', document_id: 'doc-1', revision: 3 }],
  sources: [],
});

test('settleRead stores the result and records its digest and observations in one row', async () => {
  const double = settlementDouble();
  const output = await settleRead(
    double.effect,
    projection,
    readOf({ text: 'x' }),
    { text: '' },
  );
  assert.deepEqual(output, { text: 'x' });
  assert.equal(double.contentRows(), 1);
  assert.equal(double.rows().length, 1);
  const digest = createHash('sha256').update('{"text":"x"}').digest('hex');
  const row = headRow(double.rows(), 'expected settle row');
  assert.ok(row.includes(digest));
  assert.ok(row.includes('doc-1'));
});

test('settleRead records no served evidence for an oversized or invalid result', async () => {
  for (const output of [{ text: 'x'.repeat(100) }, { text: 1 }]) {
    const double = settlementDouble();
    await assert.rejects(
      settleRead(double.effect, projection, readOf(output), { text: '' }),
      { name: 'LocalToolRefusal', code: 'projection-failed' },
    );
    assert.equal(double.contentRows(), 0);
    assert.equal(double.rows().length, 1);
    const failedRow = headRow(double.rows(), 'expected failed row');
    assert.ok(failedRow.includes('failed'));
    assert.equal(failedRow.includes('doc-1'), false);
  }
});

test('an aborted read serves nothing', async () => {
  const double = settlementDouble();
  const controller = new AbortController();
  controller.abort();
  const output = await settleRead(
    { ...double.effect, signal: controller.signal },
    projection,
    readOf({ text: 'x' }),
    { text: 'aborted' },
  );
  assert.deepEqual(output, { text: 'aborted' });
  assert.equal(double.contentRows(), 0);
  assert.equal(double.rows().length, 1);
  const abortedRow = headRow(double.rows(), 'expected aborted row');
  assert.ok(abortedRow.includes('recoverable'));
  assert.equal(abortedRow.includes('doc-1'), false);
});

test('a late-aborted read records recoverable unserved evidence after content insertion', async () => {
  const controller = new AbortController();
  const double = settlementDouble({
    rows: (query) => {
      if (query.includes('base_class')) {
        controller.abort();
      }
      return [];
    },
  });
  const output = await settleRead(
    { ...double.effect, signal: controller.signal },
    projection,
    readOf({ text: 'x' }),
    { text: 'aborted' },
  );
  assert.deepEqual(output, { text: 'aborted' });
  assert.equal(double.contentRows(), 1);
  assert.equal(double.transactions(), 2);
  assert.equal(double.rows().length, 1);
  const lateRow = headRow(double.rows(), 'expected late-abort row');
  assert.ok(lateRow.includes('recoverable'));
  assert.equal(lateRow.includes('doc-1'), false);
  const digest = createHash('sha256').update('{"text":"x"}').digest('hex');
  assert.equal(lateRow.includes(digest), false);
});

test('late abort with lost authority at recovery records nothing', async () => {
  const controller = new AbortController();
  let fenceCalls = 0;
  const double = settlementDouble({
    denied: () => ++fenceCalls >= 2,
    rows: (query) => {
      if (query.includes('base_class')) {
        controller.abort();
      }
      return [];
    },
  });
  await assert.rejects(
    settleRead(
      { ...double.effect, signal: controller.signal },
      projection,
      readOf({ text: 'x' }),
      { text: 'aborted' },
    ),
    AuthorityDenied,
  );
  assert.equal(double.contentRows(), 1);
  assert.deepEqual(double.rows(), []);
});

test('an uncertain commit is not retried or overwritten', async () => {
  const lost = new Error('connection lost at commit');
  const double = settlementDouble({ commit: lost });
  await assert.rejects(
    settleRead(double.effect, projection, readOf({ text: 'x' }), { text: '' }),
    (error) => error instanceof Error && error.cause === lost,
  );
  assert.equal(double.transactions(), 1);
});

test('an uncertain commit with the abort message is not treated as an aborted read', async () => {
  const lost = new Error('read aborted before settlement');
  const double = settlementDouble({ commit: lost });
  await assert.rejects(
    settleRead(double.effect, projection, readOf({ text: 'x' }), { text: '' }),
    (error) => error instanceof Error && error.cause === lost,
  );
  assert.equal(double.transactions(), 1);
});

test('lost authority wins over a recoverable refusal and writes no row', async () => {
  const double = settlementDouble({ denied: true });
  await assert.rejects(
    refuseRead(double.effect, new CodecBusyError()),
    AuthorityDenied,
  );
  assert.deepEqual(double.rows(), []);
});

test('search_documents classifies a busy codec as recoverable and a denial as denied', async () => {
  for (const [error, outcome] of [
    [new CodecBusyError(), { kind: 'recoverable', code: 'busy' }],
    [
      new AuthorityDenied(),
      { kind: 'denied', code: 'authority-denied', effect: 'none' },
    ],
  ] as const) {
    const double = settlementDouble();
    // The rows the snapshot's authority checks read, so the error below is what fails it.
    const { db, statements } = scriptedDatabase((statement) => {
      if (statement.text.includes('from "story_member"')) {
        return [{ id: 'm', can_admin: false, can_read: true, can_play: true }];
      }
      if (statement.text.includes('from "story_play_attempt"')) {
        return [
          { status: 'running', executor_ref: 'e', erasure_pending_at: null },
        ];
      }
      if (statement.text.includes('from "working_set"')) {
        return [{ attempt_id: 'a', status: 'open' }];
      }
      return [];
    });
    const [search] = bindResearchTools({
      search: createSettledSearch({
        db,
        edition: { collectionId: 'c', edition: 1 },
        identity: {
          storyId: '00000000-0000-4000-8000-000000000001',
          userId: '00000000-0000-4000-8000-000000000002',
          attemptId: 'a',
          executorRef: 'e',
        },
        setId: 'w',
        // The error is raised inside the snapshot transaction, as the codec raises it.
        maskedIds: () => Promise.reject(error),
        fence: double.effect.fence,
      }),
      history: () => Promise.resolve({ kind: 'ok', versions: [] }),
    });
    assert.ok(search, 'expected search tool');
    const result = await search.invoke({ query: 'apple' }, context());
    assert.deepEqual(result.outcome, outcome);
    assert.equal(
      statements.filter((s) =>
        s.text.includes('insert into story_play_tool_effect'),
      ).length,
      1,
    );
  }
});

test('mergeHits bounds the whole serialized result, separators and envelope included', () => {
  const hit = {
    path: '/reference/lore/a.md',
    source: { scope: 'adoption:c@1', document_id: 'd', revision: 1 },
    matches: Array.from({ length: 20 }, (_, i) => ({
      line: i + 1,
      column: 0,
      text: 'x'.repeat(10),
      before: ['y'],
    })),
  };
  const merged = mergeHits([hit], 100, 500);
  assert.equal(merged.truncated, true);
  assert.ok(merged.matches.length > 0);
  assert.ok(
    Buffer.byteLength(
      JSON.stringify({
        matches: merged.matches,
        incomplete: 'result-limit',
      }),
    ) <= 500,
  );
});

test('a settled or foreign effect key is held: no result, observation or row replaces it', async () => {
  const held = [
    { status: 'ok' },
    { status: 'recoverable', input_digest: 'other' },
    { status: 'invoked', tool_name: 'other' },
    { status: 'failed' },
    { status: 'not_invoked' },
  ];
  for (const row of held) {
    const double = settlementDouble({ held: row });
    await assert.rejects(
      settleRead(double.effect, projection, readOf({ text: 'new' }), {
        text: '',
      }),
      { name: 'EffectHeldError' },
    );
    assert.equal(double.contentRows(), 0, JSON.stringify(row));
    assert.deepEqual(double.rows(), []);
    await assert.rejects(
      refuseRead(double.effect, new CodecBusyError()),
      CodecBusyError,
    );
    assert.deepEqual(double.rows(), []);
  }
});

test('the same call settles after a reservation or a recoverable refusal', async () => {
  for (const status of ['reserved', 'invoked', 'recoverable']) {
    const double = settlementDouble({ held: { status } });
    await settleRead(double.effect, projection, readOf({ text: 'x' }), {
      text: '',
    });
    assert.equal(double.rows().length, 1, status);
    assert.equal(double.contentRows(), 1, status);
  }
});

test('a saturated grep is recoverable busy, not an empty result; a retry succeeds', async () => {
  let failure: Error | undefined = new CodecBusyError();
  const grep = bindWorkingTools({
    ...host([]),
    grep: () => {
      if (failure !== undefined) {
        throw failure;
      }
      return Promise.resolve({ matches: [], incomplete: null });
    },
  }).find((t) => t.name === 'grep');
  assert.ok(grep, 'expected grep tool');
  const invoke = () => grep.invoke({ pattern: 'a' }, context());
  assert.deepEqual((await invoke()).outcome, {
    kind: 'recoverable',
    code: 'busy',
  });
  failure = new AuthorityDenied();
  assert.equal((await invoke()).outcome.kind, 'denied');
  failure = undefined;
  assert.equal((await invoke()).outcome.kind, 'ok');
});
