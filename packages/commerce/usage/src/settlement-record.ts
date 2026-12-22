import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageFlag, usageSettlement } from './db/tables/index.js';
import {
  acknowledgeInput,
  type AcknowledgeInput,
  type Outcome,
} from './inputs.js';
import {
  assertActive,
  denied,
  type FinanceLock,
  type Refusal,
} from './transaction.js';
import { basisOf, costOf } from './decisions/settlement.js';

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

/** Who reports an outcome, and why when it is an operator. */
export interface Report {
  readonly outcome: Outcome;
  readonly reporter: string;
  readonly reason: string | null;
}

/** A record that moved money: its place in the attempt's ledger and what it added (USG-40). */
export interface LedgerEntry {
  readonly seq: number;
  readonly deltaMicrousd: bigint;
}

/** Appends the report to the attempt's settlement record (USG-39, USG-40). */
export async function recordReport(
  tx: Tx,
  attemptId: string,
  { outcome, reporter, reason }: Report,
  entry?: LedgerEntry,
) {
  await tx.insert(usageSettlement).values({
    id: randomUUID(),
    attemptId,
    kind: outcome.kind,
    reporter,
    reason,
    ...entry,
    ...(outcome.kind === 'unknown'
      ? { effectId: outcome.effectId ?? null }
      : {
          effectId: outcome.effectId,
          costUsd: costOf(outcome),
          basis: basisOf(outcome),
          measurements: outcome.measurements ?? null,
          priceList:
            outcome.kind === 'charged' ? (outcome.priceList ?? null) : null,
        }),
  });
}

/** USG-32: an operator acknowledges a flag; costs and totals never change. */
export async function acknowledgeFlag(
  tx: Tx,
  fin: FinanceLock,
  input: AcknowledgeInput,
): Promise<{ readonly status: 'acknowledged' } | Refusal> {
  assertActive(fin, tx);
  const parsed = acknowledgeInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { attemptId, flag, operatorId, reason } = parsed.data;
  const updated = await tx
    .update(usageFlag)
    .set({ resolvedAt: sql`now()`, resolvedBy: operatorId, reason })
    .where(
      and(
        eq(usageFlag.attemptId, attemptId),
        eq(usageFlag.kind, flag),
        sql`${usageFlag.resolvedAt} is null`,
      ),
    )
    .returning({ kind: usageFlag.kind });
  if (updated.length === 1) {
    return { status: 'acknowledged' };
  }
  const [known] = await tx
    .select({ kind: usageFlag.kind })
    .from(usageFlag)
    .where(and(eq(usageFlag.attemptId, attemptId), eq(usageFlag.kind, flag)));
  return known === undefined
    ? denied('flag_missing')
    : { status: 'acknowledged' };
}
