import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import type {
  AdminCaller,
  SessionCheck,
} from '../src/access/admin-result.types.js';
import { createAdminServices } from '../src/admin.module.js';
import type { AdminAction, AdminGrant } from '../src/schemas/index.js';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
const CHANGE = '7b9d2e14-5c3a-4f8e-a1b2-0c9d8e7f6a5b';
const NOW = new Date('2026-12-08T10:00:00.000Z');
const AT = '2026-12-08T09:00:00.000Z';

const grant = (action: AdminAction): AdminGrant => ({
  designationId: ID,
  actorUserId: 'staff',
  action,
  resourceUserId: null,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt: '2026-12-09T10:00:00.000Z',
});

const every = [
  grant('control.enter'),
  grant('account.usage.read'),
  grant('account.allowance.set'),
  grant('platform.freeze.set'),
];

/** A recorded platform change, in the table's column order. */
const change = (version: number) => ({
  changeId: ID,
  accountId: null,
  version,
  frozen: true,
  operatorId: 'staff',
  reason: 'why',
  changedAt: AT,
});

interface Stored {
  grants?: AdminGrant[];
  sessions?: SessionCheck[];
  latest?: number;
  accounts?: readonly string[];
  /** The database clock's answer to each grant check in turn; the last one repeats. */
  grantCurrent?: readonly boolean[];
}

/** Scripted databases: AuthN and audit on one, Usage's statements on the other. */
function setup({
  grants = every,
  sessions = [],
  latest,
  accounts = [],
  grantCurrent = [true],
}: Stored = {}) {
  const audit: unknown[][] = [];
  let checks = 0;
  const { db } = scriptedDatabase([
    {
      statement: 'insert into "admin"."access_audit"',
      optional: true,
      answer: ({ values }) => {
        audit.push([...values]);
        return [];
      },
    },
    // No such user: a change to an account stops here.
    { statement: 'from "user"', values: ['player'], optional: true },
  ]);
  const usage = scriptedDatabase(
    [
      { statement: 'lock_timeout', answer: [{ previous: '0' }] },
      { statement: 'pg_advisory_xact_lock' },
      { statement: 'set local transaction_timeout' },
      {
        statement: 'clock_timestamp() <',
        answer: () => {
          checks += 1;
          return [{ current: grantCurrent[checks - 1] ?? grantCurrent.at(-1) }];
        },
      },
      {
        statement: '"usage_freeze_change"."change_id" = $1',
        values: [CHANGE],
      },
      {
        statement: 'where "usage_freeze_change"."account_id" is null order by',
        answer: latest === undefined ? [] : [change(latest)],
      },
      {
        statement: 'where "usage_freeze_change"."account_id" = $1 order by',
      },
      { statement: 'insert into "usage_freeze_change"', values: [CHANGE] },
      {
        statement: 'from "usage_account"',
        answer: accounts.map((userId, i) => ({
          id: `account-${String(i)}`,
          userId,
          createdAt: AT,
        })),
      },
      { statement: 'from "usage_limit" where' },
      { statement: 'from "usage_meter" where' },
      {
        statement: 'from "usage_attempt" inner join "usage_operation"',
        answer: [{ accountId: 'account-1', mode: 'live', microusd: '40' }],
      },
    ].map((statement) => ({ ...statement, optional: true })),
  );
  const operations = createAdminServices({
    db,
    usageDb: usage.db,
    environment: ENVIRONMENT,
    grants,
    now: () => NOW,
  });
  const caller: AdminCaller = {
    actorId: 'staff',
    recheckSession: () => Promise.resolve(sessions.shift() ?? 'current'),
  };
  const written = () =>
    usage.statements.filter((s) =>
      s.text.startsWith('insert into "usage_freeze_change"'),
    ).length;
  return { operations, caller, audit, written };
}

const platform = {
  commandId: CHANGE,
  frozen: true,
  expectedVersion: null,
  reason: 'runaway',
};

const code = (result: { ok: boolean; code?: string }) =>
  result.ok ? 'ok' : result.code;

