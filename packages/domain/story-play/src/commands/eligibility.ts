import { and, desc, eq } from 'drizzle-orm';
import {
  AuthorityDenied,
  lockStoryRoot,
  requireCurrentParticipant,
  type CurrentParticipant,
} from '@offscreen/stories';
import type { Tx } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPublication,
  type OPENING_BLOCKS,
} from '../db/tables/index.js';
import type { OPENING_POLICIES } from '../schemas/commands.js';
import type { CommandTuple } from './quotes.js';
import {
  continuationAfter,
  openingAfter,
  type GeneratedAdmission,
} from './records.js';

type OpeningBlock = (typeof OPENING_BLOCKS)[number];
type OpeningPolicy = (typeof OPENING_POLICIES)[number];

/*
 * The current head, hold, slot and participant checks that the command composers and the
 * status reads share. Each runs in the caller's transaction under the caller's lock order.
 */

export type PlayRefusalReason =
  /** `expectedPublicationId` is not the current head. */
  | 'stale-head'
  /** The head is not what the command needs (no publication yet, a passage for opening-start, a foundation for a decision). */
  | 'wrong-head'
  /** Opening-start under `continue` with no `opening_block`. */
  | 'opening-not-held'
  /** An admission already occupies the slot after the head. */
  | 'slot-taken'
  /** `optionOrdinal` is not one of the head's offered intentions. */
  | 'option-not-offered';

export interface PlayRefusal {
  readonly kind: 'refused';
  readonly reason: PlayRefusalReason;
}

const refuse = (reason: PlayRefusalReason): PlayRefusal => ({
  kind: 'refused',
  reason,
});

export interface Head {
  readonly id: string;
  readonly sequence: number;
  readonly kind: string;
  readonly offeredIntentions: unknown;
}

/** The highest-sequence publication of a story; call under the story root lock. */
export async function readHead(
  tx: Tx,
  storyId: string,
): Promise<Head | undefined> {
  const [row] = await tx
    .select({
      id: storyPublication.id,
      sequence: storyPublication.sequence,
      kind: storyPublication.kind,
      offeredIntentions: storyPublication.offeredIntentions,
    })
    .from(storyPublication)
    .where(eq(storyPublication.storyId, storyId))
    .orderBy(desc(storyPublication.sequence))
    .limit(1);
  return row;
}

/** The slot after the head is taken when any admission (whatever its attempt state) is based on it. */
export async function slotTaken(
  tx: Tx,
  storyId: string,
  baseSequence: number,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: storyPlayAdmission.id })
    .from(storyPlayAdmission)
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        eq(storyPlayAdmission.baseSequence, baseSequence),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** The story's initialization admission carries the opening policy and any block. */
export async function readOpeningHold(
  tx: Tx,
  storyId: string,
): Promise<{
  policy: OpeningPolicy | null;
  block: OpeningBlock | null;
}> {
  const [row] = await tx
    .select({
      policy: storyPlayAdmission.openingPolicy,
      block: storyPlayAdmission.openingBlock,
    })
    .from(storyPlayAdmission)
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        eq(storyPlayAdmission.purpose, 'initialization'),
      ),
    );
  return row ?? { policy: null, block: null };
}

/**
 * Opening-start: the foundation is the head, the policy is `hold` or an
 * `opening_block` is set, and the opening slot is free.
 */
export function checkOpeningStart(input: {
  readonly head: Head | undefined;
  readonly slotTaken: boolean;
  readonly policy: string | null;
  readonly block: string | null;
}): PlayRefusal | undefined {
  if (input.head?.kind !== 'foundation') {
    return refuse('wrong-head');
  }
  if (input.policy !== 'hold' && input.block === null) {
    return refuse('opening-not-held');
  }
  if (input.slotTaken) {
    return refuse('slot-taken');
  }
  return undefined;
}

/**
 * Decision: `expectedPublicationId` is the playable head (a passage), the chosen
 * option is one of its offered intentions, and the base slot is free.
 */
