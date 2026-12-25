// Specification: what recording an identity, settling, claiming, correcting and postponing write and
// refuse, and that a settlement fails as a whole (USG-22 to USG-27, USG-38, USG-73 to USG-75), over
// a scripted driver; the rules' specs prove what is decided. Statements are asserted by what they
// write, never by exact text.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import { AttemptRepository } from '../attempts/attempt.repository.js';
import { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '../../db/tables/index.js';
import { MeterRepository } from '../../allowance/meters/meter.repository.js';
import { AllocationRepository } from '../operations/allocation.repository.js';
import { OperationRepository } from '../operations/operation.repository.js';
import { denied } from '../../transaction/refusal.rules.js';
import { SettlementRepository } from './settlement.repository.js';
import type { Outcome } from './settlement.schema.js';
import { SettlementService } from './settlement.service.js';
import { financeTransaction } from '../../../test/fixtures/funded.js';
import {
  ACCOUNT,
  ATTEMPT,
  CLOCK,
  METER,
  METERS,
  OPERATION,
  allocationRow,
  attemptRow,
  operationRow,
  reads,
  route,
  under,
  writtenTo,
} from '../../../test/fixtures/scripted-ledger.js';

const service = new SettlementService(
  new SettlementRepository(),
  new AttemptRepository(),
  new OperationRepository(),
  new AllocationRepository(new MeterRepository()),
  new DatabaseClockRepository(),
);
const recordEffect = service.recordEffect.bind(service);
const settleAttempt = service.settleAttempt.bind(service);
const claimReconciliations = service.claimReconciliations.bind(service);
const correctAttempt = service.correctAttempt.bind(service);
const postponeReconciliation = service.postponeReconciliation.bind(service);

type Values = Record<string, unknown>;

/** Usage's own computed column of an operation. */
const EXPIRED = '"deadline" <= now()';

interface Ledger {
  /** The attempt's stored columns; undefined: no such attempt. */
  attempt?: Values | undefined;
  /** The settled change each moved meter reports; none moved when absent. */
  metered?: string;
  /** Whether the operation is already closed. */
  closed?: boolean;
  /** A row the ledger has lost: the attempt's operation, its allocation or the allocation's update. */
  lost?: 'operation' | 'allocation' | 'update';
}

/** What Usage issues whether or not a settlement reaches it: its lock, and the rows it writes. */
const BACKGROUND: readonly ExpectedStatement[] = [
  { statement: 'lock_timeout', answer: [{ previous: '0' }] },
  { statement: 'pg_advisory_xact_lock' },
  ...[
    // The attempt itself, found by its id and nothing else.
    /^update "usage_attempt" set .* where "usage_attempt"."id" = \$\d+$/,
    'insert into "usage_settlement"',
  ].map((statement) => ({ statement, values: [ATTEMPT], optional: true })),
  // Usage's meters of the payer.
  { statement: 'insert into usage_meter (', values: [ACCOUNT], optional: true },
  {
    statement: 'insert into usage_meter_day',
    values: [METER],
    optional: true,
  },
  { statement: 'update usage_meter_day', values: [METER], optional: true },
  {
    statement: 'update usage_limit_window',
    values: [OPERATION, ...Object.values(route)],
    optional: true,
  },
];

function serverOf(ledger: Ledger) {
  const allocation = storedRow(usageAllocation, {
    operation_id: OPERATION,
    ...route,
    cap_microusd: '200000',
    settled_microusd: '0',
    reserved_microusd: '24000',
  });
  const operation = {
    ...storedRow(usageOperation, {
      id: OPERATION,
      account_id: ACCOUNT,
      mode: 'scripted',
      opened_day: '2026-06-01',
      closed_at: ledger.closed ? '2026-06-02' : null,
    }),
    [EXPIRED]: false,
  };
  return scriptedDatabase([
    {
      statement: 'from "usage_attempt" where ("usage_attempt"."provider"',
      values: [route.provider, 'gen-1', ATTEMPT],
      optional: true,
    },
    {
      statement: 'from "usage_attempt"',
      values: [ATTEMPT],
      optional: ledger.attempt === undefined,
      answer: storedRows(
        ledger.attempt ? [storedRow(usageAttempt, ledger.attempt)] : [],
      ),
    },
    {
      statement: 'from "usage_operation"',
      values: [OPERATION],
      optional: ledger.closed !== true && ledger.lost !== 'operation',
      answer: storedRows(ledger.lost === 'operation' ? [] : [operation]),
    },
    {
      statement: 'from "usage_allocation"',
      values: [OPERATION, ...Object.values(route)],
      optional: ledger.lost !== 'allocation',
      answer: storedRows(ledger.lost === 'allocation' ? [] : [allocation]),
    },
    {
      statement: 'update "usage_allocation"',
      values: [OPERATION, ...Object.values(route)],
      optional: ledger.lost !== 'update',
      // The row as moved, so the meters see the difference.
      answer: (statement) =>
        storedRows(
          ledger.lost === 'update'
            ? []
            : [
                {
                  ...allocation,
                  settled_microusd: String(
                    setTo(statement, 'settled_microusd'),
                  ),
                  // A correction leaves what is reserved.
                  ...(statement.text.includes('"reserved_microusd" = $') && {
                    reserved_microusd: String(
                      setTo(statement, 'reserved_microusd'),
                    ),
                  }),
                },
              ],
        )(statement),
    },
    // The platform's meters, then the payer's.
    ...[
      { statement: /^update usage_meter m .*account_id is null/, payer: [] },
      {
        statement: /^update usage_meter m .*m.account_id = \$/,
        payer: [ACCOUNT],
      },
    ].map(({ statement, payer }) => ({
      statement,
      values: ['scripted', ...payer],
      optional: ledger.metered === undefined,
      answer: ledger.metered ? [{ id: METER, settled: ledger.metered }] : [],
    })),
    ...BACKGROUND,
  ]);
}

const authorized = (values: Values = {}): Values => ({
  id: ATTEMPT,
  operation_id: OPERATION,
  ...route,
  state: 'authorized',
  amount_microusd: '24000',
  ...values,
});

const settled = (values: Values): Values =>
  authorized({
    state: 'settled',
    cost_usd: '0.01',
    cost_microusd: '10000',
    ...values,
  });

async function settle(ledger: Ledger, outcome: Outcome) {
  const { db, statements } = serverOf(ledger);
  const result = await financeTransaction(db, (tx, fin) =>
    settleAttempt(tx, fin, { attemptId: ATTEMPT, outcome }),
  );
  assert.equal(result.status, 'committed');
  return { answer: result.value, statements };
}

const writesTo = (
  statements: readonly Statement[],
  table: string,
): Statement[] =>
  statements.filter((s) =>
    new RegExp(`^(update|insert into) "${table}"`).test(s.text),
  );

const booked = (statements: readonly Statement[]) =>
  writesTo(statements, 'usage_attempt')[0];

const holds = (statement: Statement | undefined, value: unknown) =>
  statement?.values.map(String).includes(String(value)) ?? false;

/** The value a statement sets a column to; absent when it does not set it by parameter. */
const setTo = (statement: Statement | undefined, column: string): unknown => {
  const place = statement?.text.match(
    new RegExp(`"${column}" = \\$(\\d+)`),
  )?.[1];
  return place === undefined ? 'absent' : statement?.values[Number(place) - 1];
};

const charged = (values: Partial<Outcome>): Outcome => ({
  costUsd: '0.01',
  effectId: 'gen-1',
  ...values,
});

test('USG-22 a charge books its exact cost and basis and returns the rest of the reservation', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized(), metered: '10001' },
    charged({ costUsd: '0.0100004' }),
  );
  assert.deepEqual(answer, { status: 'settled', warnings: [] });
  for (const value of ['settled', 'gen-1', '0.0100004', '10001', 'reported']) {
    assert.ok(holds(booked(statements), value), value);
  }
  assert.equal(setTo(booked(statements), 'reconcile_after'), null);
  const moved = writesTo(statements, 'usage_allocation')[0];
  assert.ok(holds(moved, 10001));
  assert.ok(holds(moved, 0));
  assert.equal(writesTo(statements, 'usage_settlement').length, 1);
  // The day's settled money moves in the same transaction (USG-38).
  assert.ok(statements.some((s) => s.text.includes('update usage_meter_day')));
});

