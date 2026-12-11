import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalToolRefusal } from '@offscreen/agents/composition';
import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';
import type { Db, Tx } from '@offscreen/db';
import { checkDraftCapacity } from '../../src/workspace/drafts/capacity.js';
import {
  proposalSchemaFor,
  type Proposal,
} from '../../src/publication/proposal.js';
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
  type SealContext,
} from '../../src/publication/submit-proposal.js';
import { selectionFingerprint } from '../../src/publication/submit-preflight.js';
import { CaptureRefusal, selectChanges } from '../../src/workspace/capture.js';
import type { Change } from '../../src/workspace/changes.js';
import { isRolledBackConflict } from '../../src/workspace/receipts.js';
import {
  MoveRefusal,
  refuseIfPublishedPassage,
} from '../../src/workspace/move.js';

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
    code(() => {
      validateShape('initialization', withPassage);
    }),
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
    code(() => {
      validateShape('opening', input);
    }),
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
  });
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
  for (const path of ['/scratch/p.md', '/reference/x/p.md', 'p.md']) {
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
  }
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
  });
  assert.equal(selectChanges(changes, ok.selections)[0]?.documentId, 'd2');
  const notRemoved = proposalSelections({
    ...base,
    changes: [{ removed: '/story/a.md' }],
  });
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
        });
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
    () => {
      refusePublishedPassages(captured, new Set(['d2']));
    },
    (e: unknown) => e instanceof SealRefusal && e.code === 'published-passage',
  );
});

