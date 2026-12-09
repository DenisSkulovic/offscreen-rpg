import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { AuthorityDenied } from '@offscreen/stories';
import { CorruptContentError, digestOf } from '@offscreen/text-versioning';
import type { Db, Tx } from '@offscreen/db';
import { prepareContent } from '../../src/content/write.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';
import { authorizeStep } from '../../src/writing/steps/authorize.js';
import { captureBodies, inputsLive } from '../../src/writing/steps/capture.js';
import { recoverStep } from '../../src/writing/steps/recover.js';
import { releaseUnsentStep } from '../../src/writing/steps/release.js';
import {
  prepareStableWire,
  recordUnreservedStep,
  reserveStep,
} from '../../src/writing/steps/reserve.js';
import {
  recordEffectId,
  settleStep,
  storeResult,
} from '../../src/writing/steps/settle.js';

type Rows = Record<string, unknown>[];

/** Records every statement and insert; `answer` supplies the rows of each statement. */
function fakeDb(answer: (text: string, params: unknown[]) => Rows) {
  const statements: string[] = [];
  const inserted: { digest: string; class: string }[] = [];
  const tx = {
    execute: async (query: SQL) => {
      const built = new PgDialect().sqlToQuery(query);
      statements.push(built.sql);
      return { rows: answer(built.sql, built.params) };
    },
    insert: () => ({
      values: (row: { digest: string; class: string }) => ({
        onConflictDoUpdate: async () => {
          inserted.push(row);
        },
      }),
    }),
  } as unknown as Tx;
  const db = {
    transaction: <T>(run: (t: Tx) => Promise<T>) => run(tx),
  } as unknown as Db;
  return { db, tx, statements, inserted };
}

const tombstone = (digest: string) => ({
  digest,
  encoding: 'raw',
  base_digest: null,
  depth: 0,
  chain_bytes: 0,
  class: 'optional',
  erased_at: '2026-01-01',
});
const body = (text: string) => ({ text, mediaType: 'text/plain' });
const owner = { storyId: 's', attemptId: 'a', executorRef: 'run-1' };
/** The write fence validates its identity, so capture needs real UUIDs. */
const capturer = {
  ...owner,
  storyId: '00000000-0000-4000-8000-00000000000a',
  attemptId: '00000000-0000-4000-8000-00000000000b',
  userId: '00000000-0000-4000-8000-00000000000c',
};
/** The attempt row as `storeResult` locks it. */
const lockedRow = (marked = false) => ({
  executor_ref: 'run-1',
  status: 'running',
  erasure_pending: marked,
});

/** `fakeDb` that also answers the write fence's member and attempt reads. */
function fencedFake(
  answer: Parameters<typeof fakeDb>[0],
  erasurePendingAt: string | null = null,
) {
  const fake = fakeDb(answer);
  const reads = [
    [{ id: 'm', canRead: true, canPlay: true }],
    [{ id: 'a', status: 'running', executorRef: 'run-1', erasurePendingAt }],
  ];
  Object.assign(fake.tx, { select: () => chain(reads.shift()!) });
  return fake;
}
const writes = (statements: string[]) =>
  statements.filter((s) =>
    /\b(insert|update|delete)\b/.test(s.replace(/for (no key )?update/g, '')),
  );

test('captureBodies locks the scope first and inserts optional rows once, in digest order', async () => {
  const fake = fencedFake(() => []);
  const captured = await captureBodies(fake.db, capturer, [
    body('b'),
    body('a'),
    body('b'),
  ]);
  assert.match(fake.statements[0]!, /pg_advisory_xact_lock_shared/);
  assert.deepEqual(
    captured.map((c) => c.digest),
    [digestOf('b'), digestOf('a'), digestOf('b')],
  );
  assert.deepEqual(
    fake.inserted.map((r) => r.digest),
    [digestOf('a'), digestOf('b')].sort(),
  );
  assert.ok(fake.inserted.every((r) => r.class === 'optional'));
});

