import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import {
  adminStack,
  type StackFacts,
} from '../../test/fixtures/admin-stack.js';
import {
  allOn,
  code,
  COMMAND_ID,
  enter,
  everyAccount,
  grant,
  ID,
  LATER,
  NOW,
} from '../../test/fixtures/operator.js';
import {
  accountRow,
  freezeRow,
  type LedgerFacts,
} from '../../test/fixtures/usage-ledger.js';
import { SpendingControlService } from './spending-control.service.js';

const WRITES = [
  'usage_account',
  'usage_limit',
  'usage_limit_change',
  'usage_freeze_change',
];

const setup = (facts: StackFacts = {}) => {
  const stack = adminStack({
    ...facts,
    ledger: { accounts: [accountRow('player')], ...facts.ledger },
  });
  const controls = new SpendingControlService(
    stack.access,
    stack.client,
    stack.log,
  );
  const written = () =>
    WRITES.reduce((sum, table) => sum + stack.usage.inserts(table).length, 0);
  return { ...stack, controls, written };
};

const command = {
  targetUserId: 'player',
  commandId: COMMAND_ID,
  mode: 'live' as const,
  accountId: ID,
  expectedVersion: null,
  limitMicrousd: '5000000',
  reason: 'local development',
};
const platform = {
  commandId: COMMAND_ID,
  frozen: true,
  expectedVersion: null,
  reason: 'runaway',
};
const account = { ...platform, targetUserId: 'player', accountId: ID };

const applied = { ok: true, value: { status: 'applied', version: '1' } };

test('AD-12 AD-22 AD-24 AD-25 an allowance change is audited before Usage records the operator, amount and reason', async () => {
  const stack = setup();
  assert.deepEqual(
    await stack.controls.setAllowance(stack.caller, command),
    applied,
  );
  assert.deepEqual(stack.events, [
    'authn',
    'audit',
    'session',
    'grant-check',
    'grant-check',
    'session',
  ]);
  const [recorded] = stack.usage.inserts('usage_limit_change');
  assert.ok(recorded);
  for (const value of [COMMAND_ID, 'staff', 'local development', 5000000n]) {
    assert.ok(recorded.values.includes(value), String(value));
  }
  // The audit holds neither the amount nor the reason.
  const row = stack.audit[0]?.[0];
  assert.ok(row);
  assert.ok(!Object.values(row).includes('local development'));
  assert.ok(!Object.values(row).includes('5000000'));
  assert.equal(row.correlationId, COMMAND_ID);
  assert.deepEqual(stack.failures, []);
});

test('AD-16 AD-24 AD-25 the platform and one account are frozen, each audited with its reason recorded by Usage', async () => {
  const onPlatform = setup({ grants: everyAccount });
  assert.deepEqual(
    await onPlatform.controls.setPlatformFreeze(onPlatform.caller, platform),
    applied,
  );
  const [recorded] = onPlatform.usage.inserts('usage_freeze_change');
  assert.ok(recorded);
  assert.ok(recorded.values.includes('staff'));
  assert.ok(recorded.values.includes('runaway'));
  assert.equal(onPlatform.audit[0]?.[0]?.action, 'platform.freeze.set');
  assert.equal(onPlatform.written(), 1);
  assert.equal(onPlatform.audit.length, 1);

  const onAccount = setup();
  assert.deepEqual(
    await onAccount.controls.setFreeze(onAccount.caller, account),
    applied,
  );
  assert.equal(onAccount.audit[0]?.[0]?.action, 'account.allowance.set');
  assert.equal(onAccount.audit[0][0].subjectUserId, 'player');
});

test('AD-44 a user with no account gets the account and its first limit in one transaction', async () => {
  const stack = setup();
  await stack.controls.setAllowance(stack.caller, {
    ...command,
    accountId: null,
  });
  assert.equal(stack.usage.inserts('usage_account').length, 1);
  assert.equal(stack.usage.inserts('usage_limit').length, 1);
  assert.deepEqual(stack.usage.control(), ['begin', 'commit']);
});

test('AD-15 AD-44 an account that cannot be created rolls back and sets no limit', async () => {
  const stack = setup({ grants: [enter, ...allOn('other')] });
  // AuthN knows `other`; this Usage ledger never holds the inserted account.
  const result = await stack.controls.setAllowance(stack.caller, {
    ...command,
    targetUserId: 'other',
    accountId: null,
  });
  assert.equal(code(result), 'outcome_unknown');
  assert.equal(stack.usage.inserts('usage_limit').length, 0);
  assert.deepEqual(stack.usage.control(), ['begin', 'rollback']);
});

test('AD-13 an account that is not the target user’s is refused and nothing is saved', async () => {
  for (const ledger of [
    { accounts: [] },
    // The named account exists, and it is another user's.
    {
      accounts: [accountRow('player', COMMAND_ID), accountRow('other', ID)],
    },
  ]) {
    const stack = setup({ ledger });
    assert.deepEqual(await stack.controls.setAllowance(stack.caller, command), {
      ok: false,
      code: 'allowance_unavailable',
    });
    assert.deepEqual(await stack.controls.setFreeze(stack.caller, account), {
      ok: false,
      code: 'not_available',
    });
    assert.equal(stack.written(), 0);
    // Audited as an attempt all the same.
    assert.equal(stack.audit.length, 2);
  }
});

