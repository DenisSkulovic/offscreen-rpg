import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkRevisionVector,
  checkRuleContinuity,
  deriveTotals,
  firstFailingRule,
  mandatoryRuleGap,
  requiredScopes,
  resolveSnapshot,
  ruleRemaining,
  scopeId,
  selectorMatches,
  SPONSORED_RULE_KEY,
  type RuleProjectionFacts,
  type ScopeRules,
} from '../../src/budgets.js';
import { checkSponsoredAllowance } from '../../src/composition/admission.js';
import { decideLane, type LaneFacts } from '../../src/db/queries.js';
import { parseDecimal } from '../../src/money.js';
import { dispositionOf, operationDisposition } from '../../src/operations.js';
import type { MoneyRule } from '../../src/schemas.js';

const usd = parseDecimal;
const ACCOUNT = '11111111-1111-4111-8111-111111111111';

test('A is the sum of per-attempt ceilings, never the ceiling of the sum', () => {
  const totals = deriveTotals({
    capMicrousd: 100n,
    open: true,
    attempts: [
      { state: 'settled', reservedMicrousd: 10n, actualUsd: usd('0.0000011') },
      { state: 'settled', reservedMicrousd: 10n, actualUsd: usd('0.0000011') },
    ],
  });
  // ceil(1.1) + ceil(1.1) = 4, not ceil(2.2) = 3.
  assert.equal(totals.settled, 4n);
  assert.equal(totals.unreserved, 96n);
  assert.equal(totals.hold, 96n);
});

test('P counts reserved, committed and uncertain bounds and never released ones', () => {
  const totals = deriveTotals({
    capMicrousd: 1000n,
    open: true,
    attempts: [
      { state: 'reserved', reservedMicrousd: 100n },
      { state: 'dispatch_committed', reservedMicrousd: 200n },
      { state: 'uncertain', reservedMicrousd: 300n },
      { state: 'released', reservedMicrousd: 400n },
      { state: 'settled', reservedMicrousd: 50n, actualUsd: usd('0.00001') },
    ],
  });
  assert.equal(totals.pending, 600n);
  assert.equal(totals.settled, 10n);
  assert.equal(totals.unreserved, 390n);
  assert.equal(totals.hold, 990n);
  assert.equal(totals.settled + totals.hold, 1000n);
});

test('a closed operation holds only pending exposure, and overrun is booked in full', () => {
  const closed = deriveTotals({
    capMicrousd: 1000n,
    open: false,
    attempts: [{ state: 'uncertain', reservedMicrousd: 300n }],
  });
  assert.equal(closed.unreserved, 0n);
  assert.equal(closed.hold, 300n);

  const overrun = deriveTotals({
    capMicrousd: 100n,
    open: true,
    attempts: [
      { state: 'settled', reservedMicrousd: 100n, actualUsd: usd('0.00025') },
      { state: 'reserved', reservedMicrousd: 0n },
    ],
  });
  assert.equal(overrun.settled, 250n);
  assert.equal(overrun.unreserved, 0n);
  assert.equal(overrun.hold, 0n);
  assert.throws(() =>
    deriveTotals({
      capMicrousd: 1n,
      open: true,
      attempts: [{ state: 'settled', reservedMicrousd: 1n }],
    }),
  );
});

const facts = (
  key: string,
  limit: bigint,
  settledInWindow: bigint,
  held: bigint,
): RuleProjectionFacts => ({
  scope: { kind: 'platform', key: 'platform' },
  key,
  limitMicrousd: limit,
  settledInWindow,
  held,
});

test('rollover forgets the settled debit but never the held exposure', () => {
  const before = facts('day', 1000n, 700n, 200n);
  const afterRollover = facts('day', 1000n, 0n, 200n);
  assert.equal(ruleRemaining(before), 100n);
  assert.equal(ruleRemaining(afterRollover), 800n);
  // The uncertain 200 still counts, so it can never be re-spent after midnight.
  assert.equal(firstFailingRule([afterRollover], 801n)?.key, 'day');
  assert.equal(firstFailingRule([afterRollover], 800n), undefined);
});

