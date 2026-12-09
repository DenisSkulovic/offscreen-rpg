import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accountUsageSchema,
  adminAccountSchema,
  adminGrantSchema,
  adminGrantsSchema,
  adminMeSchema,
  allowanceReceiptSchema,
  setAllowanceSchema,
} from '../src/schemas.js';

const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
const OTHER_ID = '7b9d2e14-5c3a-4f8e-a1b2-0c9d8e7f6a5b';
const AT = '2026-12-08T10:00:00.000Z';
const MAX_BIGINT = '9223372036854775807';

const accepts = (
  schema: { safeParse(value: unknown): { success: boolean } },
  value: unknown,
) => schema.safeParse(value).success;

const grant = {
  designationId: ID,
  actorUserId: 'staff-1',
  action: 'account.usage.read',
  resourceUserId: 'player-1',
  environment: 'offscreen-0123456789abcdef',
  purpose: 'local-development-administration',
  expiresAt: AT,
};

test('a grant names one known action and the right kind of target', () => {
  assert.ok(accepts(adminGrantSchema, grant));
  assert.ok(
    accepts(adminGrantSchema, {
      ...grant,
      action: 'control.enter',
      resourceUserId: null,
    }),
  );
  for (const wrong of [
    { action: 'account.delete' },
    { action: 'control.enter' },
    { resourceUserId: null },
    { resourceUserId: '' },
    { resourceUserId: 'line\nbreak' },
    { designationId: ID.toUpperCase() },
    { environment: 'production' },
    { purpose: 'support' },
    { expiresAt: '2026-02-30T00:00:00Z' },
    { expiresAt: '2026-12-08T10:00:00+02:00' },
    { wildcard: true },
  ]) {
    assert.ok(
      !accepts(adminGrantSchema, { ...grant, ...wrong }),
      JSON.stringify(wrong),
    );
  }
});

test('user IDs are limited by UTF-8 bytes, not characters', () => {
  const withTarget = (resourceUserId: string) => ({
    ...grant,
    resourceUserId,
  });
  assert.ok(accepts(adminGrantSchema, withTarget('é'.repeat(128))));
  assert.ok(!accepts(adminGrantSchema, withTarget('é'.repeat(129))));
});

test('a grant list refuses duplicates and more than 200 entries', () => {
  assert.ok(
    accepts(adminGrantsSchema, [
      grant,
      { ...grant, action: 'account.summary.read' },
    ]),
  );
  assert.ok(!accepts(adminGrantsSchema, [grant, grant]));
  assert.ok(
    !accepts(adminGrantsSchema, [grant, { ...grant, designationId: OTHER_ID }]),
  );
  const many = Array.from({ length: 201 }, (_, index) => ({
    ...grant,
    resourceUserId: `player-${index}`,
  }));
  assert.ok(accepts(adminGrantsSchema, many.slice(0, 200)));
  assert.ok(!accepts(adminGrantsSchema, many));
});

test('me and account responses carry no extra facts', () => {
  const me = { environment: grant.environment, actions: ['control.enter'] };
  assert.ok(accepts(adminMeSchema, me));
  assert.ok(
    !accepts(adminMeSchema, {
      ...me,
      actions: ['control.enter', 'control.enter'],
    }),
  );
  const account = {
    userId: 'player-1',
    name: 'Ada',
    createdAt: AT,
    observedAt: AT,
  };
  assert.ok(accepts(adminAccountSchema, account));
  assert.ok(
    !accepts(adminAccountSchema, { ...account, email: 'ada@example.test' }),
  );
});

const change = {
  laneId: ID,
  accountId: ID,
  expectedRevision: '0',
  limitMicrousd: '0',
  reason: 'local development',
};

test('an allowance cap is a canonical whole number within bigint', () => {
  assert.ok(accepts(setAllowanceSchema, change));
  assert.ok(
    accepts(setAllowanceSchema, { ...change, limitMicrousd: MAX_BIGINT }),
  );
  for (const limitMicrousd of [
    '9223372036854775808',
    '-1',
    '01',
    '1.5',
    '1e6',
    '',
    ' 1',
    5,
  ]) {
    assert.ok(
      !accepts(setAllowanceSchema, { ...change, limitMicrousd }),
      String(limitMicrousd),
    );
  }
});

test('an allowance change needs a plain reason and nothing extra', () => {
  assert.ok(
    accepts(setAllowanceSchema, { ...change, reason: 'a'.repeat(1024) }),
  );
  for (const reason of ['', '   ', 'two\nlines', 'a'.repeat(1025)]) {
    assert.ok(!accepts(setAllowanceSchema, { ...change, reason }));
  }
  assert.ok(!accepts(setAllowanceSchema, { ...change, transport: 'live' }));
});

