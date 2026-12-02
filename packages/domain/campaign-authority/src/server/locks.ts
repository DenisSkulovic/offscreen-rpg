import { sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { fail } from './errors.js';
import type { SqlExec } from './transactions.js';
import { narrativeCampaign, narrativeOperation } from '../persistence/index.js';

// Lock discipline (PHYSICAL §4): owner permission -> campaign (if associated) -> operation -> sorted mounts ->
// custody/prep/root/member -> budget LAST. Fixture-owned tiers (permission, mounts, custody, budget) are injected
// callbacks; the plan enforces order and throws a typed refusal ('refused-shape') on any inversion.

export const LOCK_TIERS = ['permission', 'campaign', 'operation', 'mounts', 'custody', 'budget'] as const;
export type LockTier = (typeof LOCK_TIERS)[number];
const RANK: Readonly<Record<LockTier, number>> = { permission: 0, campaign: 1, operation: 2, mounts: 3, custody: 4, budget: 5 };

/**
 * 'associated': campaign known. 'opening': unassociated opening, owner then operation only; once the operation is
 * observed associated the plan is sealed (re-enter via a separate coherent read; campaign is never taken after op).
 */
export type LockMode = 'associated' | 'opening';

export class OrderedLockPlan {
  #last: LockTier | null = null;
  #sealed = false;
  readonly #acquired = new Set<LockTier>();
  constructor(readonly mode: LockMode) {}

  get last(): LockTier | null { return this.#last; }
  get sealed(): boolean { return this.#sealed; }

  /** Runs `lock` only if `tier` is legal next; records it first-come so a failing lock still blocks inversion. */
  async acquire<T>(tier: LockTier, lock: () => Promise<T>): Promise<T> {
    const rank = RANK[tier];
    if (this.#sealed) return fail('refused-shape');
    if (this.mode === 'opening' && (tier === 'campaign' || tier === 'mounts')) return fail('refused-shape');
    if (this.#last !== null) {
      const lastRank = RANK[this.#last];
      // Strictly increasing, except several custody-tier rows (custody/prep/root/member) may follow each other.
      if (rank < lastRank || (rank === lastRank && tier !== 'custody')) return fail('refused-shape');
    }
    if (this.#acquired.has(tier) && tier !== 'custody') return fail('refused-shape');
    this.#last = tier;
    this.#acquired.add(tier);
    return lock();
  }

  /** Stop any further acquisition (used on re-enter). */
  seal(): void { this.#sealed = true; }
}

export const lockOwnerPermission = <T>(plan: OrderedLockPlan, lock: () => Promise<T>) => plan.acquire('permission', lock);
export const lockMounts = <T>(plan: OrderedLockPlan, lock: () => Promise<T>) => plan.acquire('mounts', lock);
export const lockCustody = <T>(plan: OrderedLockPlan, lock: () => Promise<T>) => plan.acquire('custody', lock);
export const lockBudget = <T>(plan: OrderedLockPlan, lock: () => Promise<T>) => plan.acquire('budget', lock);

export async function lockCampaign(plan: OrderedLockPlan, tx: Transaction, campaignId: string): Promise<{ readonly id: string; readonly ownerId: string; readonly activeOperationId: string | null } | null> {
  return plan.acquire('campaign', async () => {
    const result = await (tx as unknown as SqlExec).execute(
      sql`SELECT ${narrativeCampaign.id} AS id, ${narrativeCampaign.ownerId} AS "ownerId", ${narrativeCampaign.activeOperationId} AS "activeOperationId" FROM ${narrativeCampaign} WHERE ${narrativeCampaign.id} = ${campaignId} FOR UPDATE`,
    );
    const rows = result.rows;
    return (rows[0] as { id: string; ownerId: string; activeOperationId: string | null } | undefined) ?? null;
  });
}

export type LockedOperation = { readonly id: string; readonly ownerId: string; readonly campaignId: string | null };
export type OperationLock =
  | { readonly status: 'locked'; readonly operation: LockedOperation | null }
  | { readonly status: 'reenter'; readonly campaignId: string };

export async function lockOperation(plan: OrderedLockPlan, tx: Transaction, operationId: string): Promise<OperationLock> {
  const operation = await plan.acquire('operation', async () => {
    const result = await (tx as unknown as SqlExec).execute(
      sql`SELECT ${narrativeOperation.id} AS id, ${narrativeOperation.ownerId} AS "ownerId", ${narrativeOperation.campaignId} AS "campaignId" FROM ${narrativeOperation} WHERE ${narrativeOperation.id} = ${operationId} FOR UPDATE`,
    );
    const rows = result.rows;
    return (rows[0] as LockedOperation | undefined) ?? null;
  });
  // Unassociated opening that is found associated: never take the campaign now; caller re-enters a separate read.
  if (plan.mode === 'opening' && operation?.campaignId) {
    plan.seal();
    return { status: 'reenter', campaignId: operation.campaignId };
  }
  return { status: 'locked', operation };
}
