import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allOn,
  ENVIRONMENT,
  enter,
  grant,
  LATER,
  NOW,
} from '../../test/fixtures/operator.js';
import {
  coversPermission,
  ENTER_CONTROL,
  listUnexpiredGrants,
  mapSummaryGrants,
  toLapsedRefusal,
  toSessionRefusal,
  trustGrants,
} from './access.rules.js';

test('AD-20 grants of another environment are refused at startup', () => {
  assert.throws(
    () =>
      trustGrants({
        environment: ENVIRONMENT,
        grants: [{ ...enter, environment: 'offscreen-ffffffffffffffff' }],
      }),
    /another environment/,
  );
});

test('AD-20 a malformed grant set or environment is rejected wholesale', () => {
  const malformed = { ...enter, resourceUserId: 'player' };
  assert.throws(() =>
    trustGrants({ environment: ENVIRONMENT, grants: [enter, malformed] }),
  );
  assert.throws(() => trustGrants({ environment: 'production', grants: [] }));
});

test('AD-19 the trusted grants are a frozen copy of what was given', () => {
  const given = [enter];
  const trusted = trustGrants({ environment: ENVIRONMENT, grants: given });
  given.push(...allOn('player'));
  assert.deepEqual(trusted.grants, [enter]);
  assert.ok(trusted.grants.every((one) => Object.isFrozen(one)));
  assert.equal(trusted.environment, ENVIRONMENT);
});

test('AD-20 a grant is dead at the instant it expires, and works one millisecond before', () => {
  const dying = grant('account.summary.read', 'player', {
    expiresAt: NOW.toISOString(),
  });
  assert.deepEqual(listUnexpiredGrants([dying], 'staff', NOW), []);
  assert.deepEqual(
    listUnexpiredGrants([dying], 'staff', new Date(NOW.getTime() - 1)),
    [dying],
  );
});

test('AD-19 only the actor’s own grants count', () => {
  const theirs = grant('control.enter', null, { actorUserId: 'someone' });
  assert.deepEqual(listUnexpiredGrants([theirs, enter], 'staff', NOW), [enter]);
  assert.equal(enter.expiresAt, LATER);
});

test('AD-5 a grant covers only its own action on its own target', () => {
  const read = grant('account.usage.read', 'player');
  const covers = (action: typeof read.action, resourceUserId: string | null) =>
    coversPermission(read, { action, resourceUserId });
  assert.ok(covers('account.usage.read', 'player'));
  assert.ok(!covers('account.usage.read', 'other'));
  assert.ok(!covers('account.usage.read', null));
  assert.ok(!covers('account.summary.read', 'player'));
  assert.ok(!covers('account.allowance.set', 'player'));
});

test('AD-6 only the Usage and allowance grants without a target cover every account', () => {
  const target = { resourceUserId: 'player' };
  for (const action of [
    'account.usage.read',
    'account.allowance.set',
  ] as const) {
    assert.ok(
      coversPermission(grant(action, null), { action, ...target }),
      action,
    );
  }
  for (const action of [
    'account.summary.read',
    'control.enter',
    'platform.freeze.set',
  ] as const) {
    assert.ok(
      !coversPermission(grant(action, null), { action, ...target }),
      action,
    );
  }
  assert.ok(coversPermission(enter, ENTER_CONTROL));
});

test('AD-21 AD-26 every session answer but current refuses, an unknown one too', () => {
  assert.equal(toSessionRefusal('current'), undefined);
  assert.equal(toSessionRefusal('changed'), 'web_owner_changed');
  assert.equal(toSessionRefusal('unauthenticated'), 'unauthenticated');
  assert.equal(toSessionRefusal('unavailable'), 'unavailable');
  // A host outside the type: it must not be read as current.
  assert.equal(
    Reflect.apply(toSessionRefusal, undefined, ['expired']),
    'unavailable',
  );
});

test('AD-7 AD-9 a lapsed shell is forbidden and any other lapsed grant not available', () => {
  assert.equal(toLapsedRefusal(ENTER_CONTROL), 'forbidden');
  for (const action of [
    'account.summary.read',
    'account.usage.read',
    'account.allowance.set',
    'platform.freeze.set',
  ] as const) {
    assert.equal(
      toLapsedRefusal({ action, resourceUserId: null }),
      'not_available',
    );
  }
});

test('AD-8 only summary grants that name a user are listed, by that user', () => {
  const summary = grant('account.summary.read', 'player');
  const listed = mapSummaryGrants([
    enter,
    summary,
    grant('account.summary.read', null),
    grant('account.usage.read', 'other'),
    grant('account.allowance.set', 'gone'),
  ]);
  assert.deepEqual([...listed], [['player', summary]]);
});