test('an earlier passage is refused at the provider guard, and a non-passage is not', async () => {
  const txFor = (rows: { document_id: string }[]) =>
    ({ execute: () => Promise.resolve({ rows }) }) as unknown as Tx;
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
    code(() => {
      validateDraftLists(['a', 'a'], []);
    }),
    'duplicate-retain',
  );
  assert.equal(
    code(() => {
      validateDraftLists([], ['x', 'x']);
    }),
    'duplicate-release',
  );
  const active = Array.from({ length: 32 }, (_, i) => ({
    id: `d${String(i)}`,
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
    code(() => {
      validateDraftCapacity(active, ['nope'], []);
    }),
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
    code(() => {
      validateDraftPaths(active, ['/candidate/a.md'], []);
    }),
    'draft-path-active',
  );
  assert.equal(
    code(() => {
      validateDraftPaths(active, ['/candidate/a.md'], ['d1']);
    }),
    undefined,
  );
  assert.equal(
    code(() => {
      validateDraftPaths(active, ['/candidate/b.md'], []);
    }),
    undefined,
  );
});

test('a seal context that disagrees with the locked rows is refused', () => {
  const locked = { purpose: 'opening', baseEdition: 3 };
  assert.equal(
    code(() => {
      validateSealContext({ purpose: 'opening', baseEdition: 3 }, locked);
    }),
    undefined,
  );
  assert.equal(
    code(() => {
      validateSealContext({ purpose: 'continuation', baseEdition: 3 }, locked);
    }),
    'purpose-mismatch',
  );
  assert.equal(
    code(() => {
      validateSealContext({ purpose: 'opening', baseEdition: 4 }, locked);
    }),
    'base-edition-mismatch',
  );
});

test('deadlock and serialization failures are known rolled-back conflicts', () => {
  assert.equal(isRolledBackConflict({ code: '40P01' }), true);
  assert.equal(isRolledBackConflict({ cause: { code: '40001' } }), true);
  assert.equal(isRolledBackConflict({ code: '23505' }), false);
  assert.equal(isRolledBackConflict(new Error('x')), false);
});

const directOpening = {
  ...base,
  passage: { kind: 'direct', text: 'x' },
  offeredIntentions: intentions,
} as unknown as Proposal;

function probe() {
  const observed: unknown[] = [];
  return {
    observed,
    invocation: {
      effectKey: 'k',
      intentSha256: 'i',
      toolName: 'submit_proposal',
      toolVersion: 'v',
      observe: (o: unknown) => observed.push(o),
    },
  };
}

const sealCtx = (db: Db, over: Partial<SealContext> = {}): SealContext => ({
  db,
  storyId: 's',
  attemptId: 'a',
  setId: 'w',
  purpose: 'opening',
  baseEdition: 0,
  fence: (() => Promise.resolve({ attemptId: 'a' })) as never,
  deadline: new Date(Date.now() + 60_000),
  ...over,
});

const live = () => new AbortController().signal;
const aborted = () => AbortSignal.abort();

/**
 * A database for the seal transaction only: an open working set, and whatever receipt and
 * database-clock answer the case needs. The preflight transaction, when one is opened,
 * answers `not-needed` without running.
 */
function sealDb(
  options: {
    late?: boolean;
    receipt?: { intent_sha256: string; result: { digest: string } };
    failOn?: { statement: string; error: unknown };
  } = {},
) {
  const statements: string[] = [];
  const opened: string[] = [];
  const tx = {
    execute: (query: unknown) => {
      const text = JSON.stringify(query);
      statements.push(text);
      if (options.failOn && text.includes(options.failOn.statement)) {
        const { error } = options.failOn;
        return Promise.reject(
          error instanceof Error ? error : new Error(String(error)),
        );
      }
      if (text.includes('for update of ws')) {
        return Promise.resolve({
          rows: [{ attempt_id: 'a', status: 'open', purpose: 'opening' }],
        });
      }
      if (text.includes('from working_receipt')) {
        return Promise.resolve({
          rows: options.receipt ? [options.receipt] : [],
        });
      }
      if (text.includes('clock_timestamp')) {
        return Promise.resolve({ rows: [{ late: options.late ?? false }] });
      }
      return Promise.resolve({ rows: [] });
    },
  };
  const db = {
    transaction:  (
      run: (t: unknown) => Promise<unknown>,
      config?: { accessMode?: string },
    ) => {
      if (config?.accessMode === 'read only') {
        opened.push('preflight');
        return { kind: 'not-needed' };
      }
      opened.push('write');
      return Promise.resolve(run(tx))
    },
  } as unknown as Db;
  const effectInserts = () =>
    statements.filter((q) => q.includes('insert into story_play_tool_effect'))
      .length;
  return { db, opened, effectInserts };
}

const isRefusal = (refusal: string, code: string) => (error: unknown) =>
  error instanceof LocalToolRefusal &&
  error.refusal === refusal &&
  error.code === code;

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
    // First the preflight, then the seal transaction fails, then the refusal is recorded.
    const db = {
      transaction: (run: (t: unknown) => Promise<unknown>) => {
        transactions += 1;
        if (transactions === 1) {
          return Promise.resolve({ kind: 'not-needed' });
        }
        return transactions === 2 ? Promise.reject(failure) : run(tx);
      },
    } as unknown as Db;
    const { invocation, observed } = probe();
    await assert.rejects(
      sealProposal(sealCtx(db), directOpening, invocation, live()),
      isRefusal(refusal, code),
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

test('an aborted or out-of-time seal is busy, known-no-effect, and records nothing', async () => {
  const cases = [
    { name: 'aborted', signal: aborted(), over: {}, late: false },
    {
      name: 'deadline passed',
      signal: live(),
      over: { deadline: new Date(Date.now() - 1) },
      late: true,
    },
    {
      name: 'invalid deadline',
      signal: live(),
      over: { deadline: new Date(Number.NaN) },
      late: false,
    },
    {
      name: 'no preparation budget',
      signal: live(),
      over: { preparationBudgetMs: 0 },
      late: false,
    },
  ];
  for (const { name, signal, over, late } of cases) {
    const fake = sealDb({ late });
    const { invocation, observed } = probe();
    await assert.rejects(
      sealProposal(sealCtx(fake.db, over), directOpening, invocation, signal),
      isRefusal('recoverable', 'busy'),
      name,
    );
    assert.deepEqual(
      observed,
      [{ kind: 'known-no-effect', reason: 'busy' }],
      name,
    );
    // No preflight read is started, and no second transaction records a refusal.
    assert.deepEqual(fake.opened, ['write'], name);
    assert.equal(fake.effectInserts(), 0, name);
  }
});

test('the database clock past the deadline stops a seal that has time left locally', async () => {
  const fake = sealDb({ late: true });
  const { invocation, observed } = probe();
  await assert.rejects(
    sealProposal(sealCtx(fake.db), directOpening, invocation, live()),
    isRefusal('recoverable', 'busy'),
  );
  assert.deepEqual(observed, [{ kind: 'known-no-effect', reason: 'busy' }]);
  assert.equal(fake.effectInserts(), 0);
});

test('an existing receipt wins over abort and a passed deadline', async () => {
  const fake = sealDb({
    late: true,
    receipt: { intent_sha256: 'i', result: { digest: 'earlier' } },
  });
  const { invocation, observed } = probe();
  const result = await sealProposal(
    sealCtx(fake.db, { deadline: new Date(Date.now() - 1) }),
    directOpening,
    invocation,
    aborted(),
  );
  assert.deepEqual(result, { sealed: 'earlier' });
  assert.deepEqual(observed, [{ kind: 'known-applied' }]);
  assert.equal(fake.effectInserts(), 0);
});

test('a receipt of another intent is never returned as this seal', async () => {
  const fake = sealDb({
    receipt: { intent_sha256: 'other', result: { digest: 'earlier' } },
  });
  const { invocation, observed } = probe();
  await assert.rejects(
    sealProposal(sealCtx(fake.db), directOpening, invocation, live()),
    (error) => error instanceof LocalToolRefusal,
  );
  assert.deepEqual(
    observed.map((o) => (o as { kind: string }).kind),
    ['known-no-effect'],
  );
  assert.equal(fake.effectInserts(), 0);
});

test('a SQL timeout is busy only once the receipt check showed nothing was applied', async () => {
  for (const sqlState of ['57014', '55P03']) {
    const timeout = Object.assign(new Error('timeout'), { code: sqlState });
    // After the receipt check.
    const after = sealDb({
      failOn: { statement: 'clock_timestamp', error: timeout },
    });
    const known = probe();
    await assert.rejects(
      sealProposal(sealCtx(after.db), directOpening, known.invocation, live()),
      isRefusal('recoverable', 'busy'),
    );
    assert.deepEqual(known.observed, [
      { kind: 'known-no-effect', reason: 'busy' },
    ]);
    assert.equal(after.effectInserts(), 0);
    // Before it: an earlier seal may exist, so no fact is reported.
    const before = sealDb({
      failOn: { statement: 'from working_receipt', error: timeout },
    });
    const unknown = probe();
    await assert.rejects(
      sealProposal(
        sealCtx(before.db),
        directOpening,
        unknown.invocation,
        live(),
      ),
      (error) => error === timeout,
    );
    assert.deepEqual(unknown.observed, []);
  }
});

test('the selection fingerprint changes with any captured revision or pinned base', () => {
  const [captured] = selectChanges(
    [change({ documentId: 'd1' })],
    [{ path: 'a.md' }],
  );
  assert.ok(captured);
  const selection = {
    collectionId: 'c',
    baseEdition: 1,
    publicationSequence: 2,
    captured: [captured],
  };
  const fingerprint = selectionFingerprint(selection);
  assert.equal(selectionFingerprint({ ...selection }), fingerprint);
  for (const other of [
    { ...selection, baseEdition: 2 },
    { ...selection, publicationSequence: 3 },
    { ...selection, captured: [{ ...captured, revision: 2 }] },
    { ...selection, captured: [] },
  ]) {
    assert.notEqual(selectionFingerprint(other), fingerprint);
  }
});
