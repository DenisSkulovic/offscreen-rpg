import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { scriptedDatabase } from '@offscreen/db/testing';
import type {
  AdminCaller,
  SessionCheck,
} from '../src/access/admin-result.types.js';
import { errorCode } from '../src/failures/failures.rules.js';
import { createAdminServices } from '../src/admin.module.js';
import type { AdminAction, AdminGrant } from '../src/schemas/index.js';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
const COMMAND_ID = '7b9d2e14-5c3a-4f8e-a1b2-0c9d8e7f6a5b';
const NOW = new Date('2026-12-08T10:00:00.000Z');
const LATER = '2026-12-09T10:00:00.000Z';

const grant = (
  action: AdminAction,
  resourceUserId: string | null,
  extra: Partial<AdminGrant> = {},
): AdminGrant => ({
  designationId: ID,
  actorUserId: 'staff',
  action,
  resourceUserId,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt: LATER,
  ...extra,
});

const enter = grant('control.enter', null);
const allOn = (userId: string) => [
  grant('account.summary.read', userId),
  grant('account.usage.read', userId),
  grant('account.allowance.set', userId),
];

const command = {
  targetUserId: 'player',
  commandId: COMMAND_ID,
  mode: 'live' as const,
  accountId: ID,
  expectedVersion: '1',
  limitMicrousd: '5000000',
  reason: 'local development',
};

type AuditRow = Record<string, unknown>;

const camel = (column: string) =>
  column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** The rows of one multi-row audit INSERT, keyed by property name; `default` columns are left out. */