test('USG-24 an early identity is written to its attempt alone and moves no money', async () => {
  const { db, statements } = serverOf({ attempt: authorized() });
  const result = await financeTransaction(db, (tx, fin) =>
    recordEffect(tx, fin, { attemptId: ATTEMPT, effectId: 'gen-1' }),
  );
  assert.deepEqual(result, {
    status: 'committed',
    value: { status: 'recorded' },
  });
  assert.equal(setTo(booked(statements), 'effect_id'), 'gen-1');
  assert.equal(writesTo(statements, 'usage_allocation').length, 0);
  assert.equal(writesTo(statements, 'usage_settlement').length, 0);
});

test('USG-27 USG-74 a reported result on an estimate moves its cost and total by the difference, with who reported it', async () => {
  const { answer, statements } = await settle(
    {
      attempt: settled({ cost_basis: 'estimated' }),
      metered: '10000',
    },
    charged({ costUsd: '0.02', measurements: { input_tokens: 12 } }),
  );
  assert.deepEqual(answer, { status: 'settled', warnings: [] });
  const update = booked(statements);
  assert.equal(setTo(update, 'effect_id'), 'gen-1');
  assert.equal(setTo(update, 'cost_basis'), 'reported');
  assert.ok(holds(update, '{"input_tokens":12}'));
  assert.equal(setTo(update, 'reconcile_after'), null);
  assert.ok(holds(writesTo(statements, 'usage_allocation')[0], 10_000));
  const [entry, ...more] = writesTo(statements, 'usage_settlement');
  assert.equal(more.length, 0);
  assert.ok(holds(entry, 10_000) && holds(entry, 'runtime'));
});

