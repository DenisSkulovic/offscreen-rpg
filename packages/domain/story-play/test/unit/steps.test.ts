import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { AuthorityDenied } from '@offscreen/stories';
import { CorruptContentError, digestOf } from '@offscreen/text-versioning';
import type { Db, Tx } from '@offscreen/db';
import type { AttemptView } from '@offscreen/usage/composition';
import { prepareContent } from '../../src/content/write.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';
import {
  authorizeStep,
  consumePermit,
} from '../../src/writing/steps/authorize.js';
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
import {
  attemptRow,
  operationRow,
  selectedRows,
  USAGE_ACCOUNT,
  USAGE_OPERATION,
} from '../fixtures/usage-rows.js';
import { headRow } from '../fixtures/rows.js';

type Rows = Record<string, unknown>[];

function takeRow<T>(rows: T[], label: string): T {
  const row = rows.shift();
  assert.ok(row, label);
  return row;
}

/** Records every statement and insert; `answer` supplies the rows of each statement. */
function fakeDb(answer: (text: string, params: unknown[]) => Rows) {
  const statements: string[] = [];
  const inserted: { digest: string; class: string }[] = [];
  const tx = {
    execute:  (query: SQL) => {
      const built = new PgDialect().sqlToQuery(query);
      statements.push(built.sql);
      // The finance transaction restores the lock timeout it read.
      if (built.sql.includes("current_setting('lock_timeout')")) {
        return Promise.resolve({ rows: [{ previous: '0' }] });
      }
      return Promise.resolve({ rows: answer(built.sql, built.params) });
    },
    insert: () => ({
      values: (row: { digest: string; class: string }) => ({
        onConflictDoUpdate:  () => {
          inserted.push(row);
          return Promise.resolve();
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
  Object.assign(fake.tx, {
    select: () => chain(takeRow(reads, 'expected fence read')),
  });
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
  assert.match(
    headRow(fake.statements, 'expected scope lock'),
    /pg_advisory_xact_lock_shared/,
  );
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
  assert.match(
    headRow(marked.statements, 'expected scope lock'),
    /pg_advisory_xact_lock_shared/,
  );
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
  const insert = headRow(writes(fake.statements), 'expected step insert');
  assert.match(insert, /next_event_ordinal \+ 1/);
  assert.doesNotMatch(insert, /usage_attempt_id|physical_dispatch_key/);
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
  assert.ok(full);
  const digest = digestOf(text);
  const row = {
    target: digest,
    digest,
    base_digest: null,
    encoding: full.encoding,
    payload: full.payload,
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

/** Answers the real Usage release's reads and records its writes. */
function releaseFake(
  step: Record<string, unknown>,
  usage: {
    state?: AttemptView['state'];
    execution?: string;
    executor?: string;
  } = {},
) {
  const fake = fakeDb((text) => {
    if (text.includes('executor_ref')) {
      return [{ executor_ref: usage.executor ?? 'run-1' }];
    }
    if (text.includes('select status, reason, usage_attempt_id')) {
      return [{ reason: null, usage_attempt_id: usageAttemptId, ...step }];
    }
    return [];
  });
  const moves: unknown[] = [];
  const operation = operationRow({
    execution: usage.execution ?? 'run-1',
    reservedMicrousd: 1n,
    expired: false,
  });
  const reads = [
    attemptRow(usageAttemptId, usage.state ?? 'reserved'),
    operation,
  ];
  Object.assign(fake.tx, {
    select: () => chain([reads.shift()]),
    insert: () => ({
      values: (row: unknown) => {
        moves.push(row);
        return chain([]);
      },
    }),
    update: () => ({
      set: (row: unknown) => {
        moves.push(row);
        return chain([{ ...operation, ...(row as object) }]);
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
          ? (resolve: (value: unknown[]) => void) => {
              resolve(rows);
            }
          : () => builder,
    },
  );
  return builder;
}

const unsent = {
  storyId: 's',
  attemptId: 'a',
  executorRef: 'run-1',
  stepId: 'step-1',
  try: 1,
};
const paidStep = { ...unsent, run };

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
  const firstLock = order[0];
  assert.ok(firstLock !== undefined && firstLock >= 0);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  assert.equal((fake.moves[0] as { state: string }).state, 'released');
  assert.deepEqual(fake.moves[1], { reservedMicrousd: 0n });
});

test('releaseUnsentStep writes nothing when T2 won or Usage refuses', async () => {
  for (const [step, usage] of [
    [{ status: 'dispatched' }, {}],
    // Authorized: possibly sent, so never released.
    [{ status: 'reserved' }, { state: 'authorized' }],
    // Bound to another execution.
    [{ status: 'reserved' }, { execution: 'run-other' }],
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
  prepareWire: () =>
    Promise.resolve(wire(takeRow(texts, 'expected wire text'))),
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
  Object.assign(fake.tx, {
    select: () => chain(takeRow(reads, 'expected fence read')),
  });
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
  const stepWrites = writes(fake.statements);
  const insert = headRow(stepWrites, 'expected step insert');
  const rest = stepWrites.slice(1);
  assert.match(insert, /insert into story_play_step/);
  assert.doesNotMatch(insert, /usage_/);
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
  /** The actor's paying account is enabled. */
  payerEnabled?: boolean;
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
          usage_operation_id: USAGE_OPERATION,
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
  // Rows by table: the fence's member and attempt, Usage's operation and the payer.
  const tables: Record<string, unknown[]> = {
    story_member: [
      {
        id: 'm',
        userId: wireStep.userId,
        canAdmin: false,
        canRead: true,
        canPlay: world.member ?? true,
      },
    ],
    story_play_attempt: [
      {
        id: 'a',
        status: 'running',
        executorRef: 'run-1',
        erasurePendingAt: world.marked ? '2026-01-01' : null,
      },
    ],
    usage_operation: [
      operationRow({
        deadline: '2030-01-01T00:00:00.000Z',
        execution: 'run-1',
      }),
    ],
    usage_account: [
      {
        id: USAGE_ACCOUNT,
        userId: wireStep.userId,
        enabled: world.payerEnabled ?? true,
      },
    ],
  };
  const select = (projection?: object) => ({
    from: (table: Table) =>
      chain([...selectedRows(projection, tables[getTableName(table)] ?? [])]),
  });
  Object.assign(fake.tx, {
    select,
    selectDistinctOn: (_on: unknown, projection?: object) => select(projection),
  });
  let lost = world.loseCommits ?? 0;
  const db = {
    transaction: async <T>(run: (t: Tx) => Promise<T>) => {
      const value = await run(fake.tx);
      log.push('commit');
      if (lost > 0) {
        lost -= 1;
        throw new Error('connection lost');
      }
      return value;
    },
  } as unknown as Db;
  const calls: unknown[] = [];
  const call =
    <T>(name: string, result: T) =>
     (_tx: unknown, _fin: unknown, input: unknown) => {
      log.push(name);
      calls.push(input);
      return Promise.resolve(result)
    };
  const find = (pattern: RegExp) =>
    fake.statements.filter((s) => pattern.test(s));
  return { ...fake, db, log, call, calls, find };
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
  ...paidStep,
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
      lockPayer: fake.call('payer', {}) as never,
      reserveAttempt: fake.call('reserve', result) as never,
    },
    { ...t1Input, ...input },
  );
}
const reservedByUsage = { status: 'reserved', attemptId: usageAttemptId };

test('T1 reserves the quote under the locks and stores the binding with the step', async () => {
  const fake = moneyFake();
  const result = await t1(fake, reservedByUsage);
  assert.ok(result.status === 'committed' && result.value.kind === 'reserved');
  assert.deepEqual(fake.log, ['payer', 'reserve', 'commit']);
  // Usage reserves the quoted amount for the binding's dispatch key, under the executor.
  const { binding, quote } = result.value;
  assert.deepEqual(fake.calls[1], {
    operationId: USAGE_OPERATION,
    execution: 'run-1',
    attemptKey: binding.physicalDispatchKey,
    source: 'llm',
    provider: 'provider',
    item: 'model',
    amountMicrousd: BigInt(quote.boundMicrousd),
  });
  const order = [
    /pg_advisory_xact_lock\(/,
    /pg_advisory_xact_lock_shared/,
    /for no key update of a/,
    /insert into story_play_step/,
  ].map((p) => fake.statements.findIndex((s) => p.test(s)));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? -1)));
  const insert = headRow(
    fake.find(/insert into story_play_step/),
    'expected reserved insert',
  );
  assert.match(insert, /'reserved'/);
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
    await t1(refused, { status: 'denied', reason: 'envelope_exceeded' }),
    {
      status: 'committed',
      value: { kind: 'refused', reason: 'envelope_exceeded' },
    },
  );
  assert.deepEqual(writes(refused.statements), []);

  // Story Play's own authority check: the payer can no longer spend.
  const disabled = moneyFake({ payerEnabled: false });
  assert.deepEqual(await t1(disabled, reservedByUsage), {
    status: 'committed',
    value: { kind: 'refused', reason: 'payer_disabled' },
  });
  assert.ok(!disabled.log.includes('reserve'));
  assert.deepEqual(writes(disabled.statements), []);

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
    status: 'existing',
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
const SENT_BYTES = new TextEncoder().encode('the bound request');

function t2(fake: ReturnType<typeof moneyFake>, decision: object) {
  return authorizeStep(
    fake.db,
    {
      usage: {
        lockPayer: fake.call('payer', {}) as never,
        authorizeAttempt: fake.call('authorize', decision) as never,
        releaseAttempt: fake.call('release', { status: 'released' }) as never,
      },
    },
    {
      ...paid,
      binding: {
        operationId: USAGE_OPERATION,
        deadline: '2029-01-01T00:00:00.000Z',
        execution: {
          bytesDigest: createHash('sha256').update(SENT_BYTES).digest('hex'),
        },
      } as never,
      signal: new AbortController().signal,
    },
  );
}
const authorized = { status: 'authorized' };

test('T2 makes a one-use send permit only after the commit', async () => {
  const fake = moneyFake({ step: reservedRow });
  const result = await t2(fake, authorized);
  assert.ok(result.kind === 'authorized');
  assert.deepEqual(fake.log, ['payer', 'authorize', 'commit']);
  assert.equal(fake.find(/status = 'dispatched'/).length, 1);
  const signal = new AbortController().signal;
  // One send per authorization: the bound bytes once, then never again.
  assert.deepEqual(consumePermit(result.permit, signal, SENT_BYTES), {
    status: 'consumed',
  });
  assert.deepEqual(consumePermit(result.permit, signal, SENT_BYTES), {
    status: 'denied',
  });
  // Other bytes spend the permit and are refused.
  const other = await t2(moneyFake({ step: reservedRow }), authorized);
  assert.ok(other.kind === 'authorized');
  const altered = new TextEncoder().encode('other bytes');
  assert.deepEqual(consumePermit(other.permit, signal, altered), {
    status: 'denied',
  });
  assert.deepEqual(consumePermit(other.permit, signal, SENT_BYTES), {
    status: 'denied',
  });
});

test('T2 releases without a permit on an erased input, a lost authority or any Usage refusal', async () => {
  const erased = moneyFake({ step: reservedRow, erased: true });
  assert.deepEqual(await t2(erased, authorized), {
    kind: 'refused',
    reason: 'content-erased',
  });
  assert.deepEqual(erased.log, ['payer', 'release', 'commit']);

  // Marked with every input still live: the same release, and no new dispatch.
  const marked = moneyFake({ step: reservedRow, marked: true });
  assert.deepEqual(await t2(marked, authorized), {
    kind: 'refused',
    reason: 'content-erased',
  });
  assert.deepEqual(marked.log, ['payer', 'release', 'commit']);

  // A revoked participant or a disabled payer is refused by Story Play before Usage.
  for (const [world, reason] of [
    [{ member: false }, 'participant_revoked'],
    [{ payerEnabled: false }, 'payer_disabled'],
  ] as const) {
    const lost = moneyFake({ step: reservedRow, ...world });
    assert.deepEqual(await t2(lost, authorized), { kind: 'refused', reason });
    assert.deepEqual(lost.log, ['payer', 'release', 'commit']);
  }

  // Usage refuses; nothing stays reserved.
  const busy = moneyFake({ step: reservedRow });
  assert.deepEqual(await t2(busy, { status: 'denied', reason: 'live_busy' }), {
    kind: 'refused',
    reason: 'live_busy',
  });
  assert.deepEqual(busy.log, ['payer', 'authorize', 'release', 'commit']);
});

test('T2 gives no permit when the step cannot follow or the commit is unknown', async () => {
  const stuck = moneyFake({ step: reservedRow, moved: false });
  assert.deepEqual(await t2(stuck, authorized), { kind: 'not_reserved' });
  assert.ok(!stuck.log.includes('commit'));

  const lost = moneyFake({ step: reservedRow, loseCommits: 1 });
  assert.deepEqual(await t2(lost, authorized), { kind: 'commit_unknown' });

  const sent = moneyFake({ step: { ...reservedRow, status: 'dispatched' } });
  assert.deepEqual(await t2(sent, authorized), { kind: 'not_reserved' });
  assert.ok(!sent.log.includes('authorize'));
});

function b(fake: ReturnType<typeof moneyFake>, settled: object) {
  return settleStep(
    fake.db,
    {
      ...paid,
      binding: { execution: {} } as never,
      observedAt: '2028-01-01T00:00:00.000Z',
      evidence: {
        providerEffectId: 'gen',
        amountLexeme: '0.001',
        measurements: [{ state: 'known', name: 'input_tokens', value: '3' }],
      },
      outcome: { status: 'answer', resultDigest: 'd' },
    },
    { settleAttempt: fake.call('settle', settled) as never },
  );
}
const dispatchedRow = {
  status: 'dispatched',
  reason: null,
  usage_attempt_id: usageAttemptId,
};
const applied = { status: 'settled', flags: [] };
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
  // A scripted known amount with the effect identity is a charge.
  assert.deepEqual(live.calls, [
    {
      attemptId: usageAttemptId,
      outcome: {
        kind: 'charged',
        costUsd: '0.001',
        effectId: 'gen',
        measurements: { input_tokens: 3 },
      },
    },
  ]);

  const erased = moneyFake({ step: dispatchedRow, erased: true });
  assert.deepEqual(
    await b(erased, applied),
    stored('failed', 'content-erased'),
  );
  assert.ok(erased.log.includes('settle'));
  assert.equal(erased.find(/set class = 'authoritative'/).length, 0);
});

test('B on a marked attempt books the charge and promotes nothing', async () => {
  const marked = moneyFake({ step: dispatchedRow, marked: true });
  assert.deepEqual(
    await b(marked, applied),
    stored('failed', 'content-erased'),
  );
  assert.ok(marked.log.includes('settle'));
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
    await b(done, { status: 'settled', flags: ['amount_conflict'] }),
    stored('answer', null, 'held'),
  );
  assert.deepEqual(writes(done.statements), []);

  const refused = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await b(refused, { status: 'denied', reason: 'not_authorized' }),
    {
      status: 'committed',
      value: { kind: 'refused', reason: 'not_authorized' },
    },
  );
  assert.deepEqual(writes(refused.statements), []);

  const lost = moneyFake({ step: dispatchedRow, loseCommits: 2 });
  assert.deepEqual(await b(lost, applied), { status: 'commitUnknown' });
  assert.equal(lost.log.filter((c) => c === 'settle').length, 2);
});

test('B records held and unresolved financial dispositions without promoting a result', async () => {
  for (const flag of ['amount_conflict', 'effect_conflict']) {
    const held = moneyFake({ step: dispatchedRow });
    assert.deepEqual(
      await b(held, { status: 'settled', flags: [flag] }),
      stored('failed', 'settled-held', 'held'),
    );
    assert.equal(held.find(/set class = 'authoritative'/).length, 0);
  }

  // An overrun is booked in full, so it is consistent.
  const overrun = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await b(overrun, { status: 'settled', flags: ['overrun'] }),
    stored('answer', null),
  );

  const uncertain = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await b(uncertain, { status: 'held', flags: ['unknown_outcome'] }),
    stored('unknown', 'financial-settlement-unresolved', 'unresolved'),
  );
  assert.equal(uncertain.find(/set class = 'authoritative'/).length, 0);
});

test('an early effect id is reported as unknown and leaves the step dispatched', async () => {
  const fake = moneyFake({ step: dispatchedRow });
  assert.deepEqual(
    await recordEffectId(
      fake.db,
      {
        ...paid,
        stepId: 'step-1',
        try: 1,
        binding: { execution: {} } as never,
        observedAt: '2028-01-01T00:00:00.000Z',
        providerEffectId: 'gen',
      },
      {
        settleAttempt: fake.call('settle', {
          status: 'held',
          flags: ['unknown_outcome'],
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
  assert.deepEqual(fake.calls, [
    {
      attemptId: usageAttemptId,
      outcome: { kind: 'unknown', effectId: 'gen' },
    },
  ]);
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