test('an erased tombstone writes nothing for that digest and does not abort the rest', async () => {
  const erased = digestOf('gone');
  const answer = (text: string, params: unknown[]) => {
    if (text.includes('executor_ref')) {
      return [lockedRow()];
    }
    return JSON.stringify(params).includes(erased) ? [tombstone(erased)] : [];
  };
  const fake = fencedFake(answer);
  const captured = await captureBodies(fake.db, capturer, [body('gone')]);
  assert.deepEqual(captured, [{ digest: erased, erased: true }]);
  assert.deepEqual(fake.inserted, []);
  assert.deepEqual(await storeResult(fake.db, owner, body('gone')), {
    digest: erased,
    erased: true,
  });

  const mixed = fencedFake((_text, params) =>
    params.some((p) => Array.isArray(p) && p.includes(erased))
      ? [tombstone(erased)]
      : [],
  );
  const both = await captureBodies(mixed.db, capturer, [
    body('gone'),
    body('kept'),
  ]);
  assert.deepEqual(
    both.map((c) => c.erased),
    [true, false],
  );
  assert.deepEqual(
    mixed.inserted.map((r) => r.digest),
    [digestOf('kept')],
  );
});

test('a pending erasure stores no new input and no result', async () => {
  const input = fencedFake(() => [], '2026-01-01');
  await assert.rejects(
    captureBodies(input.db, capturer, [body('late')]),
    AuthorityDenied,
  );
  assert.deepEqual(input.inserted, []);

  const marked = fakeDb((text) =>
    text.includes('executor_ref') ? [lockedRow(true)] : [],
  );
  assert.equal(await storeResult(marked.db, owner, body('late')), null);
  assert.match(marked.statements[0]!, /pg_advisory_xact_lock_shared/);
  assert.deepEqual(marked.inserted, []);
  assert.deepEqual(writes(marked.statements), []);

  // An authorized result needs the executor only: neither `running` nor play authority.
  const ended = fakeDb((text) =>
    text.includes('executor_ref') ? [{ ...lockedRow(), status: 'held' }] : [],
  );
  assert.equal(
    (await storeResult(ended.db, owner, body('late')))?.erased,
    false,
  );
  assert.equal(ended.inserted.length, 1);
  await assert.rejects(
    storeResult(ended.db, { ...owner, executorRef: 'run-2' }, body('other')),
    AuthorityDenied,
  );
  assert.equal(ended.inserted.length, 1);
});

test('inputsLive: all live, one erased, one missing', async () => {
  const check = (rows: Rows) =>
    inputsLive(fakeDb(() => rows).tx, 's', ['a', 'b', 'a']);
  assert.equal(await check([{ erased: false }, { erased: false }]), true);
  assert.equal(await check([{ erased: false }, { erased: true }]), false);
  await assert.rejects(check([{ erased: false }]), CorruptContentError);
});

const unreserved = {
  attemptId: 'a',
  storyId: 's',
  stepId: 'step-1',
  try: 1,
  turnId: 't',
  reason: 'wire-unstable',
  inputManifest: { inputs: [] },
} as const;

test('an unreserved step is inserted failed with an ordinal from the attempt and no Usage ids', async () => {
  const fake = fakeDb(() => []);
  assert.deepEqual(await recordUnreservedStep(fake.tx, unreserved), {
    status: 'failed',
    reason: 'wire-unstable',
  });
  const [insert] = writes(fake.statements);
  assert.match(insert!, /next_event_ordinal \+ 1/);
  assert.doesNotMatch(insert!, /usage_attempt_id|physical_dispatch_key/);
});

test('an existing try is returned unchanged and consumes no ordinal', async () => {
  const fake = fakeDb(() => [{ status: 'reserved', reason: null }]);
  assert.deepEqual(await recordUnreservedStep(fake.tx, unreserved), {
    status: 'reserved',
    reason: null,
  });
  assert.deepEqual(writes(fake.statements), []);
});

const recovery = {
  storyId: 's',
  attemptId: 'a',
  executorRef: 'run-1',
  stepId: 'step-1',
};