test('USG-27 an estimated report names the effect an estimate lacks, moves no money and has its record read', async () => {
  const { answer, statements } = await settle(
    { attempt: settled({ cost_basis: 'estimated' }) },
    charged({ basis: 'estimated' }),
  );
  assert.deepEqual(answer, { status: 'settled', warnings: [] });
  assert.equal(setTo(booked(statements), 'effect_id'), 'gen-1');
  assert.match(booked(statements)?.text ?? '', /"reconcile_after" = now\(\)/);
  assert.equal(writesTo(statements, 'usage_allocation').length, 0);
  assert.equal(writesTo(statements, 'usage_settlement').length, 0);
});

test('USG-46 a settlement or an identity of no attempt, or out of bounds, refuses and writes nothing', async () => {
  const missing = await settle({}, charged({}));
  assert.deepEqual(missing.answer, {
    status: 'denied',
    reason: 'attempt_missing',
  });
  for (const [effectId, reason] of [
    ['gen-1', 'attempt_missing'],
    ['', 'invalid_input'],
  ] as const) {
    const { db, statements } = serverOf({});
    assert.deepEqual(
      await financeTransaction(db, (tx, fin) =>
        recordEffect(tx, fin, { attemptId: ATTEMPT, effectId }),
      ),
      { status: 'committed', value: { status: 'denied', reason } },
    );
    assert.equal(booked(statements), undefined);
  }
});

test('USG-27 a report that contradicts or repeats a settled attempt writes nothing', async () => {
  for (const [basis, effect, costUsd] of [
    ['reported', 'gen-1', '0.02'],
    ['estimated', 'gen-0', '0.02'],
    ['reported', 'gen-1', '0.01'],
  ] as const) {
    const { statements } = await settle(
      { attempt: settled({ cost_basis: basis, effect_id: effect }) },
      charged({ costUsd }),
    );
    assert.ok(!statements.some((s) => /^\s*(update|insert)/i.test(s.text)));
  }
});

test('USG-22 a cost of zero settles at zero and returns the reservation', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized() },
    charged({ costUsd: '0' }),
  );
  assert.deepEqual(answer, { status: 'settled', warnings: [] });
  assert.ok(holds(booked(statements), 0));
  assert.ok(holds(writesTo(statements, 'usage_allocation')[0], 0));
  // The operation is open: what it holds is unchanged, so no meter moves.
  assert.ok(!statements.some((s) => s.text.includes('usage_meter')));
});