test('a new change names its lane; only legacy replay omits it', () => {
  const { laneId, ...legacy } = change;
  assert.ok(accepts(setAllowanceSchema, legacy));
  for (const wrong of [laneId.toUpperCase(), 'lane-1', '', null]) {
    assert.ok(!accepts(setAllowanceSchema, { ...change, laneId: wrong }));
  }
});

const presentLane = {
  status: 'present',
  mode: 'synthetic_only',
  revision: '3',
  unresolvedEffect: false,
  unacknowledgedHold: false,
  resumeRequired: false,
};

const usage = {
  status: 'account',
  accountId: ID,
  enabled: false,
  accountRevision: '1',
  observedAt: AT,
  laneId: ID,
  transport: 'scripted',
  accountPolicy: {
    status: 'effective',
    revision: '2',
    rules: [
      {
        key: 'sponsored-lifetime',
        window: { kind: 'lifetime' },
        limitMicrousd: '0',
        settledMicrousd: '99999999999999999999999',
        heldMicrousd: '0',
        remainingMicrousd: '-99999999999999999999999',
      },
    ],
  },
  platformPolicy: { status: 'missing' },
  allowance: { status: 'effective', limitMicrousd: '0', revision: '2' },
  lifetimeUsage: {
    settledMicrousd: '99999999999999999999999',
    heldMicrousd: '0',
  },
  administrativeContext: presentLane,
  funding: 'unknown',
};

test('usage totals may exceed bigint and remaining may be negative', () => {
  assert.ok(accepts(accountUsageSchema, usage));
  for (const remainingMicrousd of ['-0', '+1', '1.0']) {
    const [rule] = usage.accountPolicy.rules;
    assert.ok(
      !accepts(accountUsageSchema, {
        ...usage,
        accountPolicy: {
          ...usage.accountPolicy,
          rules: [{ ...rule, remainingMicrousd }],
        },
      }),
      remainingMicrousd,
    );
  }
});

test('a missing allowance is not the same as a zero allowance', () => {
  assert.ok(
    accepts(accountUsageSchema, { ...usage, allowance: { status: 'missing' } }),
  );
  assert.ok(
    !accepts(accountUsageSchema, {
      ...usage,
      allowance: { status: 'missing', limitMicrousd: '0' },
    }),
  );
  assert.ok(
    accepts(accountUsageSchema, { status: 'missingAccount', observedAt: AT }),
  );
  assert.ok(
    !accepts(accountUsageSchema, {
      status: 'missingAccount',
      observedAt: AT,
      lifetimeUsage: usage.lifetimeUsage,
    }),
  );
});

test('usage accepts the live lane facts and refuses raw evidence', () => {
  assert.ok(
    accepts(accountUsageSchema, {
      ...usage,
      transport: 'live',
      administrativeContext: { ...presentLane, mode: 'live_enabled' },
    }),
  );
  assert.ok(!accepts(accountUsageSchema, { ...usage, routeApprovals: [] }));
});

test('figures always name one selected lane and transport', () => {
  for (const wrong of [
    Object.fromEntries(Object.entries(usage).filter(([k]) => k !== 'laneId')),
    { ...usage, transport: 'unknown' },
    { ...usage, administrativeContext: { status: 'missing' } },
  ]) {
    assert.ok(!accepts(accountUsageSchema, wrong));
  }
});

test('an account without a single lane carries no policy or money', () => {
  const withoutLane = {
    status: 'accountWithoutLane',
    accountId: ID,
    enabled: true,
    accountRevision: '1',
    observedAt: AT,
    administrativeContext: { status: 'ambiguous' },
  };
  assert.ok(accepts(accountUsageSchema, withoutLane));
  for (const extra of [
    { lifetimeUsage: usage.lifetimeUsage },
    { allowance: { status: 'missing' } },
    { accountPolicy: { status: 'missing' } },
    { transport: 'unknown' },
    { laneId: ID },
    { administrativeContext: presentLane },
    { administrativeContext: { status: 'unavailable' } },
  ]) {
    assert.ok(
      !accepts(accountUsageSchema, { ...withoutLane, ...extra }),
      JSON.stringify(extra),
    );
  }
});

test('a receipt says what was applied and at which revision', () => {
  const receipt = { status: 'applied', actionId: ID, resultRevision: '1' };
  assert.ok(accepts(allowanceReceiptSchema, receipt));
  assert.ok(
    accepts(allowanceReceiptSchema, { ...receipt, status: 'sameCommand' }),
  );
  for (const wrong of [
    { status: 'pending' },
    { resultRevision: '0' },
    { limitMicrousd: '1' },
  ]) {
    assert.ok(!accepts(allowanceReceiptSchema, { ...receipt, ...wrong }));
  }
});
