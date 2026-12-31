import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  accountUsageSchema,
  adminAccountSchema,
  adminAccountsSchema,
  adminGrantSchema,
  adminGrantsSchema,
  adminMeSchema,
  adminProblemSchema,
  allowanceReceiptSchema,
  setAllowanceSchema,
  spendingPageSchema,
  spendingQuerySchema,
} from './admin.schema.js';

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

test('AD-5 AD-20 a grant names one known action and the right kind of target', () => {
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
    { action: 'account.summary.read', resourceUserId: null },
    { action: 'platform.freeze.set' },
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

test('AD-20 a grant’s user IDs are limited by UTF-8 bytes, not characters', () => {
  const withTarget = (resourceUserId: string) => ({
    ...grant,
    resourceUserId,
  });
  assert.ok(accepts(adminGrantSchema, withTarget('é'.repeat(128))));
  assert.ok(!accepts(adminGrantSchema, withTarget('é'.repeat(129))));
});

test('AD-20 a grant list refuses duplicates and more than 200 entries', () => {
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
    resourceUserId: `player-${String(index)}`,
  }));
  assert.ok(accepts(adminGrantsSchema, many.slice(0, 200)));
  assert.ok(!accepts(adminGrantsSchema, many));
});

test('AD-7 AD-8 me and account responses carry no extra facts', () => {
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
  mode: 'live',
  accountId: ID,
  expectedVersion: null,
  limitMicrousd: '0',
  reason: 'local development',
};

test('AD-46 AD-67 an allowance cap is a canonical whole number within bigint', () => {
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

test('AD-46 an allowance change needs a plain reason and nothing extra', () => {
  assert.ok(
    accepts(setAllowanceSchema, { ...change, reason: 'a'.repeat(1024) }),
  );
  for (const reason of ['', '   ', 'two\nlines', 'a'.repeat(1025)]) {
    assert.ok(!accepts(setAllowanceSchema, { ...change, reason }));
  }
  assert.ok(!accepts(setAllowanceSchema, { ...change, window: 'day' }));
  assert.ok(!accepts(setAllowanceSchema, { ...change, scope: 'platform' }));
});

test('AD-10 AD-46 a change names exactly one mode and the expected limit version', () => {
  assert.ok(accepts(setAllowanceSchema, { ...change, mode: 'scripted' }));
  assert.ok(accepts(setAllowanceSchema, { ...change, expectedVersion: '3' }));
  for (const mode of ['both', '', undefined, 'LIVE']) {
    assert.ok(!accepts(setAllowanceSchema, { ...change, mode }), String(mode));
  }
  // No limit yet is null, never version 0.
  for (const expectedVersion of ['0', '-1', '01', undefined, 1]) {
    assert.ok(
      !accepts(setAllowanceSchema, { ...change, expectedVersion }),
      String(expectedVersion),
    );
  }
  for (const accountId of [ID.toUpperCase(), 'account-1', '']) {
    assert.ok(!accepts(setAllowanceSchema, { ...change, accountId }));
  }
});

const everything = { source: null, provider: null, item: null };
const limit = {
  payer: 'account',
  scope: everything,
  window: 'lifetime',
  durationMinutes: null,
  limitMicrousd: '0',
  version: '2',
  periodStart: null,
  periodEnd: null,
  countedMicrousd: '99999999999999999999999',
  settledMicrousd: '99999999999999999999999',
  heldMicrousd: '0',
  remainingMicrousd: '-99999999999999999999999',
};
const spent = {
  scope: { source: 'language-model', provider: 'openrouter', item: null },
  settledMicrousd: '99999999999999999999999',
  heldMicrousd: '0',
};
const modeUsage = (limits: readonly object[]) => ({
  limits,
  provisionalMicrousd: '0',
  spending: { scopes: [spent], next: null },
});
const usage = {
  status: 'account',
  accountId: ID,
  observedAt: AT,
  modes: {
    scripted: modeUsage([]),
    live: modeUsage([
      limit,
      { ...limit, payer: 'platform', window: 'day' },
      {
        ...limit,
        scope: { source: 'language-model', provider: null, item: null },
        window: 'elapsed',
        durationMinutes: 60,
        periodStart: AT,
        periodEnd: AT,
      },
    ]),
  },
};
const withLiveLimit = (changed: object) => ({
  ...usage,
  modes: { ...usage.modes, live: modeUsage([{ ...limit, ...changed }]) },
});

test('AD-11 AD-67 usage totals may exceed bigint and remaining may be negative', () => {
  assert.ok(accepts(accountUsageSchema, usage));
  for (const remainingMicrousd of ['-0', '+1', '1.0']) {
    assert.ok(
      !accepts(accountUsageSchema, withLiveLimit({ remainingMicrousd })),
      remainingMicrousd,
    );
  }
  assert.ok(
    !accepts(
      accountUsageSchema,
      withLiveLimit({ settledMicrousd: '1'.repeat(101) }),
    ),
  );
});

test('AD-77 the page reads an answer of the next release, which names no held or counted amount', () => {
  const { countedMicrousd: _counted, heldMicrousd: _held, ...bare } = limit;
  const { heldMicrousd: _scopeHeld, ...bareScope } = spent;
  assert.ok(
    accepts(accountUsageSchema, {
      ...usage,
      modes: {
        ...usage.modes,
        live: {
          ...modeUsage([bare]),
          spending: { scopes: [bareScope], next: null },
        },
      },
    }),
  );
});

test('AD-10 AD-11 every figure belongs to one mode, scope and window', () => {
  for (const changed of [
    { payer: 'story' },
    { scope: 'story' },
    { scope: { source: null, provider: null, item: 'model' } },
    { scope: { source: 'a', provider: 'b', item: 'c', extra: 'd' } },
    { window: 'rolling' },
    { durationMinutes: 0 },
    { version: '0' },
    { selector: {} },
  ]) {
    assert.ok(
      !accepts(accountUsageSchema, withLiveLimit(changed)),
      JSON.stringify(changed),
    );
  }
  const { live: _live, ...onlyScripted } = usage.modes;
  assert.ok(!accepts(accountUsageSchema, { ...usage, modes: onlyScripted }));
  assert.ok(
    !accepts(accountUsageSchema, {
      ...usage,
      modes: { ...usage.modes, both: modeUsage([]) },
    }),
  );
});

test('AD-11 there is no fixed number of limits and no cap on sources', () => {
  const limits = Array.from({ length: 64 }, () => limit);
  assert.ok(accepts(accountUsageSchema, withLiveLimit({})));
  assert.ok(
    accepts(accountUsageSchema, {
      ...usage,
      modes: { ...usage.modes, live: modeUsage(limits) },
    }),
  );
  assert.ok(
    !accepts(accountUsageSchema, {
      ...usage,
      modes: { ...usage.modes, live: modeUsage([...limits, limit]) },
    }),
  );
});

test('AD-39 spending comes a page at a time and resumes from the last scope', () => {
  const page = {
    status: 'page',
    observedAt: AT,
    scopes: [spent],
    next: spent.scope,
  };
  assert.ok(accepts(spendingPageSchema, page));
  assert.ok(accepts(spendingPageSchema, { ...page, next: null }));
  assert.ok(!accepts(spendingPageSchema, { ...page, extra: 1 }));
  assert.ok(!accepts(spendingPageSchema, { ...page, next: { source: 's' } }));
  assert.ok(
    accepts(spendingPageSchema, { status: 'missingAccount', observedAt: AT }),
  );
  const query = (after: string) => ({ mode: 'live', cursor: after });
  assert.deepEqual(
    spendingQuerySchema.parse(query(JSON.stringify(spent.scope))),
    { mode: 'live', cursor: spent.scope },
  );
  for (const after of [
    'not json',
    '{}',
    JSON.stringify({ ...spent.scope, item: 'x', source: null }),
    JSON.stringify({ ...spent.scope, source: 'a\u001fb' }),
  ]) {
    assert.ok(!accepts(spendingQuerySchema, query(after)), after);
  }
  assert.ok(!accepts(spendingQuerySchema, { mode: 'other', cursor: '{}' }));
});

test('AD-40 a missing account is not an account with no limits', () => {
  assert.ok(
    accepts(accountUsageSchema, {
      status: 'missingAccount',
      observedAt: AT,
    }),
  );
  assert.ok(
    !accepts(accountUsageSchema, {
      status: 'missingAccount',
      observedAt: AT,
      modes: usage.modes,
    }),
  );
  assert.ok(!accepts(accountUsageSchema, { ...usage, routeApprovals: [] }));
});

test('AD-14 a receipt says what was applied and at which version', () => {
  const receipt = { status: 'applied', version: '1' };
  assert.ok(accepts(allowanceReceiptSchema, receipt));
  assert.ok(
    accepts(allowanceReceiptSchema, { ...receipt, status: 'sameCommand' }),
  );
  for (const wrong of [
    { status: 'pending' },
    { version: '0' },
    { limitMicrousd: '1' },
  ]) {
    assert.ok(!accepts(allowanceReceiptSchema, { ...receipt, ...wrong }));
  }
});

test('AD-6 the Usage and allowance grants may leave the target out', () => {
  for (const action of ['account.usage.read', 'account.allowance.set']) {
    assert.ok(
      accepts(adminGrantSchema, { ...grant, action, resourceUserId: null }),
      action,
    );
  }
});

test('AD-20 one actor, action, target and environment is granted once across designations, and a designation names an action and target once', () => {
  assert.ok(
    accepts(adminGrantsSchema, [
      grant,
      { ...grant, designationId: OTHER_ID, resourceUserId: 'player-2' },
    ]),
  );
  assert.ok(
    accepts(adminGrantsSchema, [
      grant,
      { ...grant, designationId: OTHER_ID, actorUserId: 'staff-2' },
    ]),
  );
  // The same designation may not name one action and target twice, even for another actor.
  assert.ok(
    !accepts(adminGrantsSchema, [grant, { ...grant, actorUserId: 'staff-2' }]),
  );
});

test('AD-8 an account list holds at most 200 summaries with no other fact', () => {
  const summary = { userId: 'p', name: 'n', createdAt: AT };
  const list = (count: number) => ({
    accounts: Array.from({ length: count }, () => summary),
    observedAt: AT,
  });
  assert.ok(accepts(adminAccountsSchema, list(200)));
  assert.ok(!accepts(adminAccountsSchema, list(201)));
  assert.ok(
    !accepts(adminAccountsSchema, {
      accounts: [{ ...summary, avatar: 'x' }],
      observedAt: AT,
    }),
  );
});

test('AD-46 a spending page holds 100 scopes at most, a scope part 256 bytes and a query 2048 characters', () => {
  const page = (count: number) => ({
    status: 'page',
    observedAt: AT,
    scopes: Array.from({ length: count }, () => spent),
    next: null,
  });
  assert.ok(accepts(spendingPageSchema, page(100)));
  assert.ok(!accepts(spendingPageSchema, page(101)));
  const sized = (bytes: number) => ({
    ...page(0),
    next: { source: 'a'.repeat(bytes), provider: null, item: null },
  });
  assert.ok(accepts(spendingPageSchema, sized(256)));
  assert.ok(!accepts(spendingPageSchema, sized(257)));
  const text = JSON.stringify(spent.scope);
  assert.ok(
    accepts(spendingQuerySchema, {
      mode: 'live',
      cursor: text.padEnd(2048),
    }),
  );
  assert.ok(
    !accepts(spendingQuerySchema, {
      mode: 'live',
      cursor: text.padEnd(2049),
    }),
  );
});

test('AD-46 a user without an account has no limit version', () => {
  assert.ok(accepts(setAllowanceSchema, { ...change, accountId: null }));
  assert.ok(
    !accepts(setAllowanceSchema, {
      ...change,
      accountId: null,
      expectedVersion: '1',
    }),
  );
});

test('AD-31 a refusal’s body carries its code and request ID and no detail', () => {
  const problem = {
    type: 'about:blank',
    title: 'Not found',
    status: 404,
    code: 'not_available',
    requestId: ID,
  };
  assert.ok(accepts(adminProblemSchema, problem));
  assert.ok(!accepts(adminProblemSchema, { ...problem, detail: 'no user' }));
  assert.ok(!accepts(adminProblemSchema, { ...problem, status: 200 }));
});
