// Specification: what a reported outcome of an authorized call records (USG-22 to USG-28, USG-32,
// USG-68), over a scripted driver. Statements are asserted by what they write, never by exact text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '../../src/db/tables/index.js';
import { moveMeters } from '../../src/meters.js';
import { acknowledgeFlag, settleAttempt } from '../../src/settlement.js';
import type { Outcome } from '../../src/inputs.js';
import { financeTransaction } from '../../src/transaction.js';

const ATTEMPT = '00000000-0000-4000-8000-0000000000a1';
const OPERATION = '00000000-0000-4000-8000-0000000000a2';
const ACCOUNT = '00000000-0000-4000-8000-0000000000a3';
const METER = '00000000-0000-4000-8000-0000000000a4';
const route = { source: 'llm', provider: 'openrouter', item: 'model' };

type Values = Record<string, unknown>;

/** Usage's own computed column of an operation. */
const EXPIRED = '"deadline" <= now()';

interface Ledger {
  /** The attempt's stored columns; undefined: no such attempt. */
  attempt?: Values | undefined;
  /** Whether another attempt already holds the effect identity. */
  claimed?: boolean;
  openFlags?: readonly string[];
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
    'insert into "usage_flag"',
    /^update "usage_flag" set .* where \("usage_flag"."attempt_id" = \$\d+ and "usage_flag"."kind" = \$/,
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
      optional: ledger.claimed !== true,
      answer: ledger.claimed ? [{ id: 'another' }] : [],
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
                  settled_microusd: String(statement.values[0]),
                  reserved_microusd: String(statement.values[1]),
                },
              ],
        )(statement),
    },
    {
      statement: 'from "usage_flag"',
      values: [ATTEMPT],
      optional: ledger.openFlags === undefined,
      answer: (ledger.openFlags ?? []).map((kind) => ({ kind })),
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
  authorized({ state: 'settled', cost_usd: '0.01', ...values });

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

const charged = (values: Partial<Extract<Outcome, { kind: 'charged' }>>) => ({
  kind: 'charged' as const,
  costUsd: '0.01',
  effectId: 'gen-1',
  ...values,
});

test('USG-22 a charge books its exact cost and basis and returns the rest of the reservation', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized(), metered: '10001' },
    charged({ costUsd: '0.0100004' }),
  );
  assert.deepEqual(answer, { status: 'settled', flags: [] });
  for (const value of ['settled', 'gen-1', '0.0100004', '10001', 'reported']) {
    assert.ok(holds(booked(statements), value), value);
  }
  const moved = writesTo(statements, 'usage_allocation')[0];
  assert.ok(holds(moved, 10001));
  assert.ok(holds(moved, 0));
  assert.equal(writesTo(statements, 'usage_settlement').length, 1);
  // The day's settled money moves in the same transaction (USG-38).
  assert.ok(statements.some((s) => s.text.includes('update usage_meter_day')));
});

test('USG-68 only an estimate with the provider’s identity is left to be read again', async () => {
  for (const [outcome, queued] of [
    [charged({ basis: 'estimated' }), true],
    [charged({ basis: 'estimated', effectId: null }), false],
    [charged({}), false],
  ] as const) {
    const { statements } = await settle({ attempt: authorized() }, outcome);
    assert.equal(
      booked(statements)?.text.includes('"reconcile_after" = now()'),
      queued,
    );
  }
});

test('USG-25 a cost above the reservation is booked in full and flags the attempt overrun', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized(), openFlags: ['overrun'] },
    charged({ costUsd: '0.05' }),
  );
  assert.deepEqual(answer, { status: 'settled', flags: ['overrun'] });
  assert.ok(holds(booked(statements), 50000));
  assert.ok(
    writesTo(statements, 'usage_flag').some((s) => holds(s, 'overrun')),
  );
});

test('USG-26 an identity another attempt holds settles without it', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized(), claimed: true },
    charged({}),
  );
  assert.deepEqual(answer, { status: 'settled', flags: [] });
  assert.ok(holds(booked(statements), 'settled'));
  assert.ok(!holds(booked(statements), 'gen-1'));
});

