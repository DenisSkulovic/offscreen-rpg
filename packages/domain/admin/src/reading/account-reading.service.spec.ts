import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  adminStack,
  type StackFacts,
} from '../../test/fixtures/admin-stack.js';
import {
  allOn,
  callerWith,
  code,
  enter,
  ENVIRONMENT,
  everyAccount,
  grant,
  ID,
  LATER,
  NOW,
} from '../../test/fixtures/operator.js';
import {
  accountRow,
  limitRow,
  meterRow,
} from '../../test/fixtures/usage-ledger.js';
import { StepFailed } from '../failures/failures.errors.js';
import type { AdminCaller } from '../access/admin-result.types.js';
import { AccountReadingService } from './account-reading.service.js';

const setup = (facts: StackFacts = {}) => {
  const stack = adminStack(facts);
  const reading = new AccountReadingService(
    stack.access,
    stack.client,
    stack.users,
  );
  return { ...stack, reading };
};

const users = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    accountRow(`user-${String(i + 10)}`, `account-${String(i)}`),
  );
const meters = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    meterRow(`source-${String(i + 10)}`, '5'),
  );

test.todo(
  'AD-18 features of a granted account are read and changed under a grant',
);

test.todo(
  'AD-33 a granted operator gives a shared or public collection a new Owner, never a private one',
);

test.todo('AD-34 a grant that is taken back ends at once');

test.todo(
  'AD-50 reading the platform freeze, a refusal without an account and one by the database clock leave a row',
);

test.todo('AD-52 a denial row names a user who exists and nothing otherwise');

test.todo('AD-62 a row of the record is deleted when its 5 years end');

test.todo(
  'AD-63 a summary and the list are withheld when the database clock says the grant has expired',
);

test.todo('AD-70 the record keeps the reason an operator gives for a look');

test.todo(
  'AD-71 how a passage was written is shown under a grant of its own, for a case and after its row',
);

test('AD-7 AD-36 me lists the caller actions and refuses anyone without Control', async () => {
  const staff = setup();
  assert.deepEqual(await staff.reading.describeCaller(staff.caller), {
    ok: true,
    value: {
      environment: ENVIRONMENT,
      actions: [
        'control.enter',
        'account.summary.read',
        'account.usage.read',
        'account.allowance.set',
      ],
    },
  });
  const outsider = setup({ grants: allOn('player') });
  assert.equal(
    code(await outsider.reading.describeCaller(outsider.caller)),
    'forbidden',
  );
  assert.deepEqual(outsider.events, []);
});

test('AD-7 AD-21 me names each valid action once and no account, and releases nothing to a changed session', async () => {
  const staff = setup({
    grants: [
      enter,
      grant('account.summary.read', 'player'),
      grant('account.summary.read', 'other'),
      grant('account.usage.read', 'player', {
        expiresAt: NOW.toISOString(),
      }),
    ],
  });
  assert.deepEqual(await staff.reading.describeCaller(staff.caller), {
    ok: true,
    value: {
      environment: ENVIRONMENT,
      actions: ['control.enter', 'account.summary.read'],
    },
  });
  assert.deepEqual(staff.queried, []);
  const changed = setup({ sessions: ['changed'] });
  assert.equal(
    code(await changed.reading.describeCaller(changed.caller)),
    'web_owner_changed',
  );
});

test('AD-36 without Control nothing is read or audited', async () => {
  const stack = setup({ grants: everyAccount.slice(1) });
  const { reading, caller } = stack;
  const results = [
    await reading.listAccounts(caller),
    await reading.readAccount(caller, 'player'),
    await reading.readUsage(caller, 'player'),
    await reading.readSpending(caller, 'player', {
      mode: 'live',
      cursor: { source: null, provider: null, item: null },
    }),
    await reading.listUsageAccounts(caller, {}),
    await reading.readPlatformFreeze(caller),
  ];
  assert.deepEqual(
    results.map(code),
    results.map(() => 'forbidden'),
  );
  assert.deepEqual(stack.events, []);
  assert.deepEqual(stack.usage.statements, []);
});