export function checkDecision(input: {
  readonly head: Head | undefined;
  readonly expectedPublicationId: string;
  readonly optionOrdinal: number;
  readonly slotTaken: boolean;
}): PlayRefusal | undefined {
  const { head } = input;
  if (head?.id !== input.expectedPublicationId) {
    return refuse('stale-head');
  }
  if (head.kind !== 'passage') {
    return refuse('wrong-head');
  }
  const offered = head.offeredIntentions;
  if (!Array.isArray(offered) || input.optionOrdinal >= offered.length) {
    return refuse('option-not-offered');
  }
  if (input.slotTaken) {
    return refuse('slot-taken');
  }
  return undefined;
}

/** The head and slot check of an opening start. */
export async function openingStartEligibility(
  tx: Tx,
  storyId: string,
): Promise<{ head: Head | undefined; refusal: PlayRefusal | undefined }> {
  const head = await readHead(tx, storyId);
  const hold = await readOpeningHold(tx, storyId);
  return {
    head,
    refusal: checkOpeningStart({
      head,
      slotTaken: head ? await slotTaken(tx, storyId, head.sequence) : false,
      policy: hold.policy,
      block: hold.block,
    }),
  };
}

/** The head, option and slot check of a decision. */
export async function decisionEligibility(
  tx: Tx,
  storyId: string,
  expectedPublicationId: string,
  optionOrdinal: number,
): Promise<{ head: Head | undefined; refusal: PlayRefusal | undefined }> {
  const head = await readHead(tx, storyId);
  return {
    head,
    refusal: checkDecision({
      head,
      expectedPublicationId,
      optionOrdinal,
      slotTaken: head ? await slotTaken(tx, storyId, head.sequence) : false,
    }),
  };
}

/**
 * The admission a decision or an opening start creates from the current head, or the
 * reason it may not; an opening start must also name the current foundation.
 */
export async function eligibleAdmission(
  tx: Tx,
  storyId: string,
  command: Extract<CommandTuple, { purpose: 'decision' | 'opening-start' }>,
): Promise<
  | { readonly admission: GeneratedAdmission; readonly refusal?: undefined }
  | { readonly refusal: PlayRefusalReason }
> {
  const { head, refusal } =
    command.purpose === 'decision'
      ? await decisionEligibility(
          tx,
          storyId,
          command.tuple.expectedPublicationId,
          command.tuple.optionOrdinal,
        )
      : await openingStartEligibility(tx, storyId);
  if (refusal) {
    return { refusal: refusal.reason };
  }
  if (!head) {
    throw new Error('head check passed without a head');
  }
  if (command.purpose === 'decision') {
    return { admission: continuationAfter(head, command.tuple.optionOrdinal) };
  }
  if (head.id !== command.tuple.expectedFoundationId) {
    return { refusal: 'stale-head' };
  }
  return { admission: openingAfter(head) };
}

/**
 * Only a known failure qualifies; `held`, `running`, `sealed` and `published` never do.
 * The financial clearance of the predecessor's operation is a separate check.
 */
export const isRetryablePredecessor = (status: string): boolean =>
  status === 'failed_known';

/** The current participant with `can_play`, or undefined. */
export async function currentPlayer(
  tx: Tx,
  storyId: string,
  userId: string,
): Promise<CurrentParticipant | undefined> {
  try {
    return await requireCurrentParticipant(tx, {
      storyId,
      userId,
      capability: 'play',
    });
  } catch (error) {
    if (error instanceof AuthorityDenied) {
      return undefined;
    }
    throw error;
  }
}

/** Root `FOR NO KEY UPDATE`, then the member `FOR SHARE` with `can_read`. */
export async function lockStoryAndCheckReadAccess(
  tx: Tx,
  storyId: string,
  userId: string,
): Promise<boolean> {
  if (!(await lockStoryRoot(tx, storyId))) {
    return false;
  }
  try {
    await requireCurrentParticipant(tx, {
      storyId,
      userId,
      capability: 'read',
    });
    return true;
  } catch (error) {
    if (error instanceof AuthorityDenied) {
      return false;
    }
    throw error;
  }
}
