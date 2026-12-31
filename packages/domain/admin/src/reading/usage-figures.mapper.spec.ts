import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ID } from '../../test/fixtures/operator.js';
import {
  toAccountPage,
  toAccountFreeze,
  toBothModes,
  toFreeze,
  toModeFigures,
  toSpendingPage,
} from './usage-figures.mapper.js';

const AT = '2026-12-08T09:00:00.000Z';
const AT_OFFSET = '2026-12-08 11:00:00+02';

const state = {
  frozen: true,
  version: 2,
  operatorId: 'staff',
  reason: 'why',
  changedAt: AT_OFFSET,
};
const wired = { ...state, version: '2', changedAt: AT };

const totals = {
  allowanceMicrousd: 9223372036854775807n,
  spentMicrousd: 2n,
  provisionalMicrousd: 1n,
};
const listed = (userId: string) => ({
  userId,
  createdAt: AT_OFFSET,
  frozen: false,
  spentTodayMicrousd: 3n,
  modes: {
    scripted: { ...totals, allowanceMicrousd: null },
    live: totals,
  },
});
const users = (count: number) =>
  Array.from({ length: count }, (_, i) => listed(`user-${String(i + 10)}`));

test('AD-11 AD-43 a freeze is shown with a text version and an ISO instant, none as null', () => {
  assert.deepEqual(toFreeze(state), wired);
  assert.equal(toFreeze(undefined), null);
});

test('AD-17 the account list shows exact decimal totals and only these fields', () => {
  const page = toAccountPage(
    [{ ...listed('player'), ...{ email: 'a@example.test' } }],
    50,
    AT,
  );
  assert.deepEqual(page, {
    accounts: [
      {
        userId: 'player',
        createdAt: AT,
        frozen: false,
        spentTodayMicrousd: '3',
        modes: {
          scripted: {
            allowanceMicrousd: null,
            spentMicrousd: '2',
            provisionalMicrousd: '1',
          },
          live: {
            allowanceMicrousd: '9223372036854775807',
            spentMicrousd: '2',
            provisionalMicrousd: '1',
          },
        },
      },
    ],
    next: null,
    observedAt: AT,
  });
});

test('AD-17 next is the place of the last shown account, and only when one row more was read', () => {
  assert.equal(toAccountPage(users(2), 2, AT).next, null);
  const more = toAccountPage(users(3), 2, AT);
  assert.equal(more.accounts.length, 2);
  assert.deepEqual(more.next, {
    spentTodayMicrousd: '3',
    userId: 'user-11',
  });
  assert.equal(toAccountPage([], 2, AT).next, null);
});

const spent = (source: string) => ({
  source,
  provider: null,
  item: null,
  settledMicrousd: 5n,
  heldMicrousd: 1n,
});
const scope = (source: string) => ({ source, provider: null, item: null });
const page = (count: number) =>
  toSpendingPage(
    { kind: 'page', scopes: ['a', 'b', 'c'].slice(0, count).map(spent) },
    2,
  );

test('AD-39 next is the last shown scope, and only when one scope more was read', () => {
  assert.equal(page(2).next, null);
  assert.equal(page(0).next, null);
  assert.deepEqual(page(3), {
    status: 'page',
    scopes: ['a', 'b'].map((source) => ({
      scope: scope(source),
      settledMicrousd: '5',
      heldMicrousd: '0',
    })),
    next: scope('b'),
  });
});

const limit = {
  accountId: null,
  scope: scope('a'),
  window: 'day' as const,
  durationMinutes: null,
  limitMicrousd: 10n,
  version: 3,
  periodStart: AT,
  periodEnd: AT,
  countedMicrousd: 6n,
  settledMicrousd: 5n,
  heldMicrousd: 1n,
  remainingMicrousd: -4n,
};
const usage = {
  kind: 'account' as const,
  accountId: ID,
  freeze: state,
  mode: 'live' as const,
  provisionalMicrousd: 7n,
  limits: [limit, { ...limit, accountId: ID }],
};

test('AD-11 every limit keeps its payer, scope, window, version, period and exact amounts', () => {
  const figures = toModeFigures(usage, page(1));
  const wiredLimit = {
    payer: 'platform',
    scope: scope('a'),
    window: 'day',
    durationMinutes: null,
    limitMicrousd: '10',
    version: '3',
    periodStart: AT,
    periodEnd: AT,
    countedMicrousd: '5',
    settledMicrousd: '5',
    heldMicrousd: '0',
    remainingMicrousd: '-4',
  };
  assert.deepEqual(figures?.mode.limits, [
    wiredLimit,
    { ...wiredLimit, payer: 'account' },
  ]);
  assert.equal(figures.mode.provisionalMicrousd, '7');
  assert.equal(figures.accountId, ID);
});

test('AD-40 a mode without an account or a spending page has no figures', () => {
  const missing = { kind: 'account_missing' as const };
  assert.equal(toModeFigures(missing, page(1)), undefined);
  assert.equal(toModeFigures(usage, { status: 'account_missing' }), undefined);
});

test('AD-10 AD-40 both modes stay apart, and either one missing is missingAccount', () => {
  const scripted = toModeFigures({ ...usage, limits: [] }, page(1));
  const live = toModeFigures(usage, page(2));
  assert.ok(scripted && live);
  const both = toBothModes(scripted, live, AT);
  assert.deepEqual(both, {
    status: 'account',
    accountId: ID,
    observedAt: AT,
    modes: { scripted: scripted.mode, live: live.mode },
  });
  const missing = { status: 'missingAccount', observedAt: AT };
  assert.deepEqual(toBothModes(undefined, live, AT), missing);
  assert.deepEqual(toBothModes(scripted, undefined, AT), missing);
});

test('AD-73 an account’s freeze answer holds both freezes in the wire’s shape, or says the account is missing', () => {
  const own = { kind: 'account' as const, accountId: ID, freeze: state };
  assert.deepEqual(toAccountFreeze(own, state, AT), {
    status: 'account',
    accountId: ID,
    accountFreeze: wired,
    platformFreeze: wired,
    observedAt: AT,
  });
  const missing = { kind: 'account_missing' as const };
  assert.deepEqual(toAccountFreeze(missing, undefined, AT), {
    status: 'missingAccount',
    platformFreeze: null,
    observedAt: AT,
  });
});

test('AD-77 no figure of a limit or of a scope says what running work holds: the page before is told 0', () => {
  const figures = toModeFigures(usage, page(1));
  assert.ok(figures);
  for (const shown of figures.mode.limits) {
    assert.equal(shown.heldMicrousd, '0');
    assert.equal(shown.countedMicrousd, shown.settledMicrousd);
  }
  assert.deepEqual(
    figures.mode.spending.scopes.map(({ heldMicrousd }) => heldMicrousd),
    ['0'],
  );
});