test('AD-5 AD-9 each account read needs its own grant on that user', async () => {
  const stack = setup({
    grants: [
      enter,
      grant('account.summary.read', 'staff'),
      grant('account.usage.read', 'other'),
      grant('account.allowance.set', 'player'),
    ],
  });
  const cursor = { source: null, provider: null, item: null };
  const results = [
    await stack.reading.readAccount(stack.caller, 'player'),
    await stack.reading.readUsage(stack.caller, 'player'),
    await stack.reading.readSpending(stack.caller, 'player', {
      mode: 'live',
      cursor,
    }),
  ];
  assert.deepEqual(
    results.map(code),
    results.map(() => 'not_available'),
  );
  assert.deepEqual(stack.queried, []);
  assert.deepEqual(stack.usage.statements, []);
});

test('AD-8 AD-22 AD-42 a granted summary is disclosed with exactly its four facts, after its audit row', async () => {
  const stack = setup();
  assert.deepEqual(await stack.reading.readAccount(stack.caller, 'player'), {
    ok: true,
    value: {
      userId: 'player',
      name: 'Name of player',
      createdAt: '2026-01-02T03:04:05.000Z',
      observedAt: '2026-12-08T10:00:00.000Z',
    },
  });
  assert.deepEqual(stack.events, ['authn', 'audit', 'session']);
  const row = stack.audit[0]?.[0];
  assert.deepEqual(
    [row?.action, row?.subjectUserId, row?.outcome],
    ['account.summary.read', 'player', 'disclosure-authorized'],
  );
});

test('AD-9 a granted user who does not exist answers like an ungranted one', async () => {
  const stack = setup({ grants: [enter, ...allOn('gone')] });
  assert.deepEqual(await stack.reading.readAccount(stack.caller, 'gone'), {
    ok: false,
    code: 'not_available',
  });
  assert.equal(stack.audit[0]?.[0]?.outcome, 'denied');
  assert.equal(stack.audit[0][0].subjectUserId, null);
});

test('AD-6 AD-9 the every-account Usage read of a user who does not exist is not_available', async () => {
  const stack = setup({ grants: everyAccount });
  assert.deepEqual(await stack.reading.readUsage(stack.caller, 'gone'), {
    ok: false,
    code: 'not_available',
  });
  assert.deepEqual(stack.usage.statements, []);
  assert.equal(stack.audit[0]?.[0]?.outcome, 'denied');
  assert.equal(stack.audit[0][0].subjectUserId, null);
});

test('AD-26 a display name of 4096 bytes is shown and a longer one refused, not cut', async () => {
  const fits = setup({ name: 'é'.repeat(2048) });
  assert.ok((await fits.reading.readAccount(fits.caller, 'player')).ok);
  const long = setup({ name: `${'é'.repeat(2048)}a` });
  await assert.rejects(long.reading.readAccount(long.caller, 'player'));
  assert.deepEqual(long.audit, []);
});

test('AD-21 a grant expiring during a read withholds the response', async () => {
  let time = NOW;
  const stack = setup({ now: () => time });
  const result = await stack.reading.readAccount(
    {
      actorId: 'staff',
      recheckSession() {
        time = new Date(LATER);
        return Promise.resolve('current' as const);
      },
    },
    'player',
  );
  assert.equal(code(result), 'forbidden');
});

test('AD-21 a grant is dead at the instant it expires', async () => {
  const stack = setup({
    grants: [
      enter,
      grant('account.summary.read', 'player', {
        expiresAt: NOW.toISOString(),
      }),
    ],
  });
  assert.equal(
    code(await stack.reading.readAccount(stack.caller, 'player')),
    'not_available',
  );
});

test('AD-8 the list holds exactly the granted users, one audit row each', async () => {
  const stack = setup({
    grants: [
      enter,
      grant('account.summary.read', 'player'),
      grant('account.summary.read', 'gone'),
      grant('account.usage.read', 'other'),
    ],
  });
  const result = await stack.reading.listAccounts(stack.caller);
  assert.ok(result.ok);
  assert.deepEqual(
    result.value.accounts.map((account) => account.userId),
    ['player'],
  );
  assert.deepEqual(stack.queried, [['player', 'gone']]);
  assert.deepEqual(stack.events, ['authn', 'audit', 'session']);
  assert.deepEqual(
    stack.audit[0]?.map((row) => row.subjectUserId),
    ['player'],
  );
});

