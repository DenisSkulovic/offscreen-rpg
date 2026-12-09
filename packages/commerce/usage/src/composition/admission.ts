import { and, eq, sql } from 'drizzle-orm';
import { sampleNow, type LaneTransport, type Tx } from '../db/queries.js';
import { usageAccount, usageLane } from '../db/tables.js';
import {
  checkRules,
  readSnapshot,
  type DenyReason,
  type RuleProposal,
  type ScopeFacts,
} from '../operations.js';
import { isPlainLifetime, scopeId, SPONSORED_RULE_KEY } from '../budgets.js';
import { MAX_BIGINT } from '../money.js';
import type { MoneyRule, ScopeRevision } from '../schemas.js';
import { assertActive, type FinanceLock } from './finance.js';

/*
 * Launch-transaction helpers that sit between the stable roots and T0. They write
 * nothing; they run inside the caller's finance transaction.
 */

export type LaneResult =
  | { readonly status: 'found'; readonly laneId: string }
  | { readonly status: 'denied'; readonly reason: 'lane_missing' };

/**
 * The lane of a configured route, by its unique issuer and billing namespace.
 * Discovery only: admission re-checks that the lane is eligible.
 */
export async function findUsageLane(
  tx: Tx,
  route: { readonly issuer: string; readonly billingNamespace: string },
): Promise<LaneResult> {
  const [lane] = await tx
    .select({ id: usageLane.id })
    .from(usageLane)
    .where(
      and(
        eq(usageLane.issuer, route.issuer),
        eq(usageLane.billingNamespace, route.billingNamespace),
      ),
    );
  return lane
    ? { status: 'found', laneId: lane.id }
    : { status: 'denied', reason: 'lane_missing' };
}

export type PayerResult =
  | {
      readonly status: 'locked';
      readonly accountId: string;
      readonly revision: bigint;
    }
  | { readonly status: 'denied'; readonly reason: 'account_unavailable' };

/**
 * Lock the actor root, then the payer. Usage cannot row-lock the AuthN user, so
 * the actor root is its advisory key (the key the AuthN authority writers must
 * take as well); then the actor's one enabled payer account is share-locked.
 * None, several or disabled is `account_unavailable`.
 */
export async function lockActorAndPayer(
  tx: Tx,
  fin: FinanceLock,
  actorId: string,
): Promise<PayerResult> {
  assertActive(fin, tx);
  if (actorId.length === 0 || Buffer.byteLength(actorId, 'utf8') > 256) {
    return { status: 'denied', reason: 'account_unavailable' };
  }
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`actor:${actorId}`}, 0))`,
  );
  const rows = await tx
    .select()
    .from(usageAccount)
    .where(eq(usageAccount.ownerUserId, actorId))
    .limit(2)
    .for('share');
  const [only] = rows;
  if (rows.length !== 1 || !only?.enabled) {
    return { status: 'denied', reason: 'account_unavailable' };
  }
  return { status: 'locked', accountId: only.id, revision: only.revision };
}

export type MonetaryPolicyResult =
  | {
      readonly status: 'discovered';
      /** The platform and account revisions an admission must name. */
      readonly scopeRevisions: readonly ScopeRevision[];
      readonly accountRules: readonly MoneyRule[];
    }
  | { readonly status: 'denied'; readonly reason: DenyReason };

/** The current validated monetary snapshot, for building an admission under the lock. */
export async function discoverMonetaryPolicy(
  tx: Tx,
  fin: FinanceLock,
  facts: ScopeFacts,
): Promise<MonetaryPolicyResult> {
  assertActive(fin, tx);
  const snapshot = await readSnapshot(tx, facts);
  if ('refusal' in snapshot) {
    return { status: 'denied', reason: snapshot.refusal };
  }
  return {
    status: 'discovered',
    scopeRevisions: snapshot.revisions,
    accountRules:
      snapshot.rules.get(scopeId({ kind: 'account', key: facts.accountId })) ??
      [],
  };
}

export type SponsoredAllowanceResult =
  | { readonly status: 'admitted' }
  | {
      readonly status: 'denied';
      readonly reason: 'sponsored_rule_missing' | 'sponsored_rule_ambiguous';
    };

/**
 * Sponsored gameplay needs exactly one plain lifetime `sponsored-lifetime` rule in the
 * account policy. A same-key rule of another shape is not the allowance, so a missing
 * or duplicated allowance refuses instead of falling back to other rules.
 */
export function checkSponsoredAllowance(
  accountRules: readonly MoneyRule[],
): SponsoredAllowanceResult {
  const matches = accountRules.filter(
    (rule) => rule.key === SPONSORED_RULE_KEY && isPlainLifetime(rule),
  ).length;
  if (matches === 0) {
    return { status: 'denied', reason: 'sponsored_rule_missing' };
  }
  if (matches > 1) {
    return { status: 'denied', reason: 'sponsored_rule_ambiguous' };
  }
  return { status: 'admitted' };
}

export type AffordabilityResult =
  | { readonly status: 'affordable' }
  | { readonly status: 'denied'; readonly reason: DenyReason };

/**
 * Whether one or two envelopes fit every applicable rule at once: a rule counts the
 * caps of the proposals its selector matches, so two envelopes that each fit alone
 * cannot together exceed shared headroom.
 */
export async function checkCombinedAffordability(
  tx: Tx,
  fin: FinanceLock,
  facts: ScopeFacts & { readonly scopeRevisions: readonly ScopeRevision[] },
  proposals: readonly RuleProposal[],
  transport: LaneTransport,
): Promise<AffordabilityResult> {
  assertActive(fin, tx);
  if (
    proposals.length < 1 ||
    proposals.length > 2 ||
    proposals.some((p) => p.capMicrousd <= 0n || p.capMicrousd > MAX_BIGINT)
  ) {
    return { status: 'denied', reason: 'invalid_input' };
  }
  const result = await checkRules(
    tx,
    facts,
    proposals,
    await sampleNow(tx),
    transport,
  );
  return 'refusal' in result
    ? { status: 'denied', reason: result.refusal }
    : { status: 'affordable' };
}
