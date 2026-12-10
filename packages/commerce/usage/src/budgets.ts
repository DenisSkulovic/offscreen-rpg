import { microusdCeil, type Decimal } from './money.js';
import {
  canonicalDigest,
  canonicalJson,
  type MoneyRule,
  type ScopeKind,
  type ScopeRevision,
} from './schemas.js';

/*
 * Pure rule and projection arithmetic. These functions mirror, and never replace,
 * the exact SQL in db/queries.ts: the database under the finance lock is the
 * authority, and these are the specification the SQL is reviewed against.
 */

export const MAX_RULES_PER_SCOPE = 20;
export const MAX_RULES_TOTAL = 100;

export interface ScopeRef {
  readonly kind: ScopeKind;
  readonly key: string;
}

/** The operation facts a rule selector can match; every field is compared exactly. */
export interface SelectorFacts {
  readonly capability: string;
  readonly routeId: string;
  readonly providerId: string;
  readonly modelId: string;
  readonly purpose: string;
}

type Selector = NonNullable<MoneyRule['selector']>;

const SELECTOR_FIELDS = [
  'capability',
  'routeId',
  'providerId',
  'modelId',
  'purpose',
] as const;

/** Selector fields that are actually constrained, in a fixed order. */
export function selectorEntries(
  selector: Selector | undefined,
): [(typeof SELECTOR_FIELDS)[number], string][] {
  const entries: [(typeof SELECTOR_FIELDS)[number], string][] = [];
  for (const field of SELECTOR_FIELDS) {
    const value = selector?.[field];
    if (value !== undefined) {
      entries.push([field, value]);
    }
  }
  return entries;
}

export function selectorMatches(
  selector: Selector | undefined,
  facts: SelectorFacts,
): boolean {
  return selectorEntries(selector).every(
    ([field, value]) => facts[field] === value,
  );
}

/* ---------- A / P / U / H for one operation ---------- */

export type AttemptState =
  'reserved' | 'dispatch_committed' | 'uncertain' | 'settled' | 'released';

export interface AttemptFacts {
  readonly state: AttemptState;
  readonly reservedMicrousd: bigint;
  /** Exact final supplier USD; required for settled, ignored otherwise. */
  readonly actualUsd?: Decimal;
}

export interface OperationTotals {
  readonly settled: bigint;
  readonly pending: bigint;
  readonly unreserved: bigint;
  readonly hold: bigint;
}

/**
 * A is the sum of per-attempt ceilings (never the ceiling of a sum), P the sum of
 * bounds of reserved, committed and uncertain attempts, U the unspent cap while
 * the operation is open, and H = P + U. A may exceed the cap (overrun), then U is 0.
 */
export function deriveTotals(input: {
  readonly capMicrousd: bigint;
  readonly open: boolean;
  readonly attempts: readonly AttemptFacts[];
}): OperationTotals {
  let settled = 0n;
  let pending = 0n;
  for (const attempt of input.attempts) {
    if (attempt.state === 'settled') {
      if (attempt.actualUsd === undefined) {
        throw new TypeError(
          'A settled attempt requires an exact actual amount',
        );
      }
      settled += microusdCeil(attempt.actualUsd);
    } else if (attempt.state !== 'released') {
      pending += attempt.reservedMicrousd;
    }
  }
  const remaining = input.capMicrousd - settled - pending;
  const unreserved = input.open && remaining > 0n ? remaining : 0n;
  return { settled, pending, unreserved, hold: pending + unreserved };
}

/* ---------- Per-rule admission ---------- */

export interface RuleProjectionFacts {
  readonly scope: ScopeRef;
  readonly key: string;
  readonly limitMicrousd: bigint;
  /** Settled debits whose authorization time falls in the rule window. */
  readonly settledInWindow: bigint;
  /** Matching H summed once per operation regardless of its period. */
  readonly held: bigint;
}

/** May be negative: a lowered cap or an overrun leaves the rule over-committed. */
export function ruleRemaining(facts: RuleProjectionFacts): bigint {
  return facts.limitMicrousd - facts.settledInWindow - facts.held;
}

/**
 * Every applicable rule is independent; the first one lacking `needed` denies the
 * whole admission. `needed` is the new cap at open and 0 at reserve (the
 * operation's own hold is already inside `held`).
 */
export function firstFailingRule(
  rules: readonly RuleProjectionFacts[],
  needed: bigint,
): RuleProjectionFacts | undefined {
  return rules.find((rule) => ruleRemaining(rule) < needed);
}

/* ---------- Scope snapshots ---------- */

export interface RequiredScopes {
  readonly accountId: string;
}