test('AD-21 a listed account whose grant lapsed before release withholds the whole list', async () => {
  let time = NOW;
  const stack = setup({
    now: () => time,
    grants: [
      grant('control.enter', null, { expiresAt: '2027-01-01T00:00:00.000Z' }),
      grant('account.summary.read', 'player'),
    ],
  });
  const result = await stack.reading.listAccounts({
    actorId: 'staff',
    recheckSession() {
      time = new Date(LATER);
      return Promise.resolve('current' as const);
    },
  });
  assert.deepEqual(result, { ok: false, code: 'not_available' });
});

test('AD-21 every read whose own grant lapsed before release withholds what it read', async () => {
  const lasting = { expiresAt: '2027-01-01T00:00:00.000Z' };
  for (const [name, read] of Object.entries<
    (
      reading: AccountReadingService,
      caller: AdminCaller,
    ) => Promise<{ ok: boolean }>
  >({
    account: (reading, caller) => reading.readAccount(caller, 'player'),
    usage: (reading, caller) => reading.readUsage(caller, 'player'),
    spending: (reading, caller) =>
      reading.readSpending(caller, 'player', {
        mode: 'live',
        cursor: { source: null, provider: null, item: null },
      }),
    accounts: (reading, caller) => reading.listUsageAccounts(caller, {}),
    freeze: (reading, caller) => reading.readPlatformFreeze(caller),
  })) {
    let time = NOW;
    const { reading } = setup({
      now: () => time,
      grants: [
        grant('control.enter', null, lasting),
        ...allOn('player'),
        ...everyAccount.slice(1),
      ],
      ledger: figures,
    });
    const caller = (at: Date) => ({
      actorId: 'staff',
      recheckSession() {
        time = at;
        return Promise.resolve('current' as const);
      },
    });
    assert.ok((await read(reading, caller(NOW))).ok, name);
    assert.deepEqual(
      await read(reading, caller(new Date(LATER))),
      { ok: false, code: 'not_available' },
      name,
    );
  }
});

test('AD-22 AD-24 an empty list queries nobody and still leaves one audit row', async () => {
  const stack = setup({ grants: [enter] });
  assert.ok((await stack.reading.listAccounts(stack.caller)).ok);
  assert.deepEqual(stack.queried, []);
  const empty = stack.audit[0];
  assert.ok(empty);
  assert.equal(empty.length, 1);
  assert.equal(empty[0]?.coverage, 'empty-list');
});

test('AD-31 a failure of the user directory is the account-lookup step', async () => {
  const stack = setup({
    authnFails: true,
  });
  const atLookup = (error: unknown) =>
    error instanceof StepFailed && error.step === 'account-lookup';
  await assert.rejects(
    stack.reading.readAccount(stack.caller, 'player'),
    atLookup,
  );
  await assert.rejects(stack.reading.listAccounts(stack.caller), atLookup);
  assert.deepEqual(stack.queried, [['player'], ['player']]);
});

const figures = {
  accounts: [accountRow('player')],
  platformFreeze: 2,
  accountFreeze: 4,
  limits: [limitRow(ID, '700', 'live')],
  provisional: [{ accountId: ID, mode: 'live', microusd: '40' }],
  meters: meters(1),
};

test('AD-10 AD-11 the usage read gives each mode its own limits and provisional money', async () => {
  const stack = setup({ ledger: figures });
  const result = await stack.reading.readUsage(stack.caller, 'player');
  assert.ok(result.ok && result.value.status === 'account');
  const { value } = result;
  assert.equal(value.accountId, ID);
  assert.equal(value.observedAt, '2026-12-08T10:00:00.000Z');
  assert.deepEqual(value.modes.scripted.limits, []);
  assert.deepEqual(
    value.modes.live.limits.map((limit) => limit.limitMicrousd),
    ['700'],
  );
  assert.deepEqual(
    [
      value.modes.scripted.provisionalMicrousd,
      value.modes.live.provisionalMicrousd,
    ],
    ['0', '40'],
  );
  assert.deepEqual(
    stack.events.filter((event) => event !== 'authn'),
    ['grant-check', 'grant-check', 'audit', 'session'],
  );
  assert.equal(stack.audit[0]?.[0]?.action, 'account.usage.read');
});

