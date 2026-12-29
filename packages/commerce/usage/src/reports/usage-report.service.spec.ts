import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import {
  makeLimitReads,
  READ_LIMITS,
} from '../../test/fixtures/operation-statements.js';
import {
  listEffects,
  CHANGED_AT,
  FROZEN,
  makeFreezeRead,
  makeLatestFreezesRead,
  makeListedRow,
  EMPTY_TOTALS,
  makeOperationParts,
  makeOperationRead,
  makeUsageReportParts,
  makePageRead,
  makePlatformReads,
  makeProvisionalRead,
  makeStoredScope,
  makeTotalReads,
  makeUserRead,
  SNAPSHOT,
} from '../../test/fixtures/report-statements.js';
import {
  ACCOUNT,
  AT,
  CLOCK_READ,
  makeOperationRow,
  makeRead,
  OPERATION,
  ROUTE,
} from '../../test/fixtures/scripted-ledger.js';
import { UsageReportService } from './usage-report.service.js';

const USER = { userId: 'user-1', mode: 'live' } as const;
const NOTHING = {
  allowanceMicrousd: null,
  spentMicrousd: 0n,
  provisionalMicrousd: 0n,
};

const POSITION = { spentTodayMicrousd: 700n, userId: 'user-1' };

function setup(script: readonly ExpectedStatement[] = []) {
  const { db, queries, statements } = scriptedDatabase(script);
  return {
    usageReportService: new UsageReportService(...makeUsageReportParts()),
    db,
    queries,
    start: () => statements[0]?.text,
    effects: () => listEffects(queries()),
  };
}

test('USG-35 USG-210 USG-211 USG-212 USG-252 an operation tells each cost with its basis and who booked it, and what is settled, reserved and still held', async () => {
  const { usageReportService, db, effects } = setup([
    makeRead(
      /from "usage_operation" where "usage_operation"."task_key" = \$1$/,
      ['task-1'],
      [makeOperationRow()],
    ),
    ...makeOperationParts({
      attempts: [
        { id: 'stated', state: 'settled', cost_basis: 'reported' },
        { id: 'rated', state: 'settled', cost_basis: 'estimated' },
        { id: 'open', state: 'reserved' },
      ],
      reporters: [
        { attemptId: 'rated', reporter: 'runtime' },
        { attemptId: 'stated', reporter: 'operator-1' },
      ],
      costUsd: '0.000070',
      allocations: [
        { cap_microusd: 300, settled_microusd: 70, reserved_microusd: 100 },
      ],
    }),
  ]);

  const read = await usageReportService.findOperation(db, {
    taskKey: 'task-1',
  });

  expect(read).toMatchObject({
    operationId: OPERATION,
    taskKey: 'task-1',
    accountId: ACCOUNT,
    settledUsd: '0.00007',
    settledMicrousd: 70n,
    reservedMicrousd: 100n,
    unreservedMicrousd: 130n,
    heldMicrousd: 230n,
    allocations: [ROUTE],
    attempts: [
      { attemptId: 'stated', costBasis: 'reported', settledBy: 'operator-1' },
      { attemptId: 'rated', costBasis: 'estimated', settledBy: 'runtime' },
      { attemptId: 'open', costBasis: null, settledBy: null },
    ],
  });
  expect(effects()).toStrictEqual([]);
});

test('USG-35 USG-211 a closed operation found by its id, without a settled cost, has spent and holds nothing', async () => {
  const { usageReportService, db } = setup([
    makeOperationRead([makeOperationRow({ closed_at: AT })]),
    ...makeOperationParts({
      attempts: [],
      reporters: [],
      costUsd: null,
      allocations: [
        { cap_microusd: 300, settled_microusd: 0, reserved_microusd: 0 },
      ],
    }),
  ]);

  const read = await usageReportService.findOperation(db, {
    operationId: OPERATION,
  });

  expect(read).toMatchObject({
    settledUsd: '0',
    unreservedMicrousd: 0n,
    heldMicrousd: 0n,
    attempts: [],
  });
});

test('USG-35 an operation that is not found is absent', async () => {
  const { usageReportService, db } = setup([makeOperationRead([])]);

  const read = await usageReportService.findOperation(db, {
    operationId: OPERATION,
  });

  expect(read).toBeUndefined();
});