async function recover(
  step: Record<string, unknown> | undefined,
  content: Rows = [],
  executor = 'run-1',
  marked = false,
) {
  const fake = fakeDb((text) => {
    if (text.includes('executor_ref')) {
      return [{ executor_ref: executor, erasure_pending: marked }];
    }
    if (text.includes('from story_play_step')) {
      return step === undefined
        ? []
        : [
            {
              logical_attempt_id: '2',
              reason: null,
              result_digest: null,
              usage_summary: null,
              ...step,
            },
          ];
    }
    return text.includes('with recursive') ? content : [];
  });
  const result = await recoverStep(fake.db, recovery);
  assert.deepEqual(writes(fake.statements), []);
  return result;
}

test('recoverStep classifies absent, unsent, unknown and terminal rows without writing', async () => {
  assert.deepEqual(await recover(undefined), { kind: 'absent' });
  assert.deepEqual(await recover({ status: 'reserved' }), {
    kind: 'unsent',
    try: 2,
  });
  for (const status of ['dispatched', 'unknown']) {
    assert.deepEqual(await recover({ status }), { kind: 'unknown', try: 2 });
  }
  assert.deepEqual(await recover({ status: 'refused', reason: 'policy' }), {
    kind: 'terminal',
    try: 2,
    status: 'refused',
    reason: 'policy',
    usageSummary: null,
  });
  assert.deepEqual(
    await recover({ status: 'failed', reason: 'content-erased' }),
    { kind: 'content-erased', try: 2 },
  );
});

test('recoverStep returns a live result body and reads an erased one as content-erased', async () => {
  const text = 'the answer';
  const { full } = await prepareContent({ text });
  const digest = digestOf(text);
  const row = {
    target: digest,
    digest,
    base_digest: null,
    encoding: full!.encoding,
    payload: full!.payload,
    erased_at: null,
    lvl: 0,
  };
  const answer = { status: 'answer', result_digest: digest };
  const live = await recover(answer, [row]);
  assert.equal(live.kind === 'terminal' && live.result, text);
  assert.deepEqual(
    await recover(answer, [{ ...row, payload: null, erased_at: 'x' }]),
    { kind: 'content-erased', try: 2 },
  );
});

test('recoverStep returns no body of a marked attempt and keeps the rest', async () => {
  const marked = (step: Record<string, unknown>) =>
    recover(step, [], 'run-1', true);
  assert.deepEqual(
    await marked({ status: 'answer', result_digest: digestOf('still live') }),
    { kind: 'content-erased', try: 2 },
  );
  assert.deepEqual(await marked({ status: 'refused', reason: 'policy' }), {
    kind: 'terminal',
    try: 2,
    status: 'refused',
    reason: 'policy',
    usageSummary: null,
  });
  assert.deepEqual(await marked({ status: 'reserved' }), {
    kind: 'unsent',
    try: 2,
  });
  assert.deepEqual(await marked({ status: 'dispatched' }), {
    kind: 'unknown',
    try: 2,
  });
});

test('recoverStep refuses a foreign executor', async () => {
  await assert.rejects(
    recover({ status: 'reserved' }, [], 'run-2'),
    AuthorityDenied,
  );
});

const run = { namespace: 'n', workflowId: 'w', runId: 'r' };
const usageAttemptId = '00000000-0000-4000-8000-000000000001';
const operationId = '00000000-0000-4000-8000-000000000002';