test('AD-73 the freeze read gives the account and both freezes, under the usage grant and record, and reads no figure', async () => {
  const stack = setup({ ledger: figures });
  const result = await stack.reading.readFreeze(stack.caller, 'player');
  assert.ok(result.ok && result.value.status === 'account');
  const { value } = result;
  assert.equal(value.accountId, ID);
  assert.equal(value.accountFreeze?.version, '4');
  assert.equal(value.platformFreeze?.version, '2');
  assert.equal(value.observedAt, '2026-12-08T10:00:00.000Z');
  assert.deepEqual(
    stack.events.filter((event) => event !== 'authn'),
    ['grant-check', 'grant-check', 'audit', 'session'],
  );
  assert.equal(stack.audit[0]?.[0]?.action, 'account.usage.read');
  assert.equal(stack.audit[0][0].subjectUserId, 'player');
  assert.ok(
    !stack.usage.statements.some((s) =>
      /usage_(limit|meter|operation|allocation|attempt)/.test(s.text),
    ),
  );
});

test('AD-73 AD-9 AD-29 the freeze read releases nothing without the grant', async () => {
  const none = setup({ grants: [enter], ledger: figures });
  assert.equal(
    code(await none.reading.readFreeze(none.caller, 'player')),
    'not_available',
  );
  const expired = setup({ ledger: { ...figures, grantCurrent: [false] } });
  assert.equal(
    code(await expired.reading.readFreeze(expired.caller, 'player')),
    'not_available',
  );
});

test('AD-40 AD-73 a user with no Usage account is missingAccount, with the platform’s freeze from the freeze read', async () => {
  const stack = setup({ ledger: { platformFreeze: 2 } });
  const usage = await stack.reading.readUsage(stack.caller, 'player');
  assert.ok(usage.ok && usage.value.status === 'missingAccount');
  const result = await stack.reading.readFreeze(stack.caller, 'player');
  assert.ok(result.ok && result.value.status === 'missingAccount');
  assert.equal(result.value.platformFreeze?.version, '2');
  const page = await stack.reading.readSpending(stack.caller, 'player', {
    mode: 'live',
    cursor: { source: null, provider: null, item: null },
  });
  assert.deepEqual(page, {
    ok: true,
    value: {
      status: 'missingAccount',
      observedAt: '2026-12-08T10:00:00.000Z',
    },
  });
});

test('AD-39 a spending page holds 50 scopes, reads one more and resumes after the given one', async () => {
  const cursor = { source: 'a', provider: null, item: null };
  for (const [count, next] of [
    [50, null],
    [51, { source: 'source-59', provider: null, item: null }],
  ] as const) {
    const stack = setup({ ledger: { ...figures, meters: meters(count) } });
    const result = await stack.reading.readSpending(stack.caller, 'player', {
      mode: 'live',
      cursor,
    });
    assert.ok(result.ok && result.value.status === 'page');
    assert.equal(result.value.scopes.length, 50);
    assert.deepEqual(result.value.next, next);
    const [read] = stack.usage.statements.filter((s) =>
      s.text.includes('order by "usage_meter"."scope_key"'),
    );
    assert.deepEqual(read?.values, ['live', ID, 'a\u001f\u001f', 51]);
    assert.equal(stack.audit.length, 1);
  }
});

test('AD-26 a failed or refused Usage read releases no partial figures and audits nothing', async () => {
  const stack = setup({
    ledger: {
      ...figures,
      failing: [
        {
          statement: /order by "usage_meter"\."scope_key"/,
          error: new Error('timeout'),
        },
      ],
    },
  });
  await assert.rejects(
    stack.reading.readUsage(stack.caller, 'player'),
    (error) => error instanceof StepFailed && error.step === 'usage-read',
  );
  assert.deepEqual(stack.audit, []);
  // Usage refuses a user ID it cannot read; the answer is never empty figures.
  const refused = setup({ grants: everyAccount });
  await assert.rejects(
    refused.reading.readSpending(refused.caller, 'player', {
      mode: 'live',
      cursor: { source: 'x'.repeat(300), provider: null, item: null },
    }),
  );
  assert.deepEqual(refused.audit, []);
});

test('AD-43 the platform freeze is read under its own grant', async () => {
  const staff = setup({
    grants: everyAccount,
    ledger: { platformFreeze: 2 },
  });
  const read = await staff.reading.readPlatformFreeze(staff.caller);
  assert.ok(read.ok);
  assert.equal(read.value.freeze?.version, '2');
  assert.equal(staff.audit.length, 0, 'reading the freeze is not audited');
  assert.deepEqual(staff.events, ['grant-check', 'grant-check', 'session']);
  const ended = setup({
    grants: everyAccount,
    sessions: ['unauthenticated'],
  });
  assert.equal(
    code(await ended.reading.readPlatformFreeze(ended.caller)),
    'unauthenticated',
  );
});

