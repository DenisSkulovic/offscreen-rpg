import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db, Tx } from '@offscreen/document-collections';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';
import { checkDraftCapacity } from '../../src/drafts/capacity.js';
import { proposalSchemaFor, type Proposal } from '../../src/writer/proposal.js';
import {
  proposalSelections,
  refusePublishedPassages,
  SealRefusal,
  sealedDigestOf,
  sealProposal,
  validateDraftCapacity,
  validateDraftLists,
  validateDraftPaths,
  validateSealContext,
  validateShape,
} from '../../src/writer/seal.js';
import { CaptureRefusal, selectChanges } from '../../src/working/capture.js';
import type { Change } from '../../src/working/changes.js';
import { isRolledBackConflict } from '../../src/working/receipts.js';
import {
  MoveRefusal,
  refuseIfPublishedPassage,
} from '../../src/working/move.js';

const change = (over: Partial<Change> & { documentId: string }): Change => ({
  kind: 'added',
  path: 'a.md',
  basePath: null,
  baseVersionId: null,
  bodySha256: 'f'.repeat(64),
  revision: 1,
  ...over,
});
const intentions = [{ label: 'Go', intent: 'Go on' }];
const base = { changes: [], privateRetain: [], releaseDrafts: [] };
const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
};

test('an initialization proposal with a passage is refused, by schema and by seal', () => {
  const schema = proposalSchemaFor('initialization');
  assert.equal(
    schema.safeParse({ ...base, passage: { kind: 'direct', text: 'x' } })
      .success,
    false,
  );
  const withPassage = {
    ...base,
    passage: { kind: 'direct', text: 'x' },
  } as unknown as Proposal;
  assert.equal(
    code(() => validateShape('initialization', withPassage)),
    'passage-not-allowed',
  );
});

test('an opening without intentions is refused, by schema and by seal', () => {
  const input = { ...base, passage: { kind: 'direct', text: 'x' } };
  assert.equal(proposalSchemaFor('opening').safeParse(input).success, false);
  assert.equal(
    proposalSchemaFor('opening').safeParse({
      ...input,
      offeredIntentions: [],
    }).success,
    false,
  );
  assert.equal(
    code(() => validateShape('opening', input as unknown as Proposal)),
    'intentions-required',
  );
  validateShape('opening', {
    ...input,
    offeredIntentions: intentions,
  } as unknown as Proposal);
});

test('a duplicate document_id is refused: the same path twice, or the passage file also selected', () => {
  const changes = [change({ documentId: 'd1', path: 'a.md' })];
  const twice = proposalSelections({
    ...base,
    changes: [{ path: '/story/a.md' }, { path: '/story/a.md' }],
  } as unknown as Proposal);
  assert.equal(
    code(() => selectChanges(changes, twice.selections)),
    'duplicate-document',
  );
  const passageAlso = proposalSelections({
    ...base,
    changes: [{ path: '/story/a.md' }],
    passage: { kind: 'selected-file', path: '/story/a.md' },
    offeredIntentions: intentions,
  } as unknown as Proposal);
  assert.equal(passageAlso.passageSelected, true);
  assert.equal(
    code(() => selectChanges(changes, passageAlso.selections)),
    'duplicate-document',
  );
});

test('a passage outside the candidate area is refused', () => {
  for (const path of ['/scratch/p.md', '/reference/x/p.md', 'p.md'])
    assert.equal(
      code(() =>
        proposalSelections({
          ...base,
          passage: { kind: 'selected-file', path },
          offeredIntentions: intentions,
        } as unknown as Proposal),
      ),
      'passage-outside-candidate',
    );
});

test('{removed} naming a document that is not removed is refused', () => {
  const changes = [
    change({ documentId: 'd1', kind: 'modified', basePath: 'a.md' }),
    change({
      documentId: 'd2',
      kind: 'removed',
      path: null,
      basePath: 'gone.md',
      bodySha256: null,
    }),
  ];
  const ok = proposalSelections({
    ...base,
    changes: [{ removed: '/story/gone.md' }],
  } as unknown as Proposal);
  assert.equal(selectChanges(changes, ok.selections)[0]?.documentId, 'd2');
  const notRemoved = proposalSelections({
    ...base,
    changes: [{ removed: '/story/a.md' }],
  } as unknown as Proposal);
  assert.equal(
    code(() => selectChanges(changes, notRemoved.selections)),
    'not-removed',
  );
});

test('a scratch path is refused as a change', () => {
  for (const entry of [
    { path: '/scratch/idea.md' },
    { removed: '/scratch/x' },
  ]) {
    const error = (() => {
      try {
        proposalSelections({
          ...base,
          changes: [entry],
        } as unknown as Proposal);
      } catch (e) {
        return e;
      }
    })();
    assert.ok(error instanceof CaptureRefusal);
    assert.equal(error.code, 'scratch-path');
  }
});

test('an earlier passage is refused at seal', () => {
  const captured = selectChanges(
    [change({ documentId: 'd1' }), change({ documentId: 'd2', path: 'b.md' })],
    [{ path: 'a.md' }, { path: 'b.md' }],
  );
  refusePublishedPassages(captured, new Set(['other']));
  assert.throws(
    () => refusePublishedPassages(captured, new Set(['d2'])),
    (e: unknown) => e instanceof SealRefusal && e.code === 'published-passage',
  );
});