test('USG-36 USG-212 USG-213 USG-214 USG-219 an account is read as of one moment, with what is provisional in the asked mode and its limits', async () => {
  const { usageReportService, db, start, effects } = setup([
    makeUserRead('found'),
    CLOCK_READ,
    ...makeLimitReads(),
    makeProvisionalRead(
      [ACCOUNT],
      [
        { accountId: ACCOUNT, mode: 'live', microusd: '9' },
        { accountId: ACCOUNT, mode: 'scripted', microusd: '40' },
      ],
    ),
  ]);

  const usage = await usageReportService.readAccountUsage(db, {
    userId: 'user-1',
    mode: 'scripted',
  });

  expect(usage).toStrictEqual({
    kind: 'account',
    accountId: ACCOUNT,
    mode: 'scripted',
    provisionalMicrousd: 40n,
    limits: READ_LIMITS,
  });
  expect(start()).toBe(SNAPSHOT);
  expect(effects()).toStrictEqual([]);
});

test('USG-219 an account shows no estimate still to be read of the other mode', async () => {
  const { usageReportService, db } = setup([
    makeUserRead('found'),
    CLOCK_READ,
    { statement: 'from "usage_limit"', values: ['live', ACCOUNT], times: 1 },
    makeProvisionalRead(
      [ACCOUNT],
      [{ accountId: ACCOUNT, mode: 'scripted', microusd: '6' }],
    ),
  ]);

  const usage = await usageReportService.readAccountUsage(db, USER);

  expect(usage).toMatchObject({ provisionalMicrousd: 0n });
});

test.each([
  { latest: 'a change', row: { frozen: true }, expected: FROZEN },
  { latest: 'none', row: undefined, expected: undefined },
])(
  'USG-212 USG-220 the account’s freeze is read with its account and latest change, and no figure: $latest',
  async ({ row, expected }) => {
    const { usageReportService, db, effects } = setup([
      makeUserRead('found'),
      makeFreezeRead(ACCOUNT, row),
    ]);

    const freeze = await usageReportService.findAccountFreeze(db, USER);

    expect(freeze).toStrictEqual({
      kind: 'account',
      accountId: ACCOUNT,
      freeze: expected,
    });
    expect(effects()).toStrictEqual([]);
  },
);

test('USG-218 USG-224 USG-281 a user without an account has no usage, spending or freeze, and nothing more is read', async () => {
  const { usageReportService, db } = setup([
    { ...makeUserRead('none'), times: 3 },
  ]);

  const usage = await usageReportService.readAccountUsage(db, USER);
  const spending = await usageReportService.readAccountSpending(db, {
    ...USER,
    after: null,
    limit: 1,
  });

  const freeze = await usageReportService.findAccountFreeze(db, USER);

  expect(freeze).toStrictEqual({ kind: 'account_missing' });
  expect(usage).toStrictEqual({ kind: 'account_missing' });
  expect(spending).toStrictEqual({ kind: 'account_missing' });
});

test('USG-212 USG-213 USG-217 the platform’s limits are read alone, before any account exists', async () => {
  const { usageReportService, db, start, effects } = setup([
    CLOCK_READ,
    ...makePlatformReads(),
  ]);

  const mode = 'scripted';
  const read = await usageReportService.readPlatformLimits(db, { mode });

  expect(read).toStrictEqual({
    mode: 'scripted',
    limits: [
      {
        accountId: null,
        scope: { source: null, provider: null, item: null },
        window: 'lifetime',
        durationMinutes: null,
        limitMicrousd: 1000n,
        version: 3,
        periodStart: null,
        periodEnd: null,
        countedMicrousd: 350n,
        settledMicrousd: 300n,
        heldMicrousd: 50n,
        remainingMicrousd: 650n,
      },
    ],
  });
  expect(start()).toBe(SNAPSHOT);
  expect(effects()).toStrictEqual([]);
});

