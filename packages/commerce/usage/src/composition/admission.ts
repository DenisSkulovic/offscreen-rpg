import { eq, sql } from 'drizzle-orm';
import { sampleNow, type Tx } from '../db/queries.js';
import { usageAccount } from '../db/tables.js';
import { checkRules, type DenyReason, type RuleFacts } from '../operations.js';
import { assertActive, type FinanceLock } from './finance.js';

/*
 * Launch-transaction helpers that sit between the stable roots and T0. They write
 * nothing; they run inside the caller's finance transaction.
 */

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
  if (rows.length !== 1 || only === undefined || !only.enabled) {
    return { status: 'denied', reason: 'account_unavailable' };
  }
  return { status: 'locked', accountId: only.id, revision: only.revision };
}

export type AffordabilityResult =
  | { readonly status: 'affordable' }
  | { readonly status: 'denied'; readonly reason: DenyReason };

/**
 * Whether the sum of several caps fits every applicable rule at once, so that two
 * envelopes that each fit alone cannot together exceed headroom.
 */
export async function checkCombinedAffordability(
  tx: Tx,
  fin: FinanceLock,
  facts: RuleFacts,
  capsMicrousd: readonly bigint[],
): Promise<AffordabilityResult> {
  assertActive(fin, tx);
  if (capsMicrousd.length === 0 || capsMicrousd.some((cap) => cap <= 0n)) {
    return { status: 'denied', reason: 'invalid_input' };
  }
  const now = await sampleNow(tx);
  const total = capsMicrousd.reduce((sum, cap) => sum + cap, 0n);
  const refusal = await checkRules(tx, facts, total, now);
  return refusal === undefined
    ? { status: 'affordable' }
    : { status: 'denied', reason: refusal };
}