/** Answers the Usage release core's reads and records its writes. */
function releaseFake(
  step: Record<string, unknown>,
  usage: { state?: string; runId?: string; executor?: string } = {},
) {
  const fake = fakeDb((text) => {
    if (text.includes('executor_ref')) {
      return [{ executor_ref: usage.executor ?? 'run-1' }];
    }
    if (text.includes('clock_timestamp')) {
      return [{ now: '2026-01-01T00:00:00Z' }];
    }
    if (text.includes('select status, reason, usage_attempt_id')) {
      return [{ reason: null, usage_attempt_id: usageAttemptId, ...step }];
    }
    return [];
  });
  const moves: unknown[] = [];
  const reads = [
    {
      id: usageAttemptId,
      state: usage.state ?? 'reserved',
      operationId,
      physicalDispatchKey: 'k',
      logicalAttemptId: '1',
    },
    {
      id: operationId,
      actorId: usageAttemptId,
      laneId: 'lane',
      transport: 'scripted',
      routeId: 'route',
      executionBinding: { executionInvocationId: operationId },
      runNamespace: run.namespace,
      runWorkflowId: run.workflowId,
      runId: usage.runId ?? run.runId,
    },
    { issuer: 'issuer', billingNamespace: 'billing' },
  ];
  Object.assign(fake.tx, {
    select: () => chain([reads.shift()]),
    insert: () => ({ values: async (row: unknown) => void moves.push(row) }),
    update: () => ({
      set: (row: unknown) => {
        moves.push(row);
        return chain([{ id: usageAttemptId }]);
      },
    }),
  });
  return { ...fake, moves };
}

/** A query builder that resolves to `rows` whatever is chained onto it. */
function chain(rows: unknown[]): object {
  const builder: object = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'then'
          ? (resolve: (value: unknown[]) => void) => resolve(rows)
          : () => builder,
    },
  );
  return builder;
}

const unsent = {
  storyId: 's',
  attemptId: 'a',
  executorRef: 'run-1',
  run,
  stepId: 'step-1',
  try: 1,
};

