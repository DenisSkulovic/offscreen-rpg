import { AuthorityDenied, requireCurrentParticipant } from '@offscreen/stories';
import { lockPayer, type FinanceLock } from '@offscreen/usage/composition';
import type { Tx } from '@offscreen/db';

/*
 * How Story Play describes its spending to Usage, and its own authority check before each
 * paid call. Usage holds and books money; who may spend it on a story is Story Play's.
 */

/** The kind of usage every Story Play call is: language-model generation. */
export const USAGE_SOURCE = 'llm';

/** The Usage task key of one attempt. */
export const taskKeyOf = (attemptId: string): string =>
  `story-play/${attemptId}`;

/**
 * Whether the actor may still spend on the story: the same enabled account pays and the
 * actor still plays. Takes the payer lock before the story's authority. Undefined when
 * they may.
 */
export async function spendingRefusal(
  tx: Tx,
  fin: FinanceLock,
  input: {
    readonly userId: string;
    readonly storyId: string;
    /** The account the operation was opened for. */
    readonly accountId: string;
  },
): Promise<string | undefined> {
  const payer = await lockPayer(tx, fin, input.userId);
  if (payer.status === 'denied') {
    return payer.reason;
  }
  if (payer.accountId !== input.accountId) {
    return 'payer_changed';
  }
  try {
    await requireCurrentParticipant(tx, {
      storyId: input.storyId,
      userId: input.userId,
      capability: 'play',
    });
  } catch (error) {
    if (error instanceof AuthorityDenied) {
      return 'participant_revoked';
    }
    throw error;
  }
  return undefined;
}
