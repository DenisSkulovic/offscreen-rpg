import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/pg-proxy';
import type {
  AccountAdministration,
  SetAccountAllowanceResult,
} from '@offscreen/usage/administration';
import type { Db } from '@offscreen/db';
import type { AdminCaller, SessionCheck } from '../src/authorization.js';
import { errorCode } from '../src/failures.js';
import { createAdminOperations } from '../src/operations.js';
import type { AdminAction, AdminGrant } from '../src/schemas.js';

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

const LANE_ID = '00000000-0000-4000-8000-0000000000aa';
/** Before lane binding; only recovers an existing receipt. */
const legacyCommand = {
  targetUserId: 'player',
  commandId: COMMAND_ID,
  accountId: ID,
  expectedRevision: '1',
  limitMicrousd: '5000000',
  reason: 'local development',
};
const command = { ...legacyCommand, laneId: LANE_ID };
const applied: SetAccountAllowanceResult = {
  status: 'applied',
  actionId: COMMAND_ID,
  resultRevision: '2',
};

type AuditRow = Record<string, unknown>;

/** Real AuthN queries against two fake users; audit inserts are recorded. */
function setup({
  grants = [enter, ...allOn('player')],
  sessions = [] as SessionCheck[],
  auditFails = false,
  write = async (): Promise<SetAccountAllowanceResult> => applied,
  now = () => NOW,
  reportThrows = false,
} = {}) {
  const events: string[] = [];
  const audit: AuditRow[][] = [];
  const queried: unknown[][] = [];
  const reader = drizzle(async (_sql, params) => {
    events.push('authn');
    queried.push(params);
    const rows = ['player', 'other']
      .filter((id) => params.includes(id))
      .map((id) => [id, `Name of ${id}`, '2026-01-02 03:04:05']);
    return { rows };
  });
  const db = {
    select: reader.select.bind(reader),
    insert: () => ({
      values: async (rows: AuditRow[]) => {
        if (auditFails) {
          throw Object.assign(new Error('secret SQL'), { code: '57014' });
        }
        events.push('audit');
        audit.push(rows);
      },
    }),
  } as unknown as Db;
  const written: Record<string, unknown>[] = [];
  const accountAdministration: AccountAdministration = {
    async readAccountUsage() {
      events.push('usage-read');
      return { status: 'missingAccount', observedAt: NOW.toISOString() };
    },
    async setAccountAllowance(input) {
      events.push('usage-write');
      written.push(input);
      return write();
    },
  };
  const failures: string[] = [];
  const operations = createAdminOperations({
    reportFailure: (step, error) => {
      failures.push(`${step} ${errorCode(error)}`);
      if (reportThrows) {
        throw new Error('the log is gone');
      }
    },
    db,
    accountAdministration,
    environment: ENVIRONMENT,
    grants,
    now,
  });
  const caller: AdminCaller = {
    actorId: 'staff',
    async recheckSession() {
      events.push('session');
      return sessions.shift() ?? 'current';
    },
  };
  return { operations, caller, events, audit, queried, written, failures };
}

const code = (result: { ok: boolean; code?: string }) =>
  result.ok ? 'ok' : result.code;

