import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { Head } from './head.js';
import { storyPlayCommand, type OPENING_POLICIES } from '../db/tables.js';

/** Advisory-lock class of the command-key serialization point (two-int form). */
export const STORY_COMMAND_LOCK_CLASS = 0x53504331;
/** Advisory-lock class of the per-story content scope lock (shared by writers, exclusive for erasure). */
export const CONTENT_SCOPE_LOCK_CLASS = 0x53504332;

/** Step 1: `pg_advisory_xact_lock(STORY_COMMAND_LOCK_CLASS, hashtext(actor || key))`. A hash collision only adds waiting. */
export async function lockCommandKey(
  tx: Tx,
  userId: string,
  commandKey: string,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(${STORY_COMMAND_LOCK_CLASS}::int4, hashtext(${userId}::text || ${commandKey}::text))`,
  );
}

/** The shared content scope lock; root before member, as every root holder does. */
export async function lockContentScopeShared(
  tx: Tx,
  storyId: string,
): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock_shared(${CONTENT_SCOPE_LOCK_CLASS}::int4, hashtext(${storyId}::text))`,
  );
}

export interface CommandReceipt {
  readonly kind: string;
  readonly intent: string;
  readonly intentDigest: string;
  readonly storyId: string;
  readonly admissionId: string;
  readonly attemptId: string | null;
}

/** Only the story of a receipt, so that authority can be checked before its content is read. */
export async function findCommandStory(
  tx: Tx,
  userId: string,
  commandKey: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ storyId: storyPlayCommand.storyId })
    .from(storyPlayCommand)
    .where(commandKeyIs(userId, commandKey));
  return row?.storyId;
}

export async function findCommand(
  tx: Tx,
  userId: string,
  commandKey: string,
): Promise<CommandReceipt | undefined> {
  const [row] = await tx
    .select({
      kind: storyPlayCommand.kind,
      intent: storyPlayCommand.intent,
      intentDigest: storyPlayCommand.intentDigest,
      storyId: storyPlayCommand.storyId,
      admissionId: storyPlayCommand.admissionId,
      attemptId: storyPlayCommand.attemptId,
    })
    .from(storyPlayCommand)
    .where(commandKeyIs(userId, commandKey));
  return row;
}

const commandKeyIs = (userId: string, commandKey: string) =>
  and(
    eq(storyPlayCommand.actorUserId, userId),
    eq(storyPlayCommand.commandKey, commandKey),
  );

/** The digest is a fast path; exact intent equality decides. */
export const sameCommandIntent = (
  receipt: { intent: string; intentDigest: string },
  request: { intent: string; intentDigest: string },
): boolean =>
  receipt.intentDigest === request.intentDigest &&
  receipt.intent === request.intent;

/** Plain insert: under the command-key lock a primary-key conflict is a bug and rolls the transaction back. */
export async function insertCommand(
  tx: Tx,
  row: CommandReceipt & { actorUserId: string; commandKey: string },
): Promise<void> {
  await tx.insert(storyPlayCommand).values({
    actorUserId: row.actorUserId,
    commandKey: row.commandKey,
    kind: row.kind,
    intent: row.intent,
    intentDigest: row.intentDigest,
    storyId: row.storyId,
    admissionId: row.admissionId,
    attemptId: row.attemptId,
  });
}

/** What a new admission is for, with only the facts that purpose has. */
export type NewAdmission =
  | {
      readonly purpose: 'initialization';
      readonly openingPolicy: (typeof OPENING_POLICIES)[number];
    }
  | { readonly purpose: 'prepared-opening' }
  | GeneratedAdmission;

/** An admission based on a published head; build it with the functions below. */
export type GeneratedAdmission =
  | { readonly purpose: 'opening'; readonly baseSequence: number }
  | {
      readonly purpose: 'continuation';
      readonly baseSequence: number;
      readonly chosenOptionOrdinal: number;
    };

/*
 * Eligibility has already refused anything a player can cause, so a head or option that
 * fails these checks is a defect.
 */

function headSequence(head: Head, kind: 'foundation' | 'passage'): number {
  if (
    head.kind !== kind ||
    !Number.isSafeInteger(head.sequence) ||
    head.sequence <= 0
  )
    throw new Error(
      `expected a ${kind} head, found ${head.kind} at ${head.sequence}`,
    );
  return head.sequence;
}

/** The opening that follows a foundation head. */
export const openingAfter = (head: Head): GeneratedAdmission => ({
  purpose: 'opening',
  baseSequence: headSequence(head, 'foundation'),
});

/** The continuation that follows a passage head and the chosen option. */
export function continuationAfter(
  head: Head,
  chosenOptionOrdinal: number,
): GeneratedAdmission {
  if (!Number.isSafeInteger(chosenOptionOrdinal) || chosenOptionOrdinal < 0)
    throw new Error(`invalid option ordinal: ${chosenOptionOrdinal}`);
  return {
    purpose: 'continuation',
    baseSequence: headSequence(head, 'passage'),
    chosenOptionOrdinal,
  };
}

/** A launch replay, or a Story creation outcome that does not continue the launch. */
export type AdmitResult =
  | {
      readonly kind: 'replayed';
      readonly storyId: string;
      readonly admissionId: string;
      /** Null exactly for a prepared-opening admission. */
      readonly attemptId: string | null;
    }
  | { readonly kind: 'not-available' }
  | { readonly kind: 'operation-conflict' }
  | { readonly kind: 'invalid-input'; readonly issues: readonly string[] };
