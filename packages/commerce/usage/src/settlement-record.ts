import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageFlag, usageSettlement } from './db/tables/index.js';
import type { Outcome } from './inputs.js';
import { canonicalDecimal, parseDecimal } from './money.js';

/* The flags and the settlement record of an attempt's reported outcomes. */

export type Flag = (typeof usageFlag.$inferSelect)['kind'];

export async function raiseFlag(
  tx: Tx,
  attemptId: string,
  kind: Flag,
): Promise<void> {
  await tx
    .insert(usageFlag)
    .values({ attemptId, kind })
    .onConflictDoUpdate({
      target: [usageFlag.attemptId, usageFlag.kind],
      set: {
        raisedAt: sql`now()`,
        resolvedAt: null,
        resolvedBy: null,
        reason: null,
      },
    });
}

export async function openFlags(tx: Tx, attemptId: string): Promise<Flag[]> {
  const rows = await tx
    .select({ kind: usageFlag.kind })
    .from(usageFlag)
    .where(
      and(
        eq(usageFlag.attemptId, attemptId),
        sql`${usageFlag.resolvedAt} is null`,
      ),
    );
  return rows.map((row) => row.kind);
}

export type KnownOutcome = Exclude<Outcome, { kind: 'unknown' }>;

/** Who reports an outcome, and why when it is an operator. */
export interface Report {
  readonly outcome: Outcome;
  readonly reporter: string;
  readonly reason: string | null;
}

export const costOf = (outcome: KnownOutcome): string =>
  outcome.kind === 'charged'
    ? canonicalDecimal(parseDecimal(outcome.costUsd))
    : '0';

/** Appends the report to the attempt's settlement record (USG-39, USG-40). */
export async function recordReport(
  tx: Tx,
  attemptId: string,
  { outcome, reporter, reason }: Report,
) {
  await tx.insert(usageSettlement).values({
    id: randomUUID(),
    attemptId,
    kind: outcome.kind,
    reporter,
    reason,
    ...(outcome.kind === 'unknown'
      ? { effectId: outcome.effectId ?? null }
      : {
          effectId: outcome.effectId,
          costUsd: costOf(outcome),
          measurements: outcome.measurements ?? null,
          priceList:
            outcome.kind === 'charged' ? (outcome.priceList ?? null) : null,
        }),
  });
}
