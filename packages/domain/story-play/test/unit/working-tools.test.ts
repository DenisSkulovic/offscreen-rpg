import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WorkspaceFilesystem } from '@mastra/core/workspace';
import type { Db } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';
import {
  selectChanges,
  type CaptureRefusal,
} from '../../src/working/capture.js';
import { classifyChange, type Change } from '../../src/working/changes.js';
import { occupiesBasePath } from '../../src/working/discard.js';
import {
  GrepRefusal,
  mergeHits,
  overlayGrep,
  statementCanceller,
} from '../../src/working/grep.js';
import { splitMountPath } from '../../src/working/move.js';
import { ContentBusyRefusal } from '../../src/working/filesystem.js';
import {
  bindWorkingTools,
  refusalOf,
  type WorkingToolHost,
} from '../../src/working/tools.js';

const context = () => ({
  effectKey: 'k1',
  signal: new AbortController().signal,
});

function host(moves: string[]): WorkingToolHost {
  return {
    db: undefined as unknown as Db,
    storyId: 's',
    setId: 'w',
    fence: undefined as never,
    readFence: undefined as never,
    filesystemFor: (area, invocation) =>
      ({
        moveFile: async (from: string, to: string) => {
          moves.push(`${area}:${from}->${to}`);
          invocation.observe({ kind: 'known-applied' });
        },
      }) as unknown as WorkspaceFilesystem,
    grep: async () => ({ matches: [], incomplete: 'deadline' }),
  };
}

const tool = (moves: string[], name: string) =>
  bindWorkingTools(host(moves)).find((t) => t.name === name)!;

test('move_file: a move across areas is refused before any provider call', async () => {
  const moves: string[] = [];
  const result = await tool(moves, 'move_file').invoke(
    { from: '/story/a.md', to: '/scratch/a.md' },
    context(),
  );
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

test('a saturated grep is recoverable busy, not an empty result; a retry succeeds', async () => {
  let failure: Error | undefined = new CodecBusyError();
  const grep = bindWorkingTools({
    ...host([]),
    grep: async () => {
      if (failure !== undefined) throw failure;
      return { matches: [], incomplete: null };
    },
  }).find((t) => t.name === 'grep')!;
  const run = () => grep.invoke({ pattern: 'a' }, context());
  const busy = await run();
  assert.deepEqual(busy.outcome, { kind: 'recoverable', code: 'busy' });
  // A read that reported no fact: no applied effect is claimed either way.
  assert.deepEqual(busy.disposition, { kind: 'none-observed' });

  failure = new CorruptContentError('digest mismatch');
  const corrupt = await run();
  assert.equal(corrupt.outcome.kind, 'failed');
  assert.notEqual((corrupt.outcome as { code: string }).code, 'busy');

  failure = new AuthorityDenied();
  assert.equal((await run()).outcome.kind, 'denied');

  failure = undefined;
  assert.equal((await run()).outcome.kind, 'ok');
});

test('refusalOf: codec saturation and the working filesystem refusal are both recoverable busy', () => {
  for (const error of [new CodecBusyError(), new ContentBusyRefusal('a.md')]) {
    const refusal = refusalOf(error);
    assert.equal(refusal?.refusal, 'recoverable');
    assert.equal(refusal?.code, 'busy');
  }
  assert.equal(refusalOf(new Error('anything else')), undefined);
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
      return (e as CaptureRefusal).code;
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
    documentId: path,
    revision: 0,
    matches: Array.from({ length: n }, (_, i) => ({
      line: i + 1,
      column: 0,
      text: 'x',
    })),
  });
  const merged = mergeHits([hit('b.md', 2), hit('a.md', 2)], 3);
  assert.deepEqual(
    merged.matches.map((m) => `${m.path}:${m.line}`),
    ['a.md:1', 'a.md:2', 'b.md:1'],
  );
  assert.equal(merged.truncated, true);
  assert.equal(mergeHits([hit('a.md', 1)], 3).truncated, false);
  assert.equal(mergeHits([hit('a.md', 3)], 5, 40).truncated, true);
});

test('overlayGrep refuses an invalid or over-long pattern before any permit or query, recording a recoverable row', async () => {
  const statements: string[] = [];
  const tx = {
    execute: (query: unknown) => {
      statements.push(JSON.stringify(query));
      return Promise.resolve({ rows: [] });
    },
  };
  let fences = 0;
  let transactions = 0;
  const base = {
    db: {
      transaction: (run: (t: unknown) => Promise<unknown>) => {
        transactions += 1;
        return run(tx);
      },
    } as unknown as Db,
    storyId: 's',
    userId: 'u',
    attemptId: 'a',
    executorRef: 'e',
    setId: 'w',
    area: 'candidate' as const,
    fence: (() => {
      fences += 1;
      return Promise.resolve({ attemptId: 'a' });
    }) as never,
    invocation: {
      effectKey: 'k',
      intentSha256: 'i',
      toolName: 'grep',
      toolVersion: 'v',
      observe: () => undefined,
    },
    signal: new AbortController().signal,
  };
  const request = {
    path: '',
    caseSensitive: true,
    contextLines: 0,
    maxResults: 10,
  };
  for (const pattern of ['(', 'a'.repeat(1001)]) {
    await assert.rejects(
      overlayGrep(base, { ...request, pattern }),
      GrepRefusal,
    );
  }
  // Only the effect transaction ran: lock, fence, one effect insert per refusal; no page query or set_config.
  assert.equal(transactions, 2);
  assert.equal(fences, 2);
  assert.equal(
    statements.filter((q) => q.includes('story_play_tool_effect')).length,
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
