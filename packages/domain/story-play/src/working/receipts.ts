import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';

/** The stored result of one applied working mutation, or of the seal (`digest` is the sealed digest). */
export interface WorkingResult {
  readonly kind: 'write' | 'move' | 'delete' | 'seal';
  readonly path: string;
  readonly revision: number;
  readonly digest: string | null;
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
): ReceiptLookup =>
  stored === undefined
    ? { kind: 'absent' }
    : stored.intentSha256 === intentSha256
      ? { kind: 'same', result: stored.result }
      : { kind: 'different' };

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