test('releaseUnsentStep releases in lock order and fails the try', async () => {
  const fake = releaseFake({ status: 'reserved' });
  assert.deepEqual(await releaseUnsentStep(fake.db, unsent), {
    status: 'committed',
    value: { kind: 'released' },
  });
  const order = [
    /pg_advisory_xact_lock\(/,
    /pg_advisory_xact_lock_shared/,
    /for no key update of a/,
    /from story_play_step[^]*for update/,
    /reason = 'released_unsent'/,
  ].map((pattern) => fake.statements.findIndex((s) => pattern.test(s)));
  assert.ok(order[0]! >= 0);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  assert.equal((fake.moves[0] as { kind: string }).kind, 'release_reserved');
  assert.equal((fake.moves[1] as { state: string }).state, 'released');
});

test('releaseUnsentStep writes nothing when T2 won or Usage refuses', async () => {
  for (const [step, usage] of [
    [{ status: 'dispatched' }, {}],
    [{ status: 'reserved' }, { state: 'dispatch_committed' }],
    [{ status: 'reserved' }, { runId: 'other' }],
  ] as const) {
    const fake = releaseFake(step, usage);
    assert.deepEqual(await releaseUnsentStep(fake.db, unsent), {
      status: 'committed',
      value: { kind: 'dispatched' },
    });
    assert.deepEqual(writes(fake.statements), []);
    assert.deepEqual(fake.moves, []);
  }
});

test('releaseUnsentStep replays a released try and refuses a foreign executor', async () => {
  const done = releaseFake({ status: 'failed', reason: 'released_unsent' });
  assert.deepEqual(await releaseUnsentStep(done.db, unsent), {
    status: 'committed',
    value: { kind: 'released' },
  });
  assert.deepEqual(done.moves, []);
  const foreign = releaseFake({ status: 'reserved' }, { executor: 'run-2' });
  await assert.rejects(releaseUnsentStep(foreign.db, unsent), AuthorityDenied);
  assert.deepEqual(foreign.moves, []);
});

const wire = (text: string) => ({
  bytes: new TextEncoder().encode(text),
  sha256: text,
  size: text.length,
});
const wireStep = {
  ...unreserved,
  storyId: '00000000-0000-4000-8000-000000000003',
  attemptId: '00000000-0000-4000-8000-000000000004',
  userId: '00000000-0000-4000-8000-000000000005',
  executorRef: 'run-1',
};
const request = {} as Parameters<typeof prepareStableWire>[2];
const invoker = (...texts: string[]) => ({
  prepareWire: async () => wire(texts.shift()!),
});

test('identical wire bytes pass without touching the database', async () => {
  const fake = fakeDb(() => []);
  assert.deepEqual(
    await prepareStableWire(fake.db, invoker('x', 'x'), request, wireStep),
    { kind: 'stable', wire: wire('x') },
  );
  assert.deepEqual(fake.statements, []);
});

test('differing wire bytes record the try wire-unstable and reserve nothing', async () => {
  const fake = fakeDb(() => []);
  const members = [{ id: 'm', canRead: true, canPlay: true }];
  const attempts = [
    {
      id: 'a',
      status: 'running',
      executorRef: 'run-1',
      erasurePendingAt: null,
    },
  ];
  const reads = [members, attempts];
  Object.assign(fake.tx, { select: () => chain(reads.shift()!) });
  assert.deepEqual(
    await prepareStableWire(fake.db, invoker('x', 'y'), request, wireStep),
    {
      kind: 'unstable',
      recorded: {
        status: 'committed',
        value: { status: 'failed', reason: 'wire-unstable' },
      },
    },
  );
  const [insert, ...rest] = writes(fake.statements);
  assert.match(insert!, /insert into story_play_step/);
  assert.doesNotMatch(insert!, /usage_/);
  assert.deepEqual(rest, []);
});

/* ---------- T1, T2 and transaction B with Usage replaced by recording fakes ---------- */

interface Money {
  tries?: Rows;
  step?: Record<string, unknown>;
  erased?: boolean;
  /** An erasure is pending for the attempt. */
  marked?: boolean;
  member?: boolean;
  moved?: boolean;
  loseCommits?: number;
}

function moneyFake(world: Money = {}) {
  const log: string[] = [];
  const fake = fakeDb((text) => {
    if (text.includes('executor_ref')) {
      return [
        {
          executor_ref: 'run-1',
          status: 'running',
          usage_operation_id: operationId,
          purpose: 'initialization',
          erasure_pending: world.marked ?? false,
        },
      ];
    }
    if (text.includes('select logical_attempt_id, status, reason')) {
      return world.tries ?? [];
    }
    if (text.includes('from story_play_step') && text.includes('for update')) {
      return world.step ? [world.step] : [];
    }
    if (text.includes('erased_at is not null')) {
      return [{ erased: world.erased ?? false }];
    }
    if (text.includes('returning attempt_id')) {
      return world.moved === false ? [] : [{ attempt_id: 'a' }];
    }
    if (
      text.includes('from story_play_content') &&
      text.includes('for no key')
    ) {
      return [
        { ...tombstone('d'), erased_at: world.erased ? '2026-01-01' : null },
      ];
    }
    return [];
  });
  const selects = (): unknown[] => {
    // T1 reads: fence member, fence attempt, Usage operation.
    const reads: unknown[] = [
      [{ id: 'm', canRead: true, canPlay: world.member ?? true }],
      [
        {
          id: 'a',
          status: 'running',
          executorRef: 'run-1',
          erasurePendingAt: world.marked ? '2026-01-01' : null,
        },
      ],
      [
        {
          executionBinding: { executionInvocationId: operationId },
          expiresAt: '2030-01-01 00:00:00+00',
        },
      ],
    ];
    return reads;
  };
  let reads = selects();
  Object.assign(fake.tx, { select: () => chain(reads.shift() as unknown[]) });
  let lost = world.loseCommits ?? 0;
  const db = {
    transaction: async <T>(run: (t: Tx) => Promise<T>) => {
      reads = selects();
      const value = await run(fake.tx);
      log.push('commit');
      if (lost > 0) {
        lost -= 1;
        throw new Error('connection lost');
      }
      return value;
    },
  } as unknown as Db;
  const call =
    <T>(name: string, result: T) =>
    async () => {
      log.push(name);
      return result;
    };
  const find = (pattern: RegExp) =>
    fake.statements.filter((s) => pattern.test(s));
  return { ...fake, db, log, call, find };
}

const policy = writerAdmissionPolicy({
  transport: 'scripted',
  routeId: 'route',
  routeVersion: 'v1',
  providerId: 'provider',
  modelId: 'model',
  issuer: 'issuer',
  billingNamespace: 'billing',
  endpoint: 'https://synthetic.invalid/v1',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
});
const paid = {
  ...unsent,
  storyId: wireStep.storyId,
  userId: wireStep.userId,
};
const t1Input = {
  ...paid,
  turnId: 'turn',
  inputDigests: ['d'],
  wire: { sha256: 'a'.repeat(64), size: 10 },
  maxOutputTokens: 5,
  deadline: '2029-01-01T00:00:00.000Z',
};

function t1(fake: ReturnType<typeof moneyFake>, result: object, input = {}) {
  return reserveStep(
    fake.db,
    {
      policy,
      lockActorAndPayer: fake.call('payer', {}) as never,
      reserveAttempt: fake.call('reserve', result) as never,
    },
    { ...t1Input, ...input },
  );
}
const reservedByUsage = { status: 'reserved', attemptId: usageAttemptId };

test('T1 reserves under the locks and stores the binding with the step', async () => {
  const fake = moneyFake();
  const result = await t1(fake, reservedByUsage);
  assert.equal(result.status === 'committed' && result.value.kind, 'reserved');
  assert.deepEqual(fake.log, ['payer', 'reserve', 'commit']);
  const order = [
    /pg_advisory_xact_lock\(/,
    /pg_advisory_xact_lock_shared/,
    /for no key update of a/,
    /insert into story_play_step/,
  ].map((p) => fake.statements.findIndex((s) => p.test(s)));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? -1)));
});