test('AD-75 an account is frozen while its limits and spending cannot be read', async () => {
  const stack = setup({
    ledger: {
      accounts: [accountRow('player')],
      failing: [
        {
          statement: /usage_(limit|meter|attempt)/,
          error: Object.assign(new Error('down'), { code: '57014' }),
        },
      ],
    },
  });
  const result = await stack.controls.setFreeze(stack.caller, account);
  assert.equal(code(result), 'ok');
  assert.equal(stack.usage.inserts('usage_freeze_change').length, 1);
});

test('AD-5 AD-9 AD-36 each change needs its own grant', async () => {
  const all = ['setAllowance', 'setFreeze', 'setPlatformFreeze'] as const;
  for (const [grants, expected] of [
    [[...allOn('player'), grant('platform.freeze.set', null)], 'forbidden'],
    [[enter], 'not_available'],
    [
      [
        enter,
        grant('account.summary.read', 'player'),
        grant('account.usage.read', 'player'),
        grant('account.allowance.set', 'other'),
      ],
      'not_available',
    ],
  ] as const) {
    const stack = setup({ grants: [...grants] });
    const results = [
      await stack.controls.setAllowance(stack.caller, command),
      await stack.controls.setFreeze(stack.caller, account),
      await stack.controls.setPlatformFreeze(stack.caller, platform),
    ];
    assert.deepEqual(
      results.map(code),
      all.map(() => expected),
    );
    assert.equal(stack.written(), 0);
  }
});

test('AD-5 the platform grant freezes no account and the account grant no platform', async () => {
  const platformOnly = setup({
    grants: [enter, grant('platform.freeze.set', null)],
  });
  assert.equal(
    code(await platformOnly.controls.setFreeze(platformOnly.caller, account)),
    'not_available',
  );
  const accountOnly = setup();
  assert.equal(
    code(
      await accountOnly.controls.setPlatformFreeze(
        accountOnly.caller,
        platform,
      ),
    ),
    'not_available',
  );
  assert.equal(accountOnly.audit.length, 0);
  assert.equal(platformOnly.written() + accountOnly.written(), 0);
});

test('AD-46 an invalid change is refused before anything is audited', async () => {
  const stack = setup();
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
      stack.controls.setAllowance.bind(stack.controls),
      undefined,
      [stack.caller, bad],
    );
    assert.equal(
      z.object({ code: z.string() }).parse(answer).code,
      'invalid_request',
    );
  }
  assert.equal(
    code(
      await stack.controls.setFreeze(stack.caller, {
        ...account,
        commandId: 'x',
      }),
    ),
    'invalid_request',
  );
  assert.equal(
    code(
      await stack.controls.setPlatformFreeze(stack.caller, {
        ...platform,
        reason: ' ',
      }),
    ),
    'invalid_request',
  );
  assert.deepEqual(stack.events, []);
  assert.deepEqual(stack.usage.statements, []);
});

test('AD-21 AD-22 a session that ended or a failed audit stops a change before Usage writes', async () => {
  for (const session of [
    'changed',
    'unauthenticated',
    'unavailable',
  ] as const) {
    const expected = session === 'changed' ? 'web_owner_changed' : session;
    const stack = setup({ sessions: [session] });
    assert.deepEqual(await stack.controls.setAllowance(stack.caller, command), {
      ok: false,
      code: expected,
    });
    const onPlatform = setup({ grants: everyAccount, sessions: [session] });
    assert.equal(
      code(
        await onPlatform.controls.setPlatformFreeze(
          onPlatform.caller,
          platform,
        ),
      ),
      expected,
    );
    assert.deepEqual(stack.usage.statements, []);
    assert.deepEqual(onPlatform.usage.statements, []);
  }
  const unaudited = setup({ auditFails: true });
  await assert.rejects(
    unaudited.controls.setAllowance(unaudited.caller, command),
  );
  assert.deepEqual(unaudited.usage.statements, []);
});

test('AD-15 AD-45 AD-47 a refused, stale or conflicting change rolls back and saves nothing', async () => {
  const stale = setup({
    grants: everyAccount,
    ledger: { platformFreeze: 3 },
  });
  const recorded = setup({
    grants: everyAccount,
    ledger: { recordedFreeze: freezeRow(1, null, COMMAND_ID) },
  });
  for (const [stack, expected] of [
    [stale, 'freeze_revision_mismatch'],
    [recorded, 'freeze_command_conflict'],
  ] as const) {
    assert.equal(
      code(await stack.controls.setPlatformFreeze(stack.caller, platform)),
      expected,
    );
    assert.equal(stack.written(), 0);
    assert.deepEqual(stack.usage.control(), ['begin', 'rollback']);
    assert.deepEqual(stack.failures, []);
  }
});

