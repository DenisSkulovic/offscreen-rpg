// A ledger over a scripted driver: the rows the services read, and what Usage asks in every case.
import assert from 'node:assert/strict';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import {
  usageAccount,
  usageAllocation,
  usageAttempt,
  usageFreezeChange,
  usageOperation,
} from '../../src/db/tables/index.js';
import { financeTransaction, type FinanceLock } from './funded.js';

export const ATTEMPT = '00000000-0000-4000-8000-0000000000a1';
export const OPERATION = '00000000-0000-4000-8000-0000000000a2';
export const ACCOUNT = '00000000-0000-4000-8000-0000000000a3';
export const METER = '00000000-0000-4000-8000-0000000000a4';
export const AT = '2026-12-22T10:00:00.000000Z';
export const EXECUTION = 'exec-1';
export const route = { source: 'llm', provider: 'openrouter', item: 'model' };

type Values = Readonly<Record<string, unknown>>;

export const operationRow = (values: Values = {}) => ({
  ...storedRow(usageOperation, {
    id: OPERATION,
    task_key: 'task-1',
    account_id: ACCOUNT,
    mode: 'scripted',
    execution: EXECUTION,
    opened_day: '2026-12-22',
    max_attempts: 3,
    attempt_count: 1,
    ...Object.fromEntries(
      Object.entries(values).filter(([name]) => name !== 'expired'),
    ),
  }),
  '"deadline" <= now()': values.expired === true,
});

export const allocationRow = (values: Values = {}) =>
  storedRow(usageAllocation, {
    operation_id: OPERATION,
    ...route,
    cap_microusd: '1000',
    settled_microusd: '100',
    reserved_microusd: '200',
    ...values,
  });

export const attemptRow = (values: Values = {}) =>
  storedRow(usageAttempt, {
    id: ATTEMPT,
    operation_id: OPERATION,
    attempt_key: 'call-1',
    ...route,
    amount_microusd: '200',
    state: 'reserved',
    ...values,
  });

/** One statement answered with stored rows. */
export const reads = (
  table: string,
  values: readonly unknown[],
  rows: readonly Values[],
): ExpectedStatement => ({
  statement: ` from "${table}"`,
  values,
  answer: storedRows(rows),
});

export const LOCK: readonly ExpectedStatement[] = [
  { statement: 'lock_timeout', answer: [{ previous: '0' }] },
  { statement: 'pg_advisory_xact_lock' },
];

export const CLOCK: ExpectedStatement = {
  statement: 'clock_timestamp()',
  answer: [{ at: AT }],
};

/** The payer exists; `frozen`: whether a freeze is in force. */
export const payerFacts = (frozen = false): readonly ExpectedStatement[] => [
  reads(
    'usage_account',
    [ACCOUNT],
    [storedRow(usageAccount, { id: ACCOUNT, user_id: 'user-1' })],
  ),
  reads(
    'usage_freeze_change',
    [],
    frozen ? [storedRow(usageFreezeChange, { frozen: true, version: 1 })] : [],
  ),
];

/** The meters of the platform and the payer take what is held. */
export const METERS: readonly ExpectedStatement[] = [
  { statement: 'insert into usage_meter (', values: [ACCOUNT] },
  {
    statement: /^update usage_meter m .*account_id is null/,
    answer: [{ id: METER, settled: '0' }],
  },
  {
    statement: /^update usage_meter m .*m.account_id = \$/,
    values: [ACCOUNT],
    answer: [{ id: METER, settled: '0' }],
  },
];

/** Runs `body` under Usage's lock over exactly the expected statements; its answer and its writes. */
export async function under<T>(
  expected: readonly ExpectedStatement[],
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<{ readonly answer: T; readonly writes: readonly Statement[] }> {
  const { db, queries } = scriptedDatabase([...LOCK, ...expected]);
  const result = await financeTransaction(db, body);
  assert.ok(result.status === 'committed');
  return {
    answer: result.value,
    writes: queries().filter(({ text }) => /^\s*(insert|update) /i.test(text)),
  };
}

/** What the update of `table` sets `column` to by parameter. */
export function writtenTo(
  statements: readonly Statement[],
  table: string,
  column: string,
): string | undefined {
  const update = statements.find((s) => s.text.startsWith(`update "${table}"`));
  const place = new RegExp(`"${column}" = \\$(\\d+)`).exec(
    update?.text ?? '',
  )?.[1];
  return place === undefined
    ? undefined
    : String(update?.values[Number(place) - 1]);
}