test('T1 reserves nothing for an erased input, a refusal or a disallowed new try', async () => {
  const erased = moneyFake({ erased: true });
  assert.deepEqual(await t1(erased, reservedByUsage), {
    status: 'committed',
    value: { kind: 'ended', status: 'failed', reason: 'content-erased' },
  });
  assert.ok(!erased.log.includes('reserve'));

  const refused = moneyFake();
  assert.deepEqual(
    await t1(refused, { status: 'denied', reason: 'cap_exceeded' }),
    {
      status: 'committed',
      value: { kind: 'refused', reason: 'cap_exceeded' },
    },
  );
  assert.deepEqual(writes(refused.statements), []);

  for (const previous of [
    { status: 'dispatched', reason: null },
    { status: 'failed', reason: 'content-erased' },
    { status: 'failed', reason: 'authority_refused' },
  ]) {
    const fake = moneyFake({
      tries: [{ logical_attempt_id: '1', ...previous }],
    });
    assert.deepEqual(await t1(fake, reservedByUsage, { try: 2 }), {
      status: 'committed',
      value: { kind: 'refused', reason: 'try_not_allowed' },
    });
    assert.ok(!fake.log.includes('reserve'));
  }
});

test('T1 reruns an unknown commit once and replays the stored try without inserting', async () => {
  const fake = moneyFake({
    loseCommits: 1,
    tries: [{ logical_attempt_id: '1', status: 'reserved', reason: null }],
  });
  const result = await t1(fake, {
    status: 'sameReservation',
    attemptId: usageAttemptId,
  });
  assert.equal(result.status, 'committed');
  assert.equal(fake.log.filter((c) => c === 'reserve').length, 2);
  assert.deepEqual(writes(fake.statements), []);
});

test('T1 denies a marked attempt before anything is reserved or written', async () => {
  const fake = moneyFake({ marked: true });
  await assert.rejects(t1(fake, reservedByUsage), AuthorityDenied);
  assert.deepEqual(fake.log, ['payer']);
  assert.deepEqual(writes(fake.statements), []);
});

const reservedRow = {
  status: 'reserved',
  usage_attempt_id: usageAttemptId,
  input_manifest: { inputDigests: ['d'] },
};