test('AD-17 AD-22 AD-76 the Usage account list is paged and audited per disclosed account', async () => {
  const staff = setup({
    grants: everyAccount,
    ledger: {
      accounts: users(51),
      spentToday: { 'user-10': '900', 'user-59': '30' },
      provisional: [{ accountId: 'account-1', mode: 'live', microusd: '40' }],
    },
  });
  const page = await staff.reading.listUsageAccounts(staff.caller, {});
  assert.ok(page.ok);
  assert.equal(page.value.accounts.length, 50);
  assert.deepEqual(page.value.next, {
    spentTodayMicrousd: '30',
    userId: 'user-59',
  });
  assert.deepEqual(
    page.value.accounts
      .slice(0, 2)
      .map((account): unknown => account.spentTodayMicrousd),
    ['900', '0'],
    'the amount the order is made from',
  );
  assert.deepEqual(
    page.value.accounts
      .slice(0, 2)
      .map((account): unknown => account.modes.live.provisionalMicrousd),
    ['0', '40'],
    'what of the spent money may still change',
  );
  assert.equal(staff.audit.length, 1);
  assert.equal(staff.audit[0]?.length, 50);
  assert.ok(staff.audit[0].every((row) => row.coverage === 'subject'));
  // No name or other AuthN fact is read.
  assert.deepEqual(staff.queried, []);
  const read = staff.usage.statements.find((s) =>
    /FROM\s+usage_account AS account/.test(s.text),
  );
  assert.deepEqual(read?.values.slice(1), [51]);
});

test('AD-17 AD-22 a page resumes after the given position, and an empty one is one audit row', async () => {
  const empty = setup({ grants: everyAccount });
  const none = await empty.reading.listUsageAccounts(empty.caller, {
    cursor: { spentTodayMicrousd: '700', userId: 'user-99' },
  });
  assert.ok(none.ok);
  assert.equal(none.value.next, null);
  assert.equal(empty.audit[0]?.[0]?.coverage, 'empty-list');
  const read = empty.usage.statements.find((s) =>
    /FROM\s+usage_account AS account/.test(s.text),
  );
  assert.deepEqual(read?.values.slice(1), [700n, 700n, 'user-99', 51]);
});

test('AD-29 a grant expired by the database clock before or during a read releases and audits nothing', async () => {
  for (const grantCurrent of [[false], [true, false]]) {
    for (const read of ['list', 'freeze'] as const) {
      const staff = setup({
        grants: everyAccount,
        ledger: {
          grantCurrent,
          platformFreeze: 2,
          accounts: [accountRow('player')],
        },
      });
      const answer =
        read === 'list'
          ? await staff.reading.listUsageAccounts(staff.caller, {})
          : await staff.reading.readPlatformFreeze(staff.caller);
      assert.equal(code(answer), 'not_available');
      assert.equal(staff.audit.length, 0);
    }
  }
});

test('AD-29 a grant expired by the database clock releases and audits no account figures', async () => {
  for (const grantCurrent of [[false], [true, false]]) {
    const stack = setup({ ledger: { ...figures, grantCurrent } });
    assert.equal(
      code(await stack.reading.readUsage(stack.caller, 'player')),
      'not_available',
    );
    assert.deepEqual(stack.audit, []);
  }
});

test('AD-9 AD-46 the list and the platform freeze are refused without the grant, and the list with a bad cursor', async () => {
  const shell = setup({ grants: [enter, ...allOn('player')] });
  assert.equal(
    code(await shell.reading.listUsageAccounts(shell.caller, {})),
    'not_available',
  );
  assert.equal(
    code(await shell.reading.readPlatformFreeze(shell.caller)),
    'not_available',
  );
  assert.equal(shell.audit.length, 0);
  assert.deepEqual(shell.usage.statements, []);
  const staff = setup({ grants: everyAccount });
  for (const cursor of [
    { spentTodayMicrousd: '0', userId: '' },
    { spentTodayMicrousd: '-1', userId: 'user-99' },
  ]) {
    assert.equal(
      code(await staff.reading.listUsageAccounts(callerWith(), { cursor })),
      'invalid_request',
      JSON.stringify(cursor),
    );
  }
  assert.equal(staff.audit.length, 0);
  assert.deepEqual(staff.usage.statements, []);
});