test('USG-24 an unknown outcome keeps the reservation held, flags it and keeps the identity it names', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized(), openFlags: ['unknown_outcome'] },
    { kind: 'unknown', effectId: 'gen-1' },
  );
  assert.deepEqual(answer, { status: 'held', flags: ['unknown_outcome'] });
  assert.ok(holds(booked(statements), 'gen-1'));
  assert.ok(!holds(booked(statements), 'settled'));
  assert.equal(writesTo(statements, 'usage_allocation').length, 0);
});

test('USG-23 a zero charge needs the provider’s identity for the effect', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized() },
    { kind: 'not_charged', effectId: null },
  );
  assert.deepEqual(answer, { status: 'denied', reason: 'evidence_required' });
  assert.equal(booked(statements), undefined);
});

test('USG-28 only an authorized attempt settles', async () => {
  for (const [ledger, reason] of [
    [{ attempt: authorized({ state: 'reserved' }) }, 'not_authorized'],
    [{}, 'attempt_missing'],
  ] as const) {
    const { answer, statements } = await settle(ledger, charged({}));
    assert.deepEqual(answer, { status: 'denied', reason });
    assert.equal(booked(statements), undefined);
  }
});

test('USG-27 an estimate adds only the identity an estimated attempt lacks', async () => {
  const estimate = charged({ basis: 'estimated' });
  const lacking = settled({ cost_basis: 'estimated' });
  const added = await settle({ attempt: lacking }, estimate);
  assert.deepEqual(added.answer, { status: 'settled', flags: [] });
  assert.ok(holds(booked(added.statements), 'gen-1'));
  assert.ok(!holds(booked(added.statements), '0.01'));
  for (const ledger of [
    { attempt: lacking, claimed: true },
    { attempt: settled({ cost_basis: 'reported' }) },
    { attempt: settled({ cost_basis: 'estimated', effect_id: 'gen-0' }) },
  ]) {
    const { statements } = await settle(ledger, estimate);
    assert.equal(booked(statements), undefined);
    assert.equal(writesTo(statements, 'usage_settlement').length, 0);
  }
});

test('USG-22 contradicting identities leave the attempt with none and nothing to read', async () => {
  const { statements } = await settle(
    { attempt: authorized({ effect_id: 'gen-1' }) },
    {
      ...charged({ basis: 'estimated', effectId: null }),
      contradictoryEffect: true,
    },
  );
  assert.equal(setTo(booked(statements), 'effect_id'), null);
  assert.equal(setTo(booked(statements), 'reconcile_after'), null);
});

test('USG-27 a reported result on an estimate adds the identity it lacks and moves no total', async () => {
  const { statements } = await settle(
    { attempt: settled({ cost_basis: 'estimated' }) },
    charged({ costUsd: '0.02' }),
  );
  const update = booked(statements);
  assert.equal(setTo(update, 'effect_id'), 'gen-1');
  assert.ok(update?.text.includes('"reconcile_after" = now()'));
  assert.ok(!holds(update, '0.02'));
  assert.equal(writesTo(statements, 'usage_allocation').length, 0);
  assert.equal(writesTo(statements, 'usage_settlement').length, 1);
  assert.equal(writesTo(statements, 'usage_flag').length, 0);
});

test('USG-27 an unknown report about a settled attempt changes nothing', async () => {
  const { answer, statements } = await settle(
    { attempt: settled({ cost_basis: 'estimated' }) },
    { kind: 'unknown', effectId: 'gen-1' },
  );
  assert.deepEqual(answer, { status: 'settled', flags: [] });
  assert.equal(booked(statements), undefined);
  assert.equal(writesTo(statements, 'usage_settlement').length, 0);
});

test('USG-27 a different reported cost is recorded, never applied, and flags only a reported attempt', async () => {
  for (const [basis, flagged] of [
    ['reported', 1],
    ['estimated', 0],
  ] as const) {
    const { statements } = await settle(
      { attempt: settled({ cost_basis: basis, effect_id: 'gen-1' }) },
      charged({ costUsd: '0.02' }),
    );
    assert.equal(booked(statements), undefined);
    assert.equal(writesTo(statements, 'usage_settlement').length, 1);
    assert.equal(writesTo(statements, 'usage_flag').length, flagged);
  }
  const same = await settle(
    { attempt: settled({ cost_basis: 'reported', effect_id: 'gen-1' }) },
    charged({}),
  );
  assert.equal(writesTo(same.statements, 'usage_settlement').length, 0);
});