function auditRowsOf(text: string, values: readonly unknown[]): AuditRow[] {
  const [columnList = '', tuples = ''] = text
    .slice(text.indexOf('('))
    .split(') values ');
  const columns = columnList.replace(/[("]/g, '').split(', ').map(camel);
  return (tuples.match(/\(([^)]*)\)/g) ?? []).map((tuple) => {
    const row: AuditRow = {};
    tuple
      .slice(1, -1)
      .split(', ')
      .forEach((cell, index) => {
        const column = columns[index];
        if (column !== undefined && cell !== 'default') {
          row[column] = values[Number(cell.slice(1)) - 1];
        }
      });
    return row;
  });
}

/**
 * Real AuthN queries against two fake users; audit inserts are recorded. Usage is
 * not reachable here: any use of its database is recorded and fails. Everything from
 * the Usage call on is in test/integration.
 */
function setup({
  grants = [enter, ...allOn('player')],
  sessions = [] as SessionCheck[],
  auditFails = false,
  authnBlocks = undefined as Promise<void> | undefined,
  now = () => NOW,
  reportThrows = false,
} = {}) {
  const events: string[] = [];
  const audit: AuditRow[][] = [];
  const queried: unknown[][] = [];
  const { db } = scriptedDatabase([
    {
      statement: 'insert into "admin"."access_audit"',
      optional: !auditFails,
      answer: ({ text, values }) => {
        if (auditFails) {
          return Object.assign(new Error('secret SQL'), { code: '57014' });
        }
        events.push('audit');
        audit.push(auditRowsOf(text, values));
        return [];
      },
    },
    {
      statement: 'from "user"',
      optional: authnBlocks === undefined,
      answer: async ({ values }) => {
        await authnBlocks;
        events.push('authn');
        queried.push([...values]);
        return ['player', 'other']
          .filter((id) => values.includes(id))
          .map((id) => ({
            id,
            name: `Name of ${id}`,
            createdAt: new Date('2026-01-02T03:04:05Z'),
          }));
      },
    },
  ]);
  const { db: usageDb } = scriptedDatabase([
    {
      statement: /./,
      optional: true,
      answer: () => {
        events.push('usage');
        return Object.assign(new Error('Usage is not reachable'), {
          code: '08006',
        });
      },
    },
  ]);
  const failures: string[] = [];
  const operations = createAdminServices({
    reportFailure: (step, error) => {
      failures.push(`${step} ${errorCode(error)}`);
      if (reportThrows) {
        throw new Error('the log is gone');
      }
    },
    db,
    usageDb,
    environment: ENVIRONMENT,
    grants,
    now,
  });
  const caller: AdminCaller = {
    actorId: 'staff',
    recheckSession() {
      events.push('session');
      return Promise.resolve(sessions.shift() ?? 'current');
    },
  };
  return { operations, caller, events, audit, queried, failures };
}

test('AD-18 features of a granted account are read and changed under a grant', {
  todo: 'not built',
});

const code = (result: { ok: boolean; code?: string }) =>
  result.ok ? 'ok' : result.code;

test('AD-7 me lists the caller actions and refuses anyone without Control', async () => {
  const staff = setup();
  assert.deepEqual(await staff.operations.me(staff.caller), {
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
    code(await outsider.operations.me(outsider.caller)),
    'forbidden',
  );
  assert.deepEqual(outsider.events, []);
});

test('AD-5 AD-9 a grant on one user or action gives nothing on another', async () => {
  const grants = [
    enter,
    grant('account.summary.read', 'staff'),
    grant('account.usage.read', 'player'),
  ];
  const { operations, caller, events, audit } = setup({ grants });
  assert.equal(
    code(await operations.readAccount(caller, 'player')),
    'not_available',
  );
  assert.equal(
    code(await operations.readUsage(caller, 'staff')),
    'not_available',
  );
  assert.equal(
    code(await operations.setAllowance(caller, command)),
    'not_available',
  );
  // Only denial rows: no user was looked up and no row names one.
  assert.deepEqual(events, ['audit', 'audit', 'audit']);
  for (const [row] of audit) {
    assert.ok(row);
    assert.equal(row.outcome, 'denied');
    assert.equal(row.subjectUserId, null);
  }
});

test('AD-19 without Control nothing is read or audited', async () => {
  const { operations, caller, events } = setup({ grants: allOn('player') });
  assert.equal(code(await operations.readUsage(caller, 'player')), 'forbidden');
  assert.equal(
    code(await operations.setAllowance(caller, command)),
    'forbidden',
  );
  assert.equal(code(await operations.listAccounts(caller)), 'forbidden');
  assert.deepEqual(events, []);
});

test('AD-20 a grant is dead at the instant it expires', async () => {
  const { operations, caller } = setup({
    grants: [
      enter,
      grant('account.summary.read', 'player', {
        expiresAt: NOW.toISOString(),
      }),
    ],
  });
  assert.equal(
    code(await operations.readAccount(caller, 'player')),
    'not_available',
  );
});

test('AD-20 grants of another environment are refused at startup', () => {
  assert.throws(() =>
    setup({
      grants: [{ ...enter, environment: 'offscreen-ffffffffffffffff' }],
    }),
  );
});

test('AD-8 the list holds exactly the granted users, one audit row each', async () => {
  const { operations, caller, queried, audit, events } = setup({
    grants: [
      enter,
      grant('account.summary.read', 'player'),
      grant('account.summary.read', 'gone'),
      grant('account.usage.read', 'other'),
    ],
  });
  const result = await operations.listAccounts(caller);
  assert.ok(result.ok);
  assert.deepEqual(
    result.value.accounts.map((account) => account.userId),
    ['player'],
  );
  assert.deepEqual(queried, [['player', 'gone']]);
  assert.deepEqual(events, ['authn', 'audit', 'session']);
  assert.deepEqual(
    audit[0]?.map((row) => row.subjectUserId),
    ['player'],
  );
});

test('AD-24 an empty list queries nobody and still leaves one audit row', async () => {
  const { operations, caller, queried, audit } = setup({ grants: [enter] });
  assert.ok((await operations.listAccounts(caller)).ok);
  assert.deepEqual(queried, []);
  const empty = audit[0];
  assert.ok(empty);
  assert.equal(empty.length, 1);
  assert.ok(empty[0]);
  assert.equal(empty[0].coverage, 'empty-list');
});

test('AD-22 a failed audit withholds reads and stops a change before Usage', async () => {
  const { operations, caller, events, failures } = setup({ auditFails: true });
  for (const result of [
    await operations.listAccounts(caller),
    await operations.readAccount(caller, 'player'),
    await operations.readUsage(caller, 'player'),
    await operations.setAllowance(caller, command),
  ]) {
    assert.deepEqual(result, { ok: false, code: 'unavailable' });
  }
  // The Usage read fails first; the change stops at its audit row.
  assert.deepEqual(failures, [
    'audit 57014',
    'audit 57014',
    'grant-check 08006',
    'audit 57014',
  ]);
  assert.deepEqual(events, ['authn', 'authn', 'authn', 'usage', 'authn']);
});

test('AD-21 a session that ended or changed releases nothing', async () => {
  for (const [session, expected] of [
    ['changed', 'web_owner_changed'],
    ['unauthenticated', 'unauthenticated'],
    ['unavailable', 'unavailable'],
  ] as const) {
    const read = setup({ sessions: [session] });
    assert.deepEqual(await read.operations.readAccount(read.caller, 'player'), {
      ok: false,
      code: expected,
    });
    const write = setup({ sessions: [session] });
    assert.deepEqual(
      await write.operations.setAllowance(write.caller, command),
      { ok: false, code: expected },
    );
    assert.ok(!write.events.includes('usage'));
  }
});

test('AD-21 a grant expiring during a read withholds the response', async () => {
  let time = NOW;
  const { operations } = setup({ now: () => time });
  const result = await operations.readAccount(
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

test('AD-25 a change is audited and rechecked before Usage is reached', async () => {
  const { operations, caller, events, audit, failures } = setup();
  // Usage is down here, so the change stops before writing: nothing was saved.
  assert.deepEqual(await operations.setAllowance(caller, command), {
    ok: false,
    code: 'unavailable',
  });
  assert.deepEqual(events, ['authn', 'audit', 'session', 'usage']);
  const row = audit[0]?.[0];
  assert.ok(row);
  assert.equal(row.outcome, 'mutation-authorized');
  assert.equal(row.correlationId, COMMAND_ID);
  assert.deepEqual(failures, ['account-lookup 08006']);
});

test('an invalid change is refused before anything is audited', async () => {
  const { operations, caller, events } = setup();
  for (const bad of [
    { ...command, mode: 'both' },
    { ...command, expectedVersion: '0' },
    { ...command, limitMicrousd: '1.5' },
    { ...command, reason: '  ' },
    { ...command, commandId: COMMAND_ID.toUpperCase() },
  ]) {
    // The command arrives from outside the type system; `mode: 'both'` is outside its type, so
    // the call goes through Reflect.apply to exercise the operation's own input validation.
    const answer: unknown = await Reflect.apply(
      operations.setAllowance.bind(operations),
      undefined,
      [caller, bad],
    );
    assert.equal(
      z.object({ code: z.string() }).parse(answer).code,
      'invalid_request',
    );
  }
  assert.deepEqual(events, []);
});

test('AD-31 a reporter that throws changes no answer', async () => {
  const beforeWrite = setup({ reportThrows: true, auditFails: true });
  assert.equal(
    code(
      await beforeWrite.operations.setAllowance(beforeWrite.caller, command),
    ),
    'unavailable',
  );
  assert.ok(!beforeWrite.events.includes('usage'));
});

test('AD-30 four requests run at once, and shutdown waits for them', async () => {
  let finish = () => {
    void 0;
  };
  const blocked = new Promise<void>((resolve) => (finish = resolve));
  const { operations, caller, events } = setup({ authnBlocks: blocked });
  const running = [1, 2, 3, 4].map(() =>
    operations.readAccount(caller, 'player'),
  );
  assert.equal(code(await operations.me(caller)), 'unavailable');

  operations.stopAdmission();
  let drained = false;
  const settled = operations.settled().then(() => (drained = true));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(drained, false);
  assert.deepEqual(events, []);

  finish();
  await settled;
  assert.ok((await Promise.all(running)).every((result) => result.ok));
  assert.equal(code(await operations.me(caller)), 'unavailable');
});

test('AD-26 Fail closed: a session recheck that throws refuses as unavailable, reports only the step, and releases nothing', async () => {
  const read = setup({});
  const throwing: AdminCaller = {
    actorId: 'staff',
    recheckSession: () =>
      Promise.reject(
        Object.assign(new Error('secret'), { code: 'ECONNREFUSED' }),
      ),
  };
  assert.deepEqual(await read.operations.readAccount(throwing, 'player'), {
    ok: false,
    code: 'unavailable',
  });
  assert.ok(read.failures.includes('session-check ECONNREFUSED'));
});