test('USG-38 releasing a closed operation’s reservation at zero cost moves held money only', async () => {
  const { statements } = await settle(
    { attempt: authorized(), closed: true },
    charged({ costUsd: '0' }),
  );
  const sent = (part: string) => statements.some((s) => s.text.includes(part));
  assert.ok(sent('update usage_meter m'));
  assert.ok(!sent('usage_meter_day'));
  assert.ok(!sent('usage_limit_window'));
});

test('USG-22 a charge keeps the measurements and price list it was rated with', async () => {
  const { statements } = await settle(
    { attempt: authorized() },
    charged({
      basis: 'estimated',
      measurements: { input_tokens: 12 },
      priceList: { input: 150 },
    }),
  );
  const record = writesTo(statements, 'usage_settlement')[0];
  assert.ok(holds(record, '{"input_tokens":12}'));
  assert.ok(holds(record, '{"input":150}'));
});

test('USG-25 an overrun or a closed operation gives no room back beyond what was reserved', async () => {
  for (const [ledger, costUsd, micro] of [
    [{ attempt: authorized() }, '0.3', 300_000],
    [{ attempt: authorized(), closed: true }, '0.01', 10_000],
  ] as const) {
    const { answer, statements } = await settle(ledger, charged({ costUsd }));
    assert.equal('status' in answer && answer.status, 'settled');
    // The whole cost is booked and only the reservation of this attempt is returned.
    const moved = writesTo(statements, 'usage_allocation')[0];
    assert.deepEqual(moved?.values.slice(0, 2).map(String), [
      String(micro),
      '0',
    ]);
    assert.ok(
      statements.some(
        (s) => s.text.includes('update usage_meter m') && holds(s, micro),
      ),
    );
  }
});

test('USG-46 a report outside the bounds refuses and writes nothing', async () => {
  for (const [ledger, costUsd] of [
    [{}, 'not money'],
    [{ attempt: authorized() }, `1${'0'.repeat(20)}`],
  ] as const) {
    const { answer, statements } = await settle(ledger, charged({ costUsd }));
    assert.deepEqual(answer, { status: 'denied', reason: 'invalid_input' });
    assert.equal(booked(statements), undefined);
  }
});

test('USG-38 a settlement that cannot move what it holds fails as a whole', async () => {
  const estimate = settled({ cost_basis: 'estimated' });
  for (const [attempt, lost, message] of [
    [authorized(), 'operation', /without its operation/],
    [authorized(), 'allocation', /without its allocation/],
    [authorized(), 'update', /allocation was not updated/],
    [estimate, 'allocation', /without its operation or allocation/],
  ] as const) {
    const { db, statements } = serverOf({ attempt, lost });
    await assert.rejects(
      financeTransaction(db, (tx, fin) =>
        settleAttempt(tx, fin, { attemptId: ATTEMPT, outcome: charged({}) }),
      ),
      message,
    );
    assert.ok(statements.some((s) => /^rollback/i.test(s.text)));
  }
});

const estimated = {
  state: 'settled',
  cost_usd: '0.0001',
  cost_microusd: '100',
  cost_basis: 'estimated',
  effect_id: 'gen-1',
  ended_at: '2026-12-22T09:00:00.000Z',
  reconcile_after: '2026-12-22T09:30:00.000Z',
};

const theAttempt = (values = {}) =>
  reads('usage_attempt', [ATTEMPT], [attemptRow({ ...estimated, ...values })]);

const claim = { provider: 'openrouter', limit: 10, claimSeconds: 60 };

const due = {
  attemptId: ATTEMPT,
  effectId: 'gen-1',
  ...route,
  host: null,
  amount: '200',
  endedAt: '2026-12-22T09:00:00.000000Z',
};

test('USG-73 a claim answers the due reads and moves them ahead of the next claim', async () => {
  const { answer, writes } = await under(
    [
      {
        statement: ' from "usage_attempt"',
        values: ['openrouter', 10],
        answer: [due],
      },
      { statement: 'update "usage_attempt"', values: [60, ATTEMPT] },
    ],
    (tx, fin) => claimReconciliations(tx, fin, claim),
  );
  assert.deepEqual(answer, {
    status: 'claimed',
    attempts: [
      {
        attemptId: ATTEMPT,
        effectId: 'gen-1',
        ...route,
        host: null,
        amountMicrousd: 200n,
        endedAt: due.endedAt,
      },
    ],
  });
  assert.equal(writes.length, 1);
  const none = await under(
    [{ statement: ' from "usage_attempt"', values: ['openrouter'] }],
    (tx, fin) => claimReconciliations(tx, fin, claim),
  );
  assert.deepEqual(none.answer, { status: 'claimed', attempts: [] });
  assert.deepEqual(none.writes, []);
});