test('AD-16 the platform freeze is read and changed under its own grant', async () => {
  const staff = setup({ latest: 2 });
  const read = await staff.operations.readPlatformFreeze(staff.caller);
  assert.ok(read.ok);
  assert.equal(read.value.freeze?.version, '2');
  assert.equal(staff.audit.length, 0, 'reading the freeze is not audited');

  const fresh = setup();
  assert.deepEqual(
    await fresh.operations.setPlatformFreeze(fresh.caller, platform),
    { ok: true, value: { status: 'applied', version: '1' } },
  );
  assert.equal(fresh.written(), 1);
  assert.equal(fresh.audit.length, 1);
});

test('a stale, ungranted, invalid or expired freeze change writes nothing', async () => {
  const cases: [Stored, object, string][] = [
    [{ latest: 3 }, {}, 'freeze_revision_mismatch'],
    [{ grants: [grant('control.enter')] }, {}, 'not_available'],
    [{ grants: [grant('platform.freeze.set')] }, {}, 'forbidden'],
    [{ sessions: ['unauthenticated'] }, {}, 'unauthenticated'],
    [{}, { reason: ' ' }, 'invalid_request'],
    [{ grantCurrent: [false] }, {}, 'not_available'],
  ];
  for (const [stored, override, expected] of cases) {
    const staff = setup(stored);
    const result = await staff.operations.setPlatformFreeze(staff.caller, {
      ...platform,
      ...override,
    });
    assert.equal(code(result), expected);
    assert.equal(staff.written(), 0);
  }
});

test('an account that is not the user’s is not frozen', async () => {
  const staff = setup();
  const command = { ...platform, targetUserId: 'player', accountId: ID };
  assert.equal(
    code(await staff.operations.setFreeze(staff.caller, command)),
    'not_available',
  );
  assert.equal(
    code(
      await staff.operations.setFreeze(staff.caller, {
        ...command,
        commandId: 'x',
      }),
    ),
    'invalid_request',
  );
  assert.equal(staff.written(), 0);
});

test('AD-17 the Usage account list is paged and audited per disclosed account', async () => {
  const users = Array.from({ length: 51 }, (_, i) => `user-${String(i + 10)}`);
  const staff = setup({ accounts: users });
  const page = await staff.operations.listUsageAccounts(staff.caller, {});
  assert.ok(page.ok);
  assert.equal(page.value.accounts.length, 50);
  assert.equal(page.value.next, 'user-59');
  assert.deepEqual(
    page.value.accounts
      .slice(0, 2)
      .map((account): unknown => account.modes.live.provisionalMicrousd),
    ['0', '40'],
    'what of the spent money may still change',
  );
  assert.equal(staff.audit.length, 1);
  assert.equal(
    staff.audit[0]?.filter((value) => value === 'subject').length,
    50,
  );

  const empty = setup();
  const none = await empty.operations.listUsageAccounts(empty.caller, {
    cursor: 'user-99',
  });
  assert.ok(none.ok);
  assert.equal(none.value.next, null);
  assert.ok(empty.audit[0]?.includes('empty-list'));
});

test('AD-29 a grant expired by the database clock before or during a read releases and audits nothing', async () => {
  for (const grantCurrent of [[false], [true, false]]) {
    const staff = setup({ grantCurrent, latest: 2, accounts: ['player'] });
    const answers = [
      await staff.operations.readPlatformFreeze(staff.caller),
      await staff.operations.listUsageAccounts(staff.caller, {}),
    ];
    assert.deepEqual(answers.map(code), ['not_available', 'not_available']);
    assert.equal(staff.audit.length, 0);
  }
});

test('AD-23 the list and the platform freeze are refused without the grant, with no denial row', async () => {
  const shell = setup({ grants: [grant('control.enter')] });
  assert.equal(
    code(await shell.operations.listUsageAccounts(shell.caller, {})),
    'not_available',
  );
  assert.equal(
    code(await shell.operations.readPlatformFreeze(shell.caller)),
    'not_available',
  );
  assert.equal(
    code(await shell.operations.setPlatformFreeze(shell.caller, platform)),
    'not_available',
  );
  assert.equal(shell.audit.length, 0);
  const staff = setup();
  assert.equal(
    code(
      await staff.operations.listUsageAccounts(staff.caller, { cursor: '' }),
    ),
    'invalid_request',
  );
});