test('AD-14 the identical command resent answers the original receipt without a second write', async () => {
  const stack = setup({
    grants: everyAccount,
    ledger: {
      recordedFreeze: {
        ...freezeRow(1, null, COMMAND_ID),
        reason: 'runaway',
      },
    },
  });
  assert.deepEqual(
    await stack.controls.setPlatformFreeze(stack.caller, platform),
    { ok: true, value: { status: 'sameCommand', version: '1' } },
  );
  assert.equal(stack.written(), 0);
});

test('AD-29 a grant expired by the database clock before the write changes nothing', async () => {
  const stack = setup({
    grants: everyAccount,
    ledger: { grantCurrent: [false] },
  });
  assert.equal(
    code(await stack.controls.setPlatformFreeze(stack.caller, platform)),
    'not_available',
  );
  assert.equal(stack.written(), 0);
  assert.deepEqual(stack.usage.control(), ['begin', 'rollback']);
});

test('AD-29 a grant expired by the database clock right before commit rolls the written change back', async () => {
  const stack = setup({
    grants: everyAccount,
    ledger: { grantCurrent: [true, false] },
  });
  assert.equal(
    code(await stack.controls.setPlatformFreeze(stack.caller, platform)),
    'not_available',
  );
  assert.equal(stack.written(), 1);
  assert.deepEqual(stack.usage.control(), ['begin', 'rollback']);
  assert.deepEqual(stack.failures, []);
});

const lost = (statement: RegExp): LedgerFacts => ({
  failing: [
    {
      statement,
      error: Object.assign(new Error('secret'), {
        code: '08006',
        severity: 'FATAL',
      }),
    },
  ],
});

test('AD-15 AD-31 an unacknowledged commit is outcome_unknown and logged by its code', async () => {
  const stack = setup({ grants: everyAccount, ledger: lost(/^commit$/) });
  assert.equal(
    code(await stack.controls.setPlatformFreeze(stack.caller, platform)),
    'outcome_unknown',
  );
  assert.deepEqual(stack.failures, ['freeze-write commit_unknown']);
});

test('AD-15 AD-31 a database failure before the body finished saved nothing and is logged', async () => {
  const stack = setup({ ledger: lost(/insert into "usage_limit" /) });
  assert.equal(
    code(await stack.controls.setAllowance(stack.caller, command)),
    'unavailable',
  );
  assert.deepEqual(stack.failures, ['allowance-write transaction_failed']);
});

test('AD-15 an unexpected failure around the write is outcome_unknown, never "not saved"', async () => {
  const stack = setup({
    grants: everyAccount,
    ledger: {
      failing: [
        { statement: /pg_advisory_xact_lock/, error: new Error('odd') },
      ],
    },
  });
  assert.equal(
    code(await stack.controls.setPlatformFreeze(stack.caller, platform)),
    'outcome_unknown',
  );
  assert.deepEqual(stack.failures, ['freeze-write unknown']);
});

test('AD-28 a session that ended after the write withholds the receipt as itself', async () => {
  for (const [session, expected] of [
    ['unauthenticated', 'unauthenticated'],
    ['changed', 'web_owner_changed'],
    ['unavailable', 'outcome_unknown'],
  ] as const) {
    const stack = setup({ sessions: ['current', session] });
    assert.deepEqual(await stack.controls.setAllowance(stack.caller, command), {
      ok: false,
      code: expected,
    });
    assert.equal(stack.usage.inserts('usage_limit').length, 1);
  }
});

test('AD-15 a failure after Usage saved the change is outcome_unknown, never "not saved"', async () => {
  let asked = 0;
  let broken = false;
  const stack = setup({
    now: () => {
      if (broken) {
        throw new Error('secret');
      }
      return NOW;
    },
  });
  const result = await stack.controls.setAllowance(
    {
      actorId: 'staff',
      recheckSession() {
        asked += 1;
        broken = asked === 2;
        return Promise.resolve('current' as const);
      },
    },
    command,
  );
  assert.deepEqual(result, { ok: false, code: 'outcome_unknown' });
  assert.deepEqual(stack.usage.control(), ['begin', 'commit']);
  assert.deepEqual(stack.failures, ['allowance-write unknown']);
});

test('AD-28 a grant that expires after the commit answers outcome_unknown, neither refused nor a receipt', async () => {
  let time = NOW;
  let asked = 0;
  const stack = setup({ now: () => time });
  const result = await stack.controls.setAllowance(
    {
      actorId: 'staff',
      recheckSession() {
        asked += 1;
        // The second recheck follows the commit.
        if (asked === 2) {
          time = new Date(LATER);
        }
        return Promise.resolve('current' as const);
      },
    },
    command,
  );
  assert.deepEqual(result, { ok: false, code: 'outcome_unknown' });
  assert.equal(stack.usage.inserts('usage_limit').length, 1);
  assert.equal(stack.usage.control().at(-1), 'commit');
});

test('AD-15 AD-26 a failed account lookup before the write is not outcome_unknown', async () => {
  const stack = setup({ ledger: lost(/from "usage_account"/) });
  await assert.rejects(stack.controls.setAllowance(stack.caller, command));
  assert.equal(stack.written(), 0);
});
