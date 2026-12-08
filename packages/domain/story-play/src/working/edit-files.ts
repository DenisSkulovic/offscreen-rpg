import type { Db, Tx } from '@offscreen/db';
import { lockContentScopeShared } from '../admission/command.js';
import type { Fence } from '../attempts/fence.js';
import {
  recordEffect,
  requireOwnEffectKey,
  type Invocation,
} from '../effects/effects.js';
import {
  EffectHeldError,
  insertReceipt,
  lookupReceipt,
  type WorkingResult,
} from './receipts.js';
import { allocateRevision, commitRevision } from './revisions.js';

export interface WorkingEditHost {
  readonly db: Db;
  readonly storyId: string;
  readonly setId: string;
  readonly fence: Fence;
  readonly invocation: Invocation;
}

/**
 * The one transaction of every working edit: shared content scope lock, fence, set lock and
 * next `revision_seq`, receipt, `apply`, then the stored revision, effect row and receipt.
 * Replaying the same call changes nothing; the same effect key with another intent is
 * `EffectHeldError`. Anything thrown rolls the whole edit back. The caller turns errors into
 * refusals and reports the outcome to the invocation after this returns.
 */
export async function applyWorkingEdit(
  host: WorkingEditHost,
  apply: (tx: Tx, edit: { revisionSeq: number }) => Promise<WorkingResult>,
): Promise<void> {
  const { db, storyId, setId, fence, invocation } = host;
  await db.transaction(async (tx) => {
    await lockContentScopeShared(tx, storyId);
    const grant = await fence(tx);
    const { revisionSeq } = await allocateRevision(
      tx,
      setId,
      grant.attemptId,
      storyId,
    );
    const replay = await lookupReceipt(
      tx,
      setId,
      invocation.effectKey,
      invocation.intentSha256,
    );
    if (replay.kind === 'different')
      throw new EffectHeldError(invocation.effectKey);
    if (replay.kind === 'same') return;
    await requireOwnEffectKey(tx, grant.attemptId, invocation);
    const result = await apply(tx, { revisionSeq });
    await commitRevision(tx, setId, revisionSeq);
    await recordEffect(tx, {
      attemptId: grant.attemptId,
      invocation,
      status: 'ok',
      receiptRef: invocation.effectKey,
      ...(result.digest === null ? {} : { resultDigest: result.digest }),
    });
    await insertReceipt(
      tx,
      setId,
      invocation.effectKey,
      invocation.intentSha256,
      result,
    );
  });
}