test('me lists the caller actions and refuses anyone without Control', async () => {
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

test('a grant on one user or action gives nothing on another', async () => {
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
    assert.equal(row?.outcome, 'denied');
    assert.equal(row?.subjectUserId, null);
  }
});

test('without Control nothing is read or audited', async () => {
  const { operations, caller, events } = setup({ grants: allOn('player') });
  assert.equal(code(await operations.readUsage(caller, 'player')), 'forbidden');
  assert.equal(
    code(await operations.setAllowance(caller, command)),
    'forbidden',
  );
  assert.equal(code(await operations.listAccounts(caller)), 'forbidden');
  assert.deepEqual(events, []);
});

test('a grant is dead at the instant it expires', async () => {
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

test('grants of another environment are refused at startup', () => {
  assert.throws(() =>
    setup({
      grants: [{ ...enter, environment: 'offscreen-ffffffffffffffff' }],
    }),
  );
});

test('the list holds exactly the granted users, one audit row each', async () => {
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

test('an empty list queries nobody and still leaves one audit row', async () => {
  const { operations, caller, queried, audit } = setup({ grants: [enter] });
  assert.ok((await operations.listAccounts(caller)).ok);
  assert.deepEqual(queried, []);
  assert.equal(audit[0]?.length, 1);
  assert.equal(audit[0]?.[0]?.coverage, 'empty-list');
});

test('a read is audited before it is released', async () => {
  const { operations, caller, events } = setup();
  assert.ok((await operations.readUsage(caller, 'player')).ok);
  assert.deepEqual(events, ['authn', 'usage-read', 'audit', 'session']);
});

test('a failed audit withholds reads and stops a change before Usage', async () => {
  const { operations, caller, events, failures } = setup({ auditFails: true });
  for (const result of [
    await operations.listAccounts(caller),
    await operations.readAccount(caller, 'player'),
    await operations.readUsage(caller, 'player'),
    await operations.setAllowance(caller, command),
  ]) {
    assert.deepEqual(result, { ok: false, code: 'unavailable' });
  }
  assert.ok(!events.includes('usage-write'));
  assert.deepEqual(failures, Array(4).fill('audit 57014'));
});

test('a session that ended or changed releases nothing', async () => {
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
    assert.deepEqual(write.written, []);
  }
});

test('a grant expiring during a read withholds the response', async () => {
  let time = NOW;
  const { operations } = setup({ now: () => time });
  const result = await operations.readAccount(
    {
      actorId: 'staff',
      async recheckSession() {
        time = new Date(LATER);
        return 'current';
      },
    },
    'player',
  );
  assert.equal(code(result), 'forbidden');
});

test('a change is audited, rechecked, then written under that audit ID', async () => {
  const { operations, caller, events, audit, written } = setup();
  assert.deepEqual(await operations.setAllowance(caller, command), {
    ok: true,
    value: applied,
  });
  assert.deepEqual(events, [
    'authn',
    'audit',
    'session',
    'usage-write',
    'session',
  ]);
  const row = audit[0]?.[0];
  assert.equal(row?.outcome, 'mutation-authorized');
  assert.equal(row?.correlationId, COMMAND_ID);
  assert.deepEqual(written, [
    { ...command, actorId: 'staff', auditId: row?.id },
  ]);
});

test('the lane passes to Usage unchanged, and a legacy replay sends none', async () => {
  const { operations, caller, written } = setup();
  await operations.setAllowance(caller, command);
  await operations.setAllowance(caller, legacyCommand);
  assert.deepEqual(
    written.map((input) => input.laneId),
    [LANE_ID, undefined],
  );
  assert.ok(!('laneId' in written[1]!));
});

test('after Usage ran, a failed final check never sounds like "not saved"', async () => {
  for (const [session, expected] of [
    ['changed', 'web_owner_changed'],
    ['unauthenticated', 'unauthenticated'],
    ['unavailable', 'outcome_unknown'],
  ] as const) {
    const { operations, caller, written } = setup({
      sessions: ['current', session],
    });
    assert.deepEqual(await operations.setAllowance(caller, command), {
      ok: false,
      code: expected,
    });
    assert.equal(written.length, 1);
  }

  let time = NOW;
  const expiring = setup({
    now: () => time,
    write: async () => {
      time = new Date(LATER);
      return applied;
    },
  });
  assert.equal(
    code(await expiring.operations.setAllowance(expiring.caller, command)),
    'outcome_unknown',
  );
});

test('Usage answers map to stable refusal codes', async () => {
  const answers = [
    [{ status: 'commitUnknown' }, 'outcome_unknown'],
    [{ status: 'conflict' }, 'allowance_command_conflict'],
    [
      { status: 'denied', reason: 'revision_mismatch' },
      'allowance_revision_mismatch',
    ],
    [{ status: 'denied', reason: 'lane_missing' }, 'allowance_unavailable'],
    [{ status: 'denied', reason: 'lane_mismatch' }, 'allowance_unavailable'],
    [
      { status: 'denied', reason: 'lane_binding_required' },
      'allowance_unavailable',
    ],
    [{ status: 'denied', reason: 'transaction_failed' }, 'unavailable'],
    [{ status: 'denied', reason: 'something_new' }, 'outcome_unknown'],
  ] as const;
  for (const [answer, expected] of answers) {
    const { operations, caller } = setup({ write: async () => answer });
    assert.equal(
      code(await operations.setAllowance(caller, command)),
      expected,
    );
  }
  const thrown = setup({
    write: async () => {
      throw new Error('socket closed');
    },
  });
  assert.equal(
    code(await thrown.operations.setAllowance(thrown.caller, command)),
    'outcome_unknown',
  );
});

test('a failure once Usage was called is never answered as "nothing saved"', async () => {
  // The clock fails only after the write, inside the final grant check.
  let written = false;
  const clockFails = setup({
    now: () => {
      if (written) {
        throw new Error('clock gone');
      }
      return NOW;
    },
    write: async () => {
      written = true;
      return applied;
    },
  });
  assert.equal(
    code(await clockFails.operations.setAllowance(clockFails.caller, command)),
    'outcome_unknown',
  );
  assert.deepEqual(clockFails.failures, ['allowance-write unknown']);

  // A reporter that throws changes no answer, before or after the write.
  for (const [write, expected] of [
    [async () => ({ status: 'commitUnknown' }) as const, 'outcome_unknown'],
    [
      async () => {
        throw new Error('socket closed');
      },
      'outcome_unknown',
    ],
  ] as const) {
    const { operations, caller } = setup({ reportThrows: true, write });
    assert.equal(
      code(await operations.setAllowance(caller, command)),
      expected,
    );
  }
  const beforeWrite = setup({ reportThrows: true, auditFails: true });
  assert.equal(
    code(
      await beforeWrite.operations.setAllowance(beforeWrite.caller, command),
    ),
    'unavailable',
  );
  assert.deepEqual(beforeWrite.written, []);
});

test('four requests run at once, and shutdown waits for them', async () => {
  let finish = () => {};
  const blocked = new Promise<void>((resolve) => (finish = resolve));
  const { operations, caller, written } = setup({
    write: async () => {
      await blocked;
      return applied;
    },
  });
  const running = [1, 2, 3, 4].map(() =>
    operations.setAllowance(caller, command),
  );
  assert.equal(code(await operations.me(caller)), 'unavailable');

  operations.stopAdmission();
  let drained = false;
  const settled = operations.settled().then(() => (drained = true));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(drained, false);
  assert.equal(written.length, 4);

  finish();
  await settled;
  assert.ok((await Promise.all(running)).every((result) => result.ok));
  assert.equal(code(await operations.me(caller)), 'unavailable');
});
