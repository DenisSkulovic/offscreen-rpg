import { and, desc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import { z } from 'zod';
import { storyPlayAdmission, storyPublication } from '../db/tables.js';

const commandKeySchema = z.string().min(1).max(128);
const actorSchema = z.strictObject({ userId: z.string().min(1).max(256) });
const jsonValue: z.ZodType = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number(),
    z.string(),
    z.array(jsonValue),
    z.record(z.string(), jsonValue),
  ]),
);

/** Start the opening of a story held at its foundation (shared contracts section 2.3). */
export const openingStartSchema = z.strictObject({
  kind: z.literal('opening-start'),
  actor: actorSchema,
  commandKey: commandKeySchema,
  storyId: z.uuid(),
  /** The rest of the intent (selection, quote digest, phase caps, consent), plain JSON from the API layer. */
  terms: jsonValue,
  /** Free-text intent fields; stored as content, the intent carries only their digests. */
  texts: z.record(z.string(), z.string()).default({}),
});

/** Choose one offered intention of the playable head. */
export const decisionSchema = z.strictObject({
  kind: z.literal('decision'),
  actor: actorSchema,
  commandKey: commandKeySchema,
  storyId: z.uuid(),
  expectedPublicationId: z.uuid(),
  /** Index into the head's `offered_intentions`. */
  optionOrdinal: z.number().int().nonnegative(),
  terms: jsonValue,
  texts: z.record(z.string(), z.string()).default({}),
});

export type OpeningStartCommand = z.input<typeof openingStartSchema>;
export type DecisionCommand = z.input<typeof decisionSchema>;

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
): Promise<{ policy: string | null; block: string | null }> {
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
  if (input.head?.kind !== 'foundation') return refuse('wrong-head');
  if (input.policy !== 'hold' && input.block === null)
    return refuse('opening-not-held');
  if (input.slotTaken) return refuse('slot-taken');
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
  if (!head || head.id !== input.expectedPublicationId)
    return refuse('stale-head');
  if (head.kind !== 'passage') return refuse('wrong-head');
  const offered = head.offeredIntentions;
  if (!Array.isArray(offered) || input.optionOrdinal >= offered.length)
    return refuse('option-not-offered');
  if (input.slotTaken) return refuse('slot-taken');
  return undefined;
}