test('USG-74 a reported cost replaces the estimate and moves the total by the difference', async () => {
  const { answer, writes } = await under(
    [
      theAttempt(),
      reads('usage_operation', [OPERATION], [operationRow()]),
      reads('usage_allocation', [OPERATION], [allocationRow()]),
      { statement: 'update "usage_attempt"', values: [ATTEMPT] },
      {
        ...reads(
          'usage_allocation',
          [],
          [allocationRow({ settled_microusd: '150' })],
        ),
        statement: 'update "usage_allocation"',
      },
      ...METERS,
      { statement: 'update usage_limit_window', values: [OPERATION] },
      { statement: 'insert into "usage_settlement"', values: [ATTEMPT] },
    ],
    (tx, fin) =>
      correctAttempt(tx, fin, { attemptId: ATTEMPT, costUsd: '0.00015' }),
  );
  assert.deepEqual(answer, {
    status: 'corrected',
    costMicrousd: 150n,
    deltaMicrousd: 50n,
  });
  assert.equal(writtenTo(writes, 'usage_attempt', 'cost_basis'), 'reported');
  assert.equal(
    writtenTo(writes, 'usage_allocation', 'settled_microusd'),
    '150',
  );
});

test('USG-74 a cost already reported is not corrected again, and an unsettled or unknown attempt never', async () => {
  const correct = (facts: ReturnType<typeof theAttempt>, costUsd = '0.0001') =>
    under([facts], (tx, fin) =>
      correctAttempt(tx, fin, { attemptId: ATTEMPT, costUsd }),
    );
  const reported = theAttempt({ cost_basis: 'reported' });
  const answers = [
    await correct(reported),
    await correct(reported, '0.5'),
    await correct(theAttempt({ state: 'authorized', cost_basis: null })),
    await correct(reads('usage_attempt', [ATTEMPT], [])),
  ];
  assert.deepEqual(
    answers.map(({ answer }) => answer),
    [
      { status: 'existing' },
      { status: 'conflict' },
      denied('not_settled'),
      denied('attempt_missing'),
    ],
  );
  assert.deepEqual(
    answers.flatMap(({ writes }) => writes),
    [],
  );
});

test('USG-75 a read without a cost is repeated later, and never for another identity', async () => {
  const postpone = (input = {}) =>
    under(
      [
        theAttempt(),
        CLOCK,
        { statement: 'update "usage_attempt"', values: [ATTEMPT] },
      ],
      (tx, fin) =>
        postponeReconciliation(tx, fin, { attemptId: ATTEMPT, ...input }),
    );
  // One hour after the end, so the next read is two hours after it.
  const later = await postpone();
  const readAfter = '2026-12-22T11:00:00.000Z';
  assert.deepEqual(later.answer, { status: 'postponed', readAfter });
  assert.equal(
    writtenTo(later.writes, 'usage_attempt', 'reconcile_after'),
    readAfter,
  );
  const never = await postpone({ otherIdentity: true });
  assert.deepEqual(never.answer, { status: 'ended' });
  assert.equal(
    writtenTo(never.writes, 'usage_attempt', 'reconcile_after'),
    'null',
  );
});

test('USG-73 input that is not valid is refused before anything is read', async () => {
  const attemptId = 'not-an-id';
  const answers = [
    await under([], (tx, fin) =>
      claimReconciliations(tx, fin, { ...claim, limit: 0 }),
    ),
    await under([], (tx, fin) =>
      correctAttempt(tx, fin, { attemptId, costUsd: '1' }),
    ),
    await under([], (tx, fin) =>
      postponeReconciliation(tx, fin, { attemptId }),
    ),
  ];
  for (const { answer } of answers) {
    assert.deepEqual(answer, denied('invalid_input'));
  }
});