test('overlapping rules are independent and the tightest one denies', () => {
  const rules = [
    facts('lifetime', 10_000n, 100n, 100n),
    facts('day', 500n, 100n, 100n),
    facts('model', 250n, 100n, 100n),
  ];
  assert.equal(firstFailingRule(rules, 50n), undefined);
  assert.equal(firstFailingRule(rules, 51n)?.key, 'model');
  assert.equal(firstFailingRule(rules, 301n)?.key, 'day');
  // A lowered cap or overrun leaves a negative remainder: reserve (needed 0) denies.
  const over = facts('over', 100n, 90n, 20n);
  assert.equal(ruleRemaining(over), -10n);
  assert.equal(firstFailingRule([over], 0n)?.key, 'over');
  assert.equal(
    firstFailingRule([facts('flush', 100n, 60n, 40n)], 0n),
    undefined,
  );
});

const rule = (
  key: string,
  limit: string,
  window: MoneyRule['window'] = { kind: 'lifetime' },
  selector?: MoneyRule['selector'],
): MoneyRule => ({
  key,
  limitMicrousd: limit,
  window,
  ...(selector === undefined ? {} : { selector }),
});

test('selectors match exact fields only and an empty selector matches all', () => {
  const operation = {
    capability: 'chat',
    routeId: 'r1',
    providerId: 'p1',
    modelId: 'm1',
    purpose: 'story',
  };
  assert.equal(selectorMatches(undefined, operation), true);
  assert.equal(selectorMatches({}, operation), true);
  assert.equal(
    selectorMatches({ modelId: 'm1', purpose: 'story' }, operation),
    true,
  );
  assert.equal(selectorMatches({ modelId: 'M1' }, operation), false);
  assert.equal(
    selectorMatches({ providerId: 'p1', modelId: 'm2' }, operation),
    false,
  );
});

test('required scopes and the revision vector must agree exactly', () => {
  const required = requiredScopes({ accountId: ACCOUNT });
  assert.deepEqual(
    required.map((scope) => scope.kind),
    ['platform', 'account'],
  );
  const entry = (
    scopeKind: 'platform' | 'account' | 'story',
    scopeKey: string,
  ) => ({
    scopeKind,
    scopeKey,
    revision: '1',
    digest: 'a'.repeat(64),
  });
  const full = [entry('platform', 'platform'), entry('account', ACCOUNT)];
  assert.equal(checkRevisionVector(full, required), undefined);
  assert.equal(
    checkRevisionVector(full.slice(0, 1), required),
    'missing_scope',
  );
  // A historical three-scope vector names a scope that no longer funds anything.
  assert.equal(
    checkRevisionVector([...full, entry('story', 'story-1')], required),
    'unexpected_scope',
  );
  assert.equal(
    checkRevisionVector([...full, entry('platform', 'platform')], required),
    'unexpected_scope',
  );
});

test('a missing snapshot denies while an explicitly empty one is valid', () => {
  const required = requiredScopes({ accountId: ACCOUNT });
  const stored = (account: readonly MoneyRule[] | undefined): ScopeRules =>
    new Map([
      [scopeId(required[0]!), [rule('life', '9')]],
      [scopeId(required[1]!), account],
    ]);
  assert.equal(resolveSnapshot(required, stored([])), undefined);
  assert.equal(
    resolveSnapshot(required, stored(undefined)),
    'snapshot_missing',
  );
  assert.equal(
    resolveSnapshot(required, new Map([[scopeId(required[1]!), []]])),
    'snapshot_missing',
  );
  const many = Array.from({ length: 21 }, (_, index) => rule(`r${index}`, '1'));
  assert.equal(resolveSnapshot(required, stored(many)), 'too_many_rules');
});