function t2(fake: ReturnType<typeof moneyFake>, decision: object) {
  return authorizeStep(
    fake.db,
    {
      policy,
      usage: {
        lockActorAndPayer: fake.call('payer', {}) as never,
        authorizeDispatch: fake.call('authorize', decision) as never,
        releaseReserved: fake.call('release', { status: 'released' }) as never,
        claimPermit: (() => {
          fake.log.push('claim');
          return { status: 'authorized', permit: 'permit' };
        }) as never,
      },
    },
    {
      ...paid,
      binding: { deadline: '2029-01-01T00:00:00.000Z' } as never,
      signal: new AbortController().signal,
    },
  );
}
const committed = { status: 'dispatchCommitted', pending: {} };

test('T2 claims the permit only after the commit', async () => {
  const fake = moneyFake({ step: reservedRow });
  assert.equal((await t2(fake, committed)).kind, 'authorized');
  assert.deepEqual(fake.log, ['payer', 'authorize', 'commit', 'claim']);
  assert.equal(fake.find(/status = 'dispatched'/).length, 1);
});

test('T2 releases without a permit on an erased input or any Usage refusal', async () => {
  const erased = moneyFake({ step: reservedRow, erased: true });
  assert.deepEqual(await t2(erased, committed), {
    kind: 'refused',
    reason: 'content-erased',
  });
  assert.deepEqual(erased.log, ['payer', 'release', 'commit']);

  // Marked with every input still live: the same release, and no new dispatch.
  const marked = moneyFake({ step: reservedRow, marked: true });
  assert.deepEqual(await t2(marked, committed), {
    kind: 'refused',
    reason: 'content-erased',
  });
  assert.deepEqual(marked.log, ['payer', 'release', 'commit']);

  // A revoked participant still reaches Usage, which refuses; nothing stays reserved.
  const revoked = moneyFake({ step: reservedRow, member: false });
  assert.deepEqual(
    await t2(revoked, { status: 'denied', reason: 'authority_refused' }),
    { kind: 'refused', reason: 'authority_refused' },
  );
  assert.deepEqual(revoked.log, ['payer', 'authorize', 'release', 'commit']);
});

test('T2 gives no permit when the step cannot follow or the commit is unknown', async () => {
  const stuck = moneyFake({ step: reservedRow, moved: false });
  assert.deepEqual(await t2(stuck, committed), { kind: 'not_reserved' });
  assert.ok(!stuck.log.includes('commit') && !stuck.log.includes('claim'));

  const lost = moneyFake({ step: reservedRow, loseCommits: 1 });
  assert.deepEqual(await t2(lost, committed), { kind: 'commit_unknown' });
  assert.ok(!lost.log.includes('claim'));

  const sent = moneyFake({ step: { ...reservedRow, status: 'dispatched' } });
  assert.deepEqual(await t2(sent, committed), { kind: 'not_reserved' });
  assert.ok(!sent.log.includes('authorize'));
});

function b(fake: ReturnType<typeof moneyFake>, observed: object) {
  return settleStep(
    fake.db,
    {
      ...paid,
      binding: { execution: {} } as never,
      observedAt: '2028-01-01T00:00:00.000Z',
      evidence: {
        providerEffectId: 'gen',
        amountLexeme: '0.001',
        measurements: [],
      },
      outcome: { status: 'answer', resultDigest: 'd' },
    },
    { observeAttempt: fake.call('observe', observed) as never },
  );
}
const dispatchedRow = {
  status: 'dispatched',
  reason: null,
  usage_attempt_id: usageAttemptId,
};
const applied = {
  status: 'applied',
  state: 'settled',
  held: false,
  attemptId: usageAttemptId,
  observationId: 'o1',
  replay: false,
};
const stored = (
  status: string,
  reason: string | null,
  financialDisposition: 'compatible' | 'held' | 'unresolved' = 'compatible',
) => ({
  status: 'committed',
  value: { kind: 'settled', financialDisposition, status, reason },
});