/**
 * Money is bounded per platform and per account. A story id attributes expense and is
 * never a budget scope; stored story policies and older three-scope vectors are history.
 */
export function requiredScopes(input: RequiredScopes): ScopeRef[] {
  return [
    { kind: 'platform', key: 'platform' },
    { kind: 'account', key: input.accountId },
  ];
}

export type VectorRefusal = 'missing_scope' | 'unexpected_scope';

/** The revision vector must name exactly the required scopes, once each. */
export function checkRevisionVector(
  vector: readonly ScopeRevision[],
  required: readonly ScopeRef[],
): VectorRefusal | undefined {
  const seen = new Set<string>();
  for (const entry of vector) {
    const id = `${entry.scopeKind}\u0000${entry.scopeKey}`;
    if (seen.has(id)) {
      return 'unexpected_scope';
    }
    seen.add(id);
  }
  const wanted = new Set(
    required.map((scope) => `${scope.kind}\u0000${scope.key}`),
  );
  for (const id of wanted) {
    if (!seen.has(id)) {
      return 'missing_scope';
    }
  }
  for (const id of seen) {
    if (!wanted.has(id)) {
      return 'unexpected_scope';
    }
  }
  return undefined;
}

/**
 * Stored rules per scope. A scope with no stored revision is `undefined` and
 * denies; a stored revision with zero rules is an explicit, valid empty snapshot.
 */
export type ScopeRules = ReadonlyMap<string, readonly MoneyRule[] | undefined>;

export const scopeId = (scope: ScopeRef): string =>
  `${scope.kind}\u0000${scope.key}`;

export type SnapshotRefusal = 'snapshot_missing' | 'too_many_rules';

export function resolveSnapshot(
  required: readonly ScopeRef[],
  stored: ScopeRules,
): SnapshotRefusal | undefined {
  let total = 0;
  for (const scope of required) {
    const rules = stored.get(scopeId(scope));
    if (rules === undefined) {
      return 'snapshot_missing';
    }
    if (rules.length > MAX_RULES_PER_SCOPE) {
      return 'too_many_rules';
    }
    total += rules.length;
  }
  return total > MAX_RULES_TOTAL ? 'too_many_rules' : undefined;
}

const isUnfiltered = (rule: MoneyRule) =>
  selectorEntries(rule.selector).length === 0;

/** The key of the account's sponsored allowance rule. */
export const SPONSORED_RULE_KEY = 'sponsored-lifetime';

/** No selector at all: an empty selector is unfiltered, but not a plain allowance. */
export const isPlainLifetime = (rule: MoneyRule): boolean =>
  rule.window.kind === 'lifetime' && rule.selector === undefined;

/** Platform and account need an unfiltered lifetime cap; platform also a local day cap. */
export function mandatoryRuleGap(
  kind: ScopeKind,
  rules: readonly MoneyRule[],
): 'lifetime' | 'local_day' | undefined {
  if (kind === 'story') {
    return undefined;
  }
  const has = (window: MoneyRule['window']['kind']) =>
    rules.some((rule) => isUnfiltered(rule) && rule.window.kind === window);
  if (!has('lifetime')) {
    return 'lifetime';
  }
  if (kind === 'platform' && !has('local_day')) {
    return 'local_day';
  }
  return undefined;
}

/** Digest the stored policy row carries and admission vectors compare against. */
export function policyDigest(
  scopeKind: ScopeKind,
  scopeKey: string,
  revision: bigint,
  rules: readonly MoneyRule[],
): string {
  return canonicalDigest({
    scopeKind,
    scopeKey,
    revision: revision.toString(),
    rules,
  });
}

/* ---------- Revision continuity ---------- */

export type ContinuityRefusal =
  'rule_removed' | 'selector_changed' | 'window_changed';

/**
 * A new revision keeps every earlier rule key with the same selector and window
 * (only the cap may change) and may add rules; reuse of a key with other
 * semantics, or silent retirement, is refused.
 */
export function checkRuleContinuity(
  previous: readonly MoneyRule[],
  next: readonly MoneyRule[],
): ContinuityRefusal | undefined {
  const byKey = new Map(next.map((rule) => [rule.key, rule]));
  for (const before of previous) {
    const after = byKey.get(before.key);
    if (after === undefined) {
      return 'rule_removed';
    }
    if (
      canonicalJson(selectorEntries(before.selector)) !==
      canonicalJson(selectorEntries(after.selector))
    ) {
      return 'selector_changed';
    }
    if (canonicalJson(before.window) !== canonicalJson(after.window)) {
      return 'window_changed';
    }
  }
  return undefined;
}