test('USG-23 a zero charge with the provider’s identity settles at zero and returns the reservation', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized() },
    { kind: 'not_charged', effectId: 'gen-1' },
  );
  assert.deepEqual(answer, { status: 'settled', flags: [] });
  assert.ok(holds(booked(statements), 0));
  assert.ok(holds(writesTo(statements, 'usage_allocation')[0], 0));
  // The operation is open: what it holds is unchanged, so no meter moves.
  assert.ok(!statements.some((s) => s.text.includes('usage_meter')));
});

test('USG-38 releasing a closed operation’s reservation at zero cost moves held money only', async () => {
  const { statements } = await settle(
    { attempt: authorized(), closed: true },
    { kind: 'not_charged', effectId: 'gen-1' },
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

test('USG-24 an unknown outcome that names no identity writes none', async () => {
  const { answer, statements } = await settle(
    { attempt: authorized(), openFlags: ['unknown_outcome'] },
    { kind: 'unknown' },
  );
  assert.deepEqual(answer, { status: 'held', flags: ['unknown_outcome'] });
  assert.equal(booked(statements), undefined);
  assert.equal(writesTo(statements, 'usage_settlement').length, 1);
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
  for (const [lost, message] of [
    ['operation', /without its operation/],
    ['allocation', /without its allocation/],
    ['update', /allocation was not updated/],
  ] as const) {
    const { db, statements } = serverOf({ attempt: authorized(), lost });
    await assert.rejects(
      financeTransaction(db, (tx, fin) =>
        settleAttempt(tx, fin, { attemptId: ATTEMPT, outcome: charged({}) }),
      ),
      message,
    );
    assert.ok(statements.some((s) => /^rollback/i.test(s.text)));
  }
});

test('USG-38 a position that did not exist before counts whole in every scope', async () => {
  const { db, statements } = scriptedDatabase([
    { statement: 'insert into usage_meter' },
    { statement: 'update usage_meter m' },
  ]);
  await db.transaction((tx) =>
    moveMeters(tx, {
      op: {
        id: OPERATION,
        mode: 'scripted',
        accountId: OPERATION,
        openedDay: '2026-06-01',
      },
      route,
      before: undefined,
      after: { held: 24000n, settled: 0n },
    }),
  );
  const moved = statements.filter((s) =>
    s.text.includes('update usage_meter m'),
  );
  assert.equal(moved.length, 2);
  assert.ok(moved.every((s) => holds(s, 24000)));
});

async function acknowledge(
  flag: 'overrun',
  updated: boolean,
  known: boolean,
  operatorId = 'operator',
) {
  const { db } = scriptedDatabase([
    { statement: 'lock_timeout', answer: [{ previous: '0' }] },
    { statement: 'pg_advisory_xact_lock' },
    {
      statement: 'update "usage_flag"',
      values: [ATTEMPT, flag],
      optional: true,
      answer: updated ? [{ kind: flag }] : [],
    },
    {
      statement: 'from "usage_flag"',
      values: [ATTEMPT, flag],
      optional: true,
      answer: known ? [{ kind: flag }] : [],
    },
  ]);
  const result = await financeTransaction(db, (tx, fin) =>
    acknowledgeFlag(tx, fin, {
      attemptId: ATTEMPT,
      flag,
      operatorId,
      reason: 'checked',
    }),
  );
  assert.equal(result.status, 'committed');
  return result.value;
}

test('USG-32 an operator acknowledges an open or acknowledged flag; a flag that does not exist is refused', async () => {
  const acknowledged = { status: 'acknowledged' };
  assert.deepEqual(await acknowledge('overrun', true, true), acknowledged);
  assert.deepEqual(await acknowledge('overrun', false, true), acknowledged);
  assert.deepEqual(await acknowledge('overrun', false, false), {
    status: 'denied',
    reason: 'flag_missing',
  });
  assert.deepEqual(await acknowledge('overrun', true, true, ''), {
    status: 'denied',
    reason: 'invalid_input',
  });
});