test('B settles, promotes the result and records the step; an erased result still settles', async () => {
  const live = moneyFake({ step: dispatchedRow });
  assert.deepEqual(await b(live, applied), stored('answer', null));
  assert.equal(live.find(/set class = 'authoritative'/).length, 1);

  const erased = moneyFake({ step: dispatchedRow, erased: true });
  assert.deepEqual(
    await b(erased, applied),
    stored('failed', 'content-erased'),
  );
  assert.ok(erased.log.includes('observe'));
  assert.equal(erased.find(/set class = 'authoritative'/).length, 0);
});

test('B on a marked attempt books the charge and promotes nothing', async () => {
  const marked = moneyFake({ step: dispatchedRow, marked: true });
  assert.deepEqual(
    await b(marked, applied),
    stored('failed', 'content-erased'),
  );
  assert.ok(marked.log.includes('observe'));
  assert.equal(marked.find(/set class = 'authoritative'/).length, 0);

  const done = moneyFake({
    step: { ...dispatchedRow, status: 'answer' },
    marked: true,
  });
  assert.deepEqual(await b(done, applied), stored('answer', null));
  assert.deepEqual(writes(done.statements), []);
});

test('B leaves a terminal step, writes nothing on refusal and reruns an unknown commit', async () => {
  const done = moneyFake({ step: { ...dispatchedRow, status: 'answer' } });
  assert.deepEqual(
    await b(done, { status: 'conflict', observationId: 'o', held: true }),
    stored('answer', null, 'held'),
  );
  assert.deepEqual(writes(done.statements), []);

  const refused = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await b(refused, { status: 'denied', reason: 'run_mismatch' }),
    {
      status: 'committed',
      value: { kind: 'refused', reason: 'run_mismatch' },
    },
  );
  assert.deepEqual(writes(refused.statements), []);

  const lost = moneyFake({ step: dispatchedRow, loseCommits: 2 });
  assert.deepEqual(await b(lost, applied), { status: 'commitUnknown' });
  assert.equal(lost.log.filter((c) => c === 'observe').length, 2);
});

test('B records held and unresolved financial dispositions without promoting a result', async () => {
  const held = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await b(held, { ...applied, held: true }),
    stored('failed', 'settled-held', 'held'),
  );
  assert.equal(held.find(/set class = 'authoritative'/).length, 0);

  const conflict = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await b(conflict, {
      status: 'conflict',
      observationId: 'o',
      held: true,
      attemptId: usageAttemptId,
    }),
    stored('failed', 'settled-held', 'held'),
  );

  const uncertain = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await b(uncertain, { ...applied, state: 'uncertain' }),
    stored('unknown', 'financial-settlement-unresolved', 'unresolved'),
  );
  assert.equal(uncertain.find(/set class = 'authoritative'/).length, 0);
});

test('early effect-id observation records Usage but leaves the step dispatched', async () => {
  const fake = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await recordEffectId(
      fake.db,
      {
        ...paid,
        run,
        stepId: 'step-1',
        try: 1,
        binding: { execution: {} } as never,
        observedAt: '2028-01-01T00:00:00.000Z',
        providerEffectId: 'gen',
      },
      {
        observeAttempt: fake.call('observe', {
          ...applied,
          state: 'uncertain',
        }) as never,
      },
    ),
    {
      status: 'committed',
      value: {
        kind: 'settled',
        financialDisposition: 'unresolved',
        status: 'dispatched',
        reason: null,
      },
    },
  );
  assert.deepEqual(writes(fake.statements), []);
});

test('recoverStep treats settled-held and financial-unresolved rows as non-recoverable success', async () => {
  assert.deepEqual(
    await recover({ status: 'failed', reason: 'settled-held' }),
    {
      kind: 'terminal',
      try: 2,
      status: 'failed',
      reason: 'settled-held',
      usageSummary: null,
    },
  );
  assert.deepEqual(
    await recover({
      status: 'unknown',
      reason: 'financial-settlement-unresolved',
    }),
    {
      kind: 'unknown',
      try: 2,
    },
  );
});