test('platform and account need an unfiltered lifetime cap, platform also a local day', () => {
  const life = rule('life', '10');
  const day = rule('day', '5', { kind: 'local_day', zone: 'Europe/Vilnius' });
  const filtered = rule(
    'life-m',
    '10',
    { kind: 'lifetime' },
    { modelId: 'm1' },
  );
  assert.equal(mandatoryRuleGap('platform', [life, day]), undefined);
  assert.equal(mandatoryRuleGap('platform', [life]), 'local_day');
  assert.equal(mandatoryRuleGap('platform', [filtered, day]), 'lifetime');
  assert.equal(mandatoryRuleGap('account', [life]), undefined);
  assert.equal(mandatoryRuleGap('account', []), 'lifetime');
  assert.equal(mandatoryRuleGap('story', []), undefined);
});

test('a new revision keeps stable keys and semantics; only the cap may change', () => {
  const day = (limit: string) =>
    rule('day', limit, { kind: 'local_day', zone: 'Europe/Vilnius' });
  const previous = [rule('life', '10'), day('5')];
  assert.equal(
    checkRuleContinuity(previous, [
      rule('life', '99'),
      day('1'),
      rule('extra', '3'),
    ]),
    undefined,
  );
  assert.equal(
    checkRuleContinuity(previous, [rule('life', '10')]),
    'rule_removed',
  );
  assert.equal(
    checkRuleContinuity(previous, [
      rule('life', '10', { kind: 'rolling', durationSeconds: 60 }),
      day('5'),
    ]),
    'window_changed',
  );
  assert.equal(
    checkRuleContinuity(previous, [
      rule('life', '10', { kind: 'lifetime' }, { modelId: 'm1' }),
      day('5'),
    ]),
    'selector_changed',
  );
  // An absent selector and an empty one are the same selector.
  assert.equal(
    checkRuleContinuity(
      [rule('k', '1')],
      [rule('k', '2', { kind: 'lifetime' }, {})],
    ),
    undefined,
  );
});

const sponsored = (
  limit = '5',
  window: MoneyRule['window'] = { kind: 'lifetime' },
  selector?: MoneyRule['selector'],
): MoneyRule => rule(SPONSORED_RULE_KEY, limit, window, selector);
const ADMITTED = { status: 'admitted' } as const;
const MISSING = { status: 'denied', reason: 'sponsored_rule_missing' } as const;

test('sponsored allowance: exactly one plain lifetime rule with the key admits', () => {
  assert.equal(SPONSORED_RULE_KEY, 'sponsored-lifetime');
  assert.deepEqual(
    checkSponsoredAllowance([
      rule('other', '9', { kind: 'rolling', durationSeconds: 60 }),
      sponsored(),
    ]),
    ADMITTED,
  );
});

test('sponsored allowance: another unfiltered lifetime rule is not the allowance', () => {
  assert.deepEqual(checkSponsoredAllowance([]), MISSING);
  assert.deepEqual(
    checkSponsoredAllowance([rule('account-life', '9')]),
    MISSING,
  );
  // That rule still satisfies the generic mandatory lifetime cap: the two predicates differ.
  assert.equal(
    mandatoryRuleGap('account', [rule('account-life', '9')]),
    undefined,
  );
});

test('sponsored allowance: the named rule with another window or any selector refuses', () => {
  for (const accountRules of [
    [sponsored('5', { kind: 'rolling', durationSeconds: 60 })],
    [sponsored('5', { kind: 'local_day', zone: 'Europe/Vilnius' })],
    [sponsored('5', { kind: 'lifetime' }, {})],
    [sponsored('5', { kind: 'lifetime' }, { purpose: 'opening' })],
  ]) {
    assert.deepEqual(checkSponsoredAllowance(accountRules), MISSING);
  }
  // An empty selector is unfiltered for the mandatory cap, but not a plain allowance.
  assert.equal(
    mandatoryRuleGap('account', [sponsored('5', { kind: 'lifetime' }, {})]),
    undefined,
  );
});

