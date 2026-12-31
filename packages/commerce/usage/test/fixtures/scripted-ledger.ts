import { storedRow, storedRows } from '@offscreen/db/testing';
import type { ExpectedStatement, Statement } from '@offscreen/db/testing';
import {
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '../../src/db/tables/index.js';
import { listWrites } from './written-rows.js';

/** What spending reads and writes, each statement once, with the rows a case answers it with. */

type Row = Readonly<Record<string, unknown>>;

/** What a statement added to a payer's totals; null: the platform's. */
interface MovedMoney {
  readonly to: string | null;
  readonly settled: unknown;
  readonly held?: unknown;
}

/** What stands in the way of a call, and the code it is refused with. */
export interface StandingInTheWay {
  readonly code: string;
  readonly operation?: Parameters<typeof makeOperationLock>[0];
  readonly allocation?: Parameters<typeof makeAllocationLock>[0];
  readonly frozen?: Parameters<typeof makePayerReads>[0];
  readonly amountMicrousd?: bigint;
}

export const ATTEMPT = '00000000-0000-4000-8000-0000000000a1';
export const OPERATION = '00000000-0000-4000-8000-0000000000a2';
export const ACCOUNT = '00000000-0000-4000-8000-0000000000a3';
export const AT = '2026-12-22T10:00:00.000000Z';
export const DAY = '2026-12-22';
export const DEADLINE = '2026-12-23T10:00:00.000Z';
export const EXECUTION = 'exec-1';
export const ROUTE = { source: 'llm', provider: 'openrouter', item: 'model' };
const METER = '00000000-0000-4000-8000-0000000000a4';
const ROUTE_PARTS = Object.values(ROUTE);
const FREEZES =
  'order by "usage_freeze_change"."version" desc limit $' as const;

export const CLOCK_READ: ExpectedStatement = {
  statement: 'clock_timestamp()',
  answer: [{ at: AT }],
  times: 1,
};

/** The columns of an attempt that its reservation leaves to the database. */
export const UNSAID_BY_RESERVATION = {
  effect_id: 'default',
  cost_usd: 'default',
  cost_microusd: 'default',
  measurements: 'default',
  cost_basis: 'default',
  reconcile_after: 'default',
  created_at: 'default',
  authorized_at: 'default',
  ended_at: 'default',
};

/** The one update of the attempt, found by its id. */
export const ATTEMPT_UPDATE = makeWrite('update "usage_attempt"');
export const ATTEMPT_INSERT = makeWrite('insert into "usage_attempt"');
export const OPERATION_UPDATE = makeWrite('update "usage_operation"');
export const SETTLEMENT_INSERT = makeWrite('insert into "usage_settlement"');

/**
 * The meters, days and windows take what they are told. Which of them a case moves is asserted by
 * `listMoves`, so here each may go unasked.
 */
export const METER_WRITES: readonly ExpectedStatement[] = [
  { statement: 'INSERT INTO usage_meter (' },
  {
    statement: 'UPDATE usage_meter AS meter',
    // The first of the five scopes: its key, what was settled and what is held.
    answer: ({ values }: Statement) => [
      { id: METER, settled: String(values[1]) },
    ],
  },
  { statement: 'INSERT INTO usage_meter_day' },
  { statement: 'UPDATE usage_meter_day' },
  { statement: 'UPDATE usage_limit_window' },
].map((statement) => ({ ...statement, optional: true }));

/** An open operation of the account, bound to `EXECUTION`, that made one attempt of three. */
export function makeOperationRow({
  expired = false,
  ...changes
}: Row = {}): Row {
  return {
    ...storedRow(usageOperation, {
      id: OPERATION,
      task_key: 'task-1',
      account_id: ACCOUNT,
      mode: 'scripted',
      cap_microusd: '1000',
      execution: EXECUTION,
      opened_day: DAY,
      max_attempts: 3,
      attempt_count: 1,
      ...changes,
    }),
    '"deadline" <= clock_timestamp()': expired,
    'coalesce("subject_id", "story_id")': changes.subject_id ?? null,
  };
}

/** 1,000 allocated, of which 100 is settled and 200 reserved. */
export function makeAllocationRow(changes: Row = {}): Row {
  return storedRow(usageAllocation, {
    operation_id: OPERATION,
    ...ROUTE,
    cap_microusd: '1000',
    settled_microusd: '100',
    reserved_microusd: '200',
    ...changes,
  });
}

/** A call that reserved 200. */
export function makeAttemptRow(changes: Row = {}): Row {
  return storedRow(usageAttempt, {
    id: ATTEMPT,
    operation_id: OPERATION,
    attempt_key: 'call-1',
    ...ROUTE,
    amount_microusd: '200',
    state: 'reserved',
    ...changes,
  });
}

/** The operation, held until the transaction ends; none when the case names none. */
export function makeOperationLock(
  changes: Row | 'none' = {},
): ExpectedStatement {
  return makeRead(
    /from "usage_operation" where "usage_operation"."id" = \$1 for update$/,
    [OPERATION],
    changes === 'none' ? [] : [makeOperationRow(changes)],
  );
}

/** The look for the attempt of the key `call-1`. */
export function makeAttemptKeyRead(found: 'found' | 'none'): ExpectedStatement {
  return makeRead(
    /from "usage_attempt" where \(.*"attempt_key" = \$2\)$/,
    [OPERATION, 'call-1'],
    found === 'found' ? [makeAttemptRow()] : [],
  );
}

/** The attempt found by its operation, its key and its operation's execution. */
export function makeClearanceRead(rows: readonly Row[]): ExpectedStatement {
  return makeRead(
    /from "usage_attempt" inner join "usage_operation" on .* where \(.*"operation_id" = \$1 and .*"attempt_key" = \$2 and .*"execution" = \$3\)$/,
    [OPERATION, 'call-1', EXECUTION],
    rows,
  );
}

export function makeAttemptLock(changes: Row | 'none' = {}): ExpectedStatement {
  return makeRead(
    /from "usage_attempt" where "usage_attempt"."id" = \$1 for update$/,
    [ATTEMPT],
    changes === 'none' ? [] : [makeAttemptRow(changes)],
  );
}

/** The allocation of `ROUTE`, held as the operation is. */
export function makeAllocationLock(
  changes: Row | 'none' = {},
): ExpectedStatement {
  return makeRead(
    /from "usage_allocation" where \(.*"item" = \$4\) for update$/,
    [OPERATION, ...ROUTE_PARTS],
    changes === 'none' ? [] : [makeAllocationRow(changes)],
  );
}

/** The change of an allocation's money, which answers the row as it then stands. */
export function makeAllocationUpdate(changes: Row = {}): ExpectedStatement {
  return {
    statement: 'update "usage_allocation"',
    values: [OPERATION, ...ROUTE_PARTS],
    answer: (statement) => {
      const [written] = listWrites([statement]);
      const row = { ...makeAllocationRow(changes), ...written?.row };
      return storedRows([row])(statement);
    },
    times: 1,
  };
}

/** Whether the payer exists and may spend: the platform's latest freeze, then the account's own. It may, unless `refused` says what is in its way. */
export function makePayerReads(
  refused?: 'platform' | 'account' | 'missing',
): readonly ExpectedStatement[] {
  const latest = (is: boolean): readonly Row[] => [
    {
      change_id: null,
      account_id: null,
      version: 1,
      frozen: is,
      operator_id: 'operator',
      reason: 'why',
      changed_at: AT,
    },
  ];
  const platform = makeRead(
    `"account_id" is null ${FREEZES}`,
    [1],
    latest(refused === 'platform'),
  );
  const own = makeRead(
    `"account_id" = $1 ${FREEZES}`,
    [ACCOUNT, 1],
    latest(refused === 'account'),
  );
  return [
    makeRead(
      'from "usage_account" where "usage_account"."id" = $1',
      [ACCOUNT],
      refused === 'missing' ? [] : [{ id: ACCOUNT }],
    ),
    platform,
    ...(refused === 'platform' ? [] : [own]),
  ];
}

/** The payer found by its user with a plain read, as a check of headroom finds it (USG-286). */
export function makePayerFind(
  accounts: readonly Row[] = [
    { id: ACCOUNT, user_id: 'user-1', created_at: AT },
  ],
): ExpectedStatement {
  return makeRead(
    /from "usage_account" where "usage_account"\."user_id" = \$1$/,
    ['user-1'],
    accounts,
  );
}

/** The reads of a check of headroom: an unknown user is found by none, and nothing further is read. */
export function makeCheckReads(
  code: string,
  reads: readonly ExpectedStatement[],
): readonly ExpectedStatement[] {
  return code === 'payer_missing'
    ? [makePayerFind([])]
    : [makePayerFind(), ...reads];
}

/** The account's row, held while its opening counts what it has open (USG-289). */
export const ACCOUNT_HOLD: ExpectedStatement = {
  statement:
    /from "usage_account" where "usage_account"\."id" = \$1 for no key update$/,
  values: [ACCOUNT],
  answer: storedRows([{ id: ACCOUNT }]),
  times: 1,
};

/** How many operations of the account count already. */
export function makeOpenCount(counted = 0): ExpectedStatement {
  return {
    statement: 'count(*)::int AS counted',
    answer: [{ counted }],
    times: 1,
  };
}

/** What the meters, days and elapsed windows were moved by, in order. */
export function listMoves(
  statements: readonly Statement[],
): readonly MovedMoney[] {
  return statements.flatMap(({ text, values }): readonly MovedMoney[] => {
    if (text.includes('UPDATE usage_meter AS meter')) {
      const to = text.includes('account_id IS NULL') ? null : ACCOUNT;
      return [{ to, settled: values[1], held: values[2] }];
    }
    if (text.includes('UPDATE usage_meter_day')) {
      return [{ to: `day ${String(values.at(-1))}`, settled: values[1] }];
    }
    return text.includes('UPDATE usage_limit_window')
      ? [{ to: `windows of ${String(values[1])}`, settled: values[0] }]
      : [];
  });
}

/** The moves of a cost: both payers, then, when money was settled, the operation's own day and windows. */
export function makeSettledMoves({
  settled,
  held,
}: {
  readonly settled: bigint;
  readonly held: bigint;
}): readonly MovedMoney[] {
  if (settled === 0n) {
    return held === 0n ? [] : makeHeldMoves({ held });
  }
  return [
    { to: null, settled, held },
    { to: ACCOUNT, settled, held },
    // The days of all meters move in one statement.
    { to: `day ${DAY}`, settled },
    { to: `windows of ${OPERATION}`, settled },
  ];
}

/** The moves of both payers' meters alone. */
export function makeHeldMoves({
  held,
}: {
  readonly held: bigint;
}): readonly MovedMoney[] {
  return [
    { to: null, settled: 0n, held },
    { to: ACCOUNT, settled: 0n, held },
  ];
}

/** What is read of an attempt the caller may not act on. */
export function makeDisownedReads(
  code: 'execution_mismatch' | 'attempt_missing',
): readonly ExpectedStatement[] {
  return code === 'attempt_missing'
    ? [makeAttemptLock('none')]
    : [makeAttemptLock(), makeOperationLock({ execution: 'other' })];
}

export function makeRead(
  statement: string | RegExp,
  values: readonly unknown[],
  rows: readonly Row[],
): ExpectedStatement {
  return { statement, values, answer: storedRows(rows), times: 1 };
}

function makeWrite(statement: string): ExpectedStatement {
  return { statement, times: 1 };
}
