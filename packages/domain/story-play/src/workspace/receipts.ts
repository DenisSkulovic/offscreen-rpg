import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** The stored result of one applied working mutation, or of the seal (`digest` is the sealed digest). */
export interface WorkingResult {
  readonly kind: 'write' | 'move' | 'delete' | 'seal';
  readonly path: string;
  readonly revision: number;
  readonly digest: string | null;
}

/**
 * True for a PostgreSQL deadlock (40P01) or serialization failure (40001) at any cause depth:
 * the server has rolled the transaction back, so the write is known-no-effect and retryable.
 */
export function isRolledBackConflict(error: unknown): boolean {
  return causeCodes(error).some((code) => code === '40P01' || code === '40001');
}

/** The `code` of an error and of each `cause` below it, to five levels deep. */
export function causeCodes(error: unknown): unknown[] {
  const codes: unknown[] = [];
  let at = error;
  for (
    let depth = 0;
    typeof at === 'object' && at !== null && depth < 5;
    depth++
  ) {
    codes.push(Reflect.get(at, 'code'));
    at = Reflect.get(at, 'cause');
  }
  return codes;
}

/** The same effect key with a different intent: held, never re-applied. */
export class EffectHeldError extends Error {
  constructor(readonly effectKey: string) {
    super(`effect key ${effectKey} was used with a different intent`);
    this.name = 'EffectHeldError';
  }
}

export type ReceiptLookup =
  | { readonly kind: 'absent' }
  | { readonly kind: 'same'; readonly result: WorkingResult }
  | { readonly kind: 'different' };

/** Pure decision over a stored receipt. */
export const decideReceipt = (
  stored: { intentSha256: string; result: WorkingResult } | undefined,
  intentSha256: string,
): ReceiptLookup => {
  if (stored === undefined) {
    return { kind: 'absent' };
  }
  if (stored.intentSha256 === intentSha256) {
    return { kind: 'same', result: stored.result };
  }
  return { kind: 'different' };
};

export async function lookupReceipt(
  tx: Tx,
  setId: string,
  effectKey: string,
  intentSha256: string,
): Promise<ReceiptLookup> {
  const { rows } = await tx.execute<{
    intent_sha256: string;
    result: WorkingResult;
  }>(sql`
    select intent_sha256, result from working_receipt
    where working_set_id = ${setId} and effect_key = ${effectKey}`);
  const row = rows[0];
  return decideReceipt(
    row === undefined
      ? undefined
      : { intentSha256: row.intent_sha256, result: row.result },
    intentSha256,
  );
}

export async function insertReceipt(
  tx: Tx,
  setId: string,
  effectKey: string,
  intentSha256: string,
  result: WorkingResult,
): Promise<void> {
  await tx.execute(sql`
    insert into working_receipt (working_set_id, effect_key, intent_sha256, result)
    values (${setId}, ${effectKey}, ${intentSha256}, ${JSON.stringify(result)}::jsonb)`);
}