test('sponsored allowance: duplicated matching rules are ambiguous at the pure boundary', () => {
  assert.deepEqual(checkSponsoredAllowance([sponsored(), sponsored('7')]), {
    status: 'denied',
    reason: 'sponsored_rule_ambiguous',
  });
});

test('a zero sponsored allowance has a valid shape but no headroom', () => {
  assert.deepEqual(checkSponsoredAllowance([sponsored('0')]), ADMITTED);
  const facts: RuleProjectionFacts = {
    scope: { kind: 'account', key: ACCOUNT },
    key: SPONSORED_RULE_KEY,
    limitMicrousd: 0n,
    settledInWindow: 0n,
    held: 0n,
  };
  assert.equal(firstFailingRule([facts], 1n)?.key, SPONSORED_RULE_KEY);
});

const lane = (overrides: Partial<LaneFacts> = {}): LaneFacts => ({
  transport: 'scripted',
  mode: 'synthetic_only',
  lastResumeRevision: 0n,
  routeApprovals: [
    { routeId: 'r', routeVersion: 'v', providerId: 'p', modelId: 'm' },
  ],
  unresolvedEffect: false,
  unacknowledgedHold: false,
  maxHoldRevision: null,
  ...overrides,
});
const scriptedContext = {
  transport: 'scripted' as const,
  routeId: 'r',
  routeVersion: 'v',
  providerId: 'p',
  modelId: 'm',
  priceDigest: 'a'.repeat(64),
};

test('lane eligibility needs mode, route approval, no unresolved effect and a later resume', () => {
  assert.equal(decideLane(lane(), scriptedContext), undefined);
  assert.equal(
    decideLane(lane({ mode: 'disabled' }), scriptedContext),
    'lane_not_synthetic',
  );
  assert.equal(
    decideLane(lane(), { ...scriptedContext, modelId: 'x' }),
    'route_not_approved',
  );
  assert.equal(
    decideLane(lane({ routeApprovals: null }), scriptedContext),
    'route_not_approved',
  );
  assert.equal(
    decideLane(lane({ unresolvedEffect: true }), scriptedContext),
    'unresolved_effect',
  );
  assert.equal(
    decideLane(lane({ unacknowledgedHold: true }), scriptedContext),
    'unacknowledged_hold',
  );
  // Acknowledged hold at revision 3 still needs a resume newer than 3.
  assert.equal(
    decideLane(
      lane({ maxHoldRevision: 3n, lastResumeRevision: 3n }),
      scriptedContext,
    ),
    'resume_required',
  );
  assert.equal(
    decideLane(
      lane({ maxHoldRevision: 3n, lastResumeRevision: 4n }),
      scriptedContext,
    ),
    undefined,
  );
});

test('financial dispositions never claim unsent unless the reservation was released', () => {
  const base = { conflict: false, unresolvedIncident: false };
  assert.equal(
    dispositionOf({ ...base, state: 'released' }),
    'definitelyUnsent',
  );
  assert.equal(dispositionOf({ ...base, state: 'reserved' }), 'pending');
  assert.equal(
    dispositionOf({ ...base, state: 'dispatch_committed' }),
    'pending',
  );
  assert.equal(dispositionOf({ ...base, state: 'uncertain' }), 'uncertain');
  assert.equal(dispositionOf({ ...base, state: 'settled' }), 'settled');
  assert.equal(
    dispositionOf({ ...base, state: 'settled', unresolvedIncident: true }),
    'held',
  );
  assert.equal(
    dispositionOf({ ...base, state: 'dispatch_committed', conflict: true }),
    'conflict',
  );
  assert.equal(
    operationDisposition(['settled', 'definitelyUnsent', 'uncertain'], true),
    'uncertain',
  );
  assert.equal(
    operationDisposition(['definitelyUnsent'], true),
    'definitelyUnsent',
  );
  assert.equal(operationDisposition([], false), 'pending');
});