test('an earlier passage is refused at the provider guard, and a non-passage is not', async () => {
  const txFor = (rows: { document_id: string }[]) =>
    ({ execute: async () => ({ rows }) }) as unknown as Tx;
  await assert.rejects(
    refuseIfPublishedPassage(
      txFor([{ document_id: 'd1' }]),
      's',
      'd1',
      '/a.md',
    ),
    (e: unknown) => e instanceof MoveRefusal && e.code === 'published-passage',
  );
  await refuseIfPublishedPassage(txFor([]), 's', 'd1', '/a.md');
});

test('draft lists and capacity', () => {
  assert.equal(
    code(() => validateDraftLists(['a', 'a'], [])),
    'duplicate-retain',
  );
  assert.equal(
    code(() => validateDraftLists([], ['x', 'x'])),
    'duplicate-release',
  );
  const active = Array.from({ length: 32 }, (_, i) => ({
    id: `d${i}`,
    byteLength: 10,
  }));
  assert.equal(
    checkDraftCapacity({ active, release: [], retainBytes: [1] }),
    'draft-count',
  );
  assert.equal(
    checkDraftCapacity({ active, release: ['d0'], retainBytes: [1] }),
    undefined,
  );
  assert.equal(
    checkDraftCapacity({
      active: [],
      release: [],
      retainBytes: [8 * 1024 * 1024 + 1],
    }),
    'draft-bytes',
  );
  assert.equal(
    code(() => validateDraftCapacity(active, ['nope'], [])),
    'unknown-draft',
  );
});

test('the sealed digest is deterministic and binds every sealed field', () => {
  const sealed = {
    purpose: 'opening' as const,
    baseEdition: 3,
    changes: [],
    passage: null,
    offeredIntentions: intentions,
    privateRetain: [],
    releaseDrafts: [],
  };
  const id = { storyId: 's', attemptId: 'a' };
  const digest = sealedDigestOf(id, sealed);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(sealedDigestOf(id, { ...sealed }), digest);
  assert.notEqual(sealedDigestOf(id, { ...sealed, baseEdition: 4 }), digest);
  assert.notEqual(sealedDigestOf({ ...id, attemptId: 'b' }, sealed), digest);
});

test('retaining an active draft path is refused unless the proposal releases it', () => {
  const active = [{ id: 'd1', path: '/candidate/a.md' }];
  assert.equal(
    code(() => validateDraftPaths(active, ['/candidate/a.md'], [])),
    'draft-path-active',
  );
  assert.equal(
    code(() => validateDraftPaths(active, ['/candidate/a.md'], ['d1'])),
    undefined,
  );
  assert.equal(
    code(() => validateDraftPaths(active, ['/candidate/b.md'], [])),
    undefined,
  );
});

test('a seal context that disagrees with the locked rows is refused', () => {
  const locked = { purpose: 'opening', baseEdition: 3 };
  assert.equal(
    code(() =>
      validateSealContext({ purpose: 'opening', baseEdition: 3 }, locked),
    ),
    undefined,
  );
  assert.equal(
    code(() =>
      validateSealContext({ purpose: 'continuation', baseEdition: 3 }, locked),
    ),
    'purpose-mismatch',
  );
  assert.equal(
    code(() =>
      validateSealContext({ purpose: 'opening', baseEdition: 4 }, locked),
    ),
    'base-edition-mismatch',
  );
});

test('deadlock and serialization failures are known rolled-back conflicts', () => {
  assert.equal(isRolledBackConflict({ code: '40P01' }), true);
  assert.equal(isRolledBackConflict({ cause: { code: '40001' } }), true);
  assert.equal(isRolledBackConflict({ code: '23505' }), false);
  assert.equal(isRolledBackConflict(new Error('x')), false);
});

test('a saturated seal is recoverable busy and known-no-effect; corruption stays distinct', async () => {
  const cases = [
    [new CodecBusyError(), 'recoverable', 'busy'],
    [new CorruptContentError('digest mismatch'), 'failed', 'corrupt'],
  ] as const;
  for (const [failure, refusal, code] of cases) {
    const statements: string[] = [];
    let transactions = 0;
    const tx = {
      execute: (query: unknown) => {
        statements.push(JSON.stringify(query));
        return Promise.resolve({ rows: [] });
      },
    };
    // The seal transaction fails; the second one records the refusal.
    const db = {
      transaction: (run: (t: unknown) => Promise<unknown>) => {
        transactions += 1;
        return transactions === 1 ? Promise.reject(failure) : run(tx);
      },
    } as unknown as Db;
    const observed: unknown[] = [];
    await assert.rejects(
      sealProposal(
        {
          db,
          storyId: 's',
          attemptId: 'a',
          setId: 'w',
          purpose: 'opening',
          baseEdition: 0,
          fence: (() => Promise.resolve({ attemptId: 'a' })) as never,
        },
        {
          ...base,
          passage: { kind: 'direct', text: 'x' },
          offeredIntentions: intentions,
        } as unknown as Proposal,
        {
          effectKey: 'k',
          intentSha256: 'i',
          toolName: 'submit_proposal',
          toolVersion: 'v',
          observe: (o) => observed.push(o),
        },
      ),
      (error) =>
        error instanceof LocalToolRefusal &&
        error.refusal === refusal &&
        error.code === code,
    );
    assert.deepEqual(observed, [{ kind: 'known-no-effect', reason: code }]);
    assert.equal(
      statements.filter((q) => q.includes('insert into story_play_tool_effect'))
        .length,
      1,
    );
    assert.ok(statements.some((q) => q.includes(refusal)));
  }
});
