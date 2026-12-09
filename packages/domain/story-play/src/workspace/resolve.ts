import { and, eq, sql } from 'drizzle-orm';
import { AuthorityDenied, requireCurrentParticipant } from '@offscreen/stories';
import type { Db } from '@offscreen/db';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables/index.js';
import { decideReceipt, type WorkingResult } from './receipts.js';

export type EffectResolution =
  | { readonly kind: 'stored'; readonly result: WorkingResult }
  | { readonly kind: 'held' }
  | { readonly kind: 'known-no-effect' }
  | { readonly kind: 'not-found' };

/** Pure outcome once the receipt and the attempt status are known. */
export function resolveOutcome(
  receipt: { intentSha256: string; result: WorkingResult } | undefined,
  intentSha256: string,
  attemptStatus: string,
): EffectResolution {
  const decided = decideReceipt(receipt, intentSha256);
  if (decided.kind === 'same') {
    return { kind: 'stored', result: decided.result };
  }
  if (decided.kind === 'different') {
    return { kind: 'held' };
  }
  return attemptStatus === 'running'
    ? { kind: 'not-found' }
    : { kind: 'known-no-effect' };
}

/**
 * Non-mutating resolution of one effect key (CHANGE "Effect resolution", R3): member row
 * `FOR SHARE` (`can_play`), then the attempt row `FOR SHARE` with the exact `executor_ref`
 * and any status, then the receipt by key. WVW-08 reuses it for the seal receipt.
 */
export async function resolveWorkingEffect(
  db: Db,
  input: {
    readonly attemptId: string;
    readonly executorRef: string;
    readonly userId: string;
    readonly effectKey: string;
    readonly intentSha256: string;
  },
): Promise<EffectResolution> {
  return db.transaction(async (tx) => {
    const [owner] = await tx
      .select({ storyId: storyPlayAdmission.storyId })
      .from(storyPlayAttempt)
      .innerJoin(
        storyPlayAdmission,
        eq(storyPlayAdmission.id, storyPlayAttempt.admissionId),
      )
      .where(eq(storyPlayAttempt.id, input.attemptId));
    if (owner === undefined) {
      throw new AuthorityDenied();
    }
    await requireCurrentParticipant(tx, {
      storyId: owner.storyId,
      userId: input.userId,
      capability: 'play',
    });
    const [attempt] = await tx
      .select({
        status: storyPlayAttempt.status,
        executorRef: storyPlayAttempt.executorRef,
      })
      .from(storyPlayAttempt)
      .where(and(eq(storyPlayAttempt.id, input.attemptId)))
      .for('share');
    if (attempt === undefined || attempt.executorRef !== input.executorRef) {
      throw new AuthorityDenied();
    }
    const { rows } = await tx.execute<{
      intent_sha256: string;
      result: WorkingResult;
    }>(sql`
      select r.intent_sha256, r.result
      from working_receipt r join working_set s on s.id = r.working_set_id
      where s.attempt_id = ${input.attemptId} and r.effect_key = ${input.effectKey}`);
    const row = rows[0];
    return resolveOutcome(
      row === undefined
        ? undefined
        : { intentSha256: row.intent_sha256, result: row.result },
      input.intentSha256,
      attempt.status,
    );
  });
}
