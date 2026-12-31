import { storedRow, storedRows } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { usageLimit } from '../../src/db/tables/index.js';
import {
  ACCOUNT,
  ACCOUNT_HOLD,
  AT,
  CLOCK_READ,
  DEADLINE,
  makeAllocationRow,
  makeAllocationUpdate,
  makeAttemptRow,
  makeOpenCount,
  makeOperationLock,
  makeOperationRow,
  makePayerReads,
  makeRead,
  METER_WRITES,
  OPERATION,
  OPERATION_UPDATE,
} from './scripted-ledger.js';

/** What opening, closing and delivering an operation read and write, beside the clock and the payer. */

const ALLOWANCE = '00000000-0000-4000-8000-0000000000b1';
export const ELAPSED = '00000000-0000-4000-8000-0000000000b2';
/** The window of an hour that starts at the admission. */
export const WINDOW_INSERT: ExpectedStatement = {
  statement: /INSERT INTO usage_limit_window .*make_interval\(mins => /,
  values: [ELAPSED, AT, 60],
  times: 1,
};

/** The operation the task key has; `sameDeadline`: whether it ends at the instant asked. */
export function makeTaskRead(
  held: 'none' | { readonly sameDeadline: boolean },
): ExpectedStatement {
  const row =
    held === 'none'
      ? []
      : [
          {
            ...makeOperationRow({ actor_id: 'actor', purpose: 'opening' }),
            '"deadline" = $1::timestamptz': held.sameDeadline,
          },
        ];
  return makeRead(
    /from "usage_operation" where "usage_operation"."task_key" = \$2$/,
    [DEADLINE, 'task-1'],
    row,
  );
}

/**
 * The limits of the account in scope everything, of which 4,000 is settled: its allowance, and one
 * of 1,000 each hour. `window`: the start of the hour that is current.
 */
export function makeLimitReads({
  allowance = 5000,
  window,
}: {
  readonly allowance?: number;
  readonly window?: string | undefined;
} = {}): readonly ExpectedStatement[] {
  const limit = { mode: 'scripted', account_id: ACCOUNT, version: 1 };
  return [
    {
      statement: /from "usage_limit" where .*"retired_at" is null/,
      values: ['scripted', ACCOUNT],
      answer: storedRows([
        storedRow(usageLimit, {
          ...limit,
          id: ALLOWANCE,
          window: 'lifetime',
          amount_microusd: String(allowance),
        }),
        storedRow(usageLimit, {
          ...limit,
          id: ELAPSED,
          window: 'elapsed',
          duration_minutes: 60,
          amount_microusd: '1000',
        }),
      ]),
      times: 1,
    },
    {
      statement: 'FROM usage_meter WHERE',
      values: ['scripted', ACCOUNT],
      answer: [
        {
          id: 'meter-1',
          account_id: ACCOUNT,
          scope_key: '\u001F\u001F',
          settled: '4000',
          held: '0',
        },
      ],
      times: 1,
    },
    {
      statement: 'FROM usage_limit_window',
      values: [AT, ELAPSED],
      answer:
        window === undefined
          ? []
          : [
              {
                limit_id: ELAPSED,
                starts_at: window,
                ends_at: 'window-end',
                settled: '0',
                current: true,
              },
            ],
      times: 1,
    },
  ];
}

/** What an admitted opening writes, beside the window it may start. */
export const OPENING_WRITES: readonly ExpectedStatement[] = [
  {
    statement: 'insert into "usage_operation" ',
    answer: storedRows([makeOperationRow()]),
    times: 1,
  },
  { statement: 'insert into "usage_operation_window"', times: 1 },
  { statement: 'insert into "usage_allocation"', times: 1 },
  ...METER_WRITES,
];

/** Whether the operation is there, and closed. */
export function makeDeliveryRead(
  rows: readonly ReturnType<typeof makeOperationRow>[],
): ExpectedStatement {
  return makeRead(
    /^select "closed_at" from "usage_operation" where "usage_operation"."id" = \$1$/,
    [OPERATION],
    rows,
  );
}

/** The distinct states of the operation's attempts. */
export function makeStatesRead(states: readonly string[]): ExpectedStatement {
  return makeRead(
    /^select distinct "state" from "usage_attempt" where "usage_attempt"."operation_id" = \$1$/,
    [OPERATION],
    states.map((state) => makeAttemptRow({ state })),
  );
}

/** What closing an operation as `outcome` reads and writes; `released`: the attempts it releases. */
export function makeClosing(
  outcome: string,
  released: readonly ReturnType<typeof makeAttemptRow>[],
): readonly ExpectedStatement[] {
  return [
    makeOperationLock(),
    {
      statement: 'update "usage_attempt"',
      answer: storedRows(released),
      times: 1,
    },
    makeRead(
      /from "usage_allocation" where "usage_allocation"."operation_id" = \$1 for update$/,
      [OPERATION],
      [makeAllocationRow()],
    ),
    {
      ...OPERATION_UPDATE,
      answer: storedRows([makeOperationRow({ closed_at: AT, outcome })]),
    },
    ...released.map(() => makeAllocationUpdate()),
    ...METER_WRITES,
  ];
}

const READ_LIMIT = {
  accountId: ACCOUNT,
  scope: { source: null, provider: null, item: null },
  version: 1,
  periodStart: null,
  periodEnd: null,
  remainingMicrousd: 1000n,
};

/** The limits an account read reports from `makeLimitReads`. */
export const READ_LIMITS = [
  {
    ...READ_LIMIT,
    window: 'lifetime',
    durationMinutes: null,
    limitMicrousd: 5000n,
    settledMicrousd: 4000n,
  },
  {
    ...READ_LIMIT,
    window: 'elapsed',
    durationMinutes: 60,
    limitMicrousd: 1000n,
    settledMicrousd: 0n,
  },
];

/** What an opening with an unused task key reads, up to where `reads` begin. */
export function makeOpeningReads(
  reads: readonly ExpectedStatement[],
): readonly ExpectedStatement[] {
  return [CLOCK_READ, makeTaskRead('none'), ACCOUNT_HOLD, ...reads];
}

/** The reads of an opening that is admitted, with nothing open beside it. */
export function makeAdmittedReads(
  window?: string,
): readonly ExpectedStatement[] {
  return makeOpeningReads(makeAdmissionReads({ window }));
}

/** The reads that decide an admission, for a payer that may spend. */
export function makeAdmissionReads({
  open,
  ...limits
}: {
  readonly open?: number;
} & Parameters<typeof makeLimitReads>[0] = {}): readonly ExpectedStatement[] {
  return [...makePayerReads(), makeOpenCount(open), ...makeLimitReads(limits)];
}

/** In which order the time, the open operations and the limits were first read. */
export function orderOfReads(
  statements: readonly { readonly text: string }[],
): string {
  const marks = {
    clock: 'clock_timestamp()',
    open: 'AS counted',
    limits: 'from "usage_limit" where',
  };
  return Object.entries(marks)
    .map(([name, mark]) => ({
      name,
      at: statements.findIndex(({ text }) => text.includes(mark)),
    }))
    .toSorted((a, b) => a.at - b.at)
    .map(({ name, at }) => (at < 0 ? `no ${name}` : name))
    .join(', ');
}