test.each([
  { latest: undefined, expected: undefined },
  { latest: { frozen: true }, expected: FROZEN },
])(
  'USG-212 USG-221 the platform’s freeze is its latest change, or none: $latest',
  async ({ latest, expected }) => {
    const { usageReportService, db, effects } = setup([
      makeFreezeRead(null, latest),
    ]);

    const freeze = await usageReportService.findPlatformFreeze(db);

    expect(freeze).toStrictEqual(expected);
    expect(effects()).toStrictEqual([]);
  },
);

test('USG-71 USG-212 USG-213 USG-225 USG-226 USG-282 a page lists each account with its freeze, what it spent today and, for each mode, its allowance, settled money and what of that is provisional', async () => {
  const { usageReportService, db, start, effects } = setup([
    CLOCK_READ,
    makePageRead(null, 2, [
      makeListedRow({ spent_today: '900' }),
      makeListedRow({ id: 'account-2', user_id: 'user-2' }),
    ]),
    ...makeTotalReads([ACCOUNT, 'account-2']),
    makeProvisionalRead(
      [ACCOUNT, 'account-2'],
      [{ accountId: ACCOUNT, mode: 'live', microusd: '40' }],
    ),
    makeLatestFreezesRead({ [ACCOUNT]: true, 'account-2': false }),
  ]);

  const page = await usageReportService.listUsageAccounts(db, {
    after: null,
    limit: 2,
  });

  expect(page).toStrictEqual([
    {
      userId: 'user-1',
      createdAt: CHANGED_AT,
      frozen: true,
      spentTodayMicrousd: 900n,
      modes: {
        scripted: NOTHING,
        live: {
          allowanceMicrousd: 5_000_000n,
          spentMicrousd: 250n,
          provisionalMicrousd: 40n,
        },
      },
    },
    {
      userId: 'user-2',
      createdAt: CHANGED_AT,
      frozen: false,
      spentTodayMicrousd: 0n,
      modes: { scripted: NOTHING, live: NOTHING },
    },
  ]);
  expect(start()).toBe(SNAPSHOT);
  expect(effects()).toStrictEqual([]);
});

test.each([
  { limit: 101, size: 100 },
  { limit: 100, size: 100 },
  { limit: 2.9, size: 2 },
  { limit: 0, size: 1 },
  { limit: -5, size: 1 },
])(
  'USG-71 USG-275 a page after user-1 at 700 of at most $limit accounts asks for $size, strictly after that position',
  async ({ limit, size }) => {
    const { usageReportService, db } = setup([
      CLOCK_READ,
      makePageRead(POSITION, size, []),
      ...EMPTY_TOTALS,
    ]);

    const page = await usageReportService.listUsageAccounts(db, {
      after: POSITION,
      limit,
    });

    expect(page).toStrictEqual([]);
  },
);

test.each([
  { after: null, where: '', values: ['live', ACCOUNT, 5] },
  {
    after: { source: 'llm', provider: null, item: null },
    where: ' and "usage_meter"."scope_key" > $3',
    values: ['live', ACCOUNT, 'llm\u001F\u001F', 5],
  },
])(
  'USG-65 USG-212 USG-213 USG-222 a page of at most 5 scopes after $after is in scope order, with what each settled and holds',
  async ({ after, where, values }) => {
    const { usageReportService, db, queries, start, effects } = setup([
      makeUserRead('found'),
      makeRead('from "usage_meter"', values, [makeStoredScope()]),
    ]);

    const page = await usageReportService.readAccountSpending(db, {
      ...USER,
      after,
      limit: 5,
    });

    expect(page).toStrictEqual({
      kind: 'page',
      scopes: [
        {
          source: 'llm',
          provider: null,
          item: null,
          settledMicrousd: 3n,
          heldMicrousd: 1n,
        },
      ],
    });
    expect(queries()[1]?.text).toContain(
      `where ("usage_meter"."mode" = $1 and "usage_meter"."account_id" = $2${where}) order by "usage_meter"."scope_key" asc limit $`,
    );
    expect(start()).toBe(SNAPSHOT);
    expect(effects()).toStrictEqual([]);
  },
);

test('USG-65 USG-269 a page of more than 100 scopes is refused before anything is asked', async () => {
  const { usageReportService, db, start } = setup();

  const page = await usageReportService.readAccountSpending(db, {
    ...USER,
    after: null,
    limit: 101,
  });

  expect(page).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
  expect(start()).toBeUndefined();
});
