import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyPlayCommand, type COMMAND_KINDS } from '../db/tables/index.js';
import { lockStoryAndCheckReadAccess } from './eligibility.js';
import { readUnverifiedQuoteTerms } from './consent.js';
import { prepareIntent, type PreparedIntent } from './intent.js';
import type { StoryCommand } from './run-command.js';

/** Advisory-lock class of the command-key serialization point (two-int form). */
export const STORY_COMMAND_LOCK_CLASS = 0x53504331;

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

/**
 * The exact canonical intent a command's receipt records: only what was submitted, so that
 * a replay compares after any change of state. Undefined for an unreadable quote token.
 */
export async function commandIntent(
  command: StoryCommand,
): Promise<PreparedIntent | undefined> {
  const terms = readUnverifiedQuoteTerms(command.quoteToken);
  if (!terms) {
    return undefined;
  }
  return prepareIntent({
    envelope: {
      v: 1,
      kind: command.purpose,
      actor: command.actor.userId,
      storyId: command.storyId,
      tuple: command.tuple,
      quoteTokenDigest: terms.quoteTokenDigest,
      consent: terms.consent,
    },
    texts: {},
  });
}

export interface CommandReceipt {
  readonly kind: (typeof COMMAND_KINDS)[number];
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

export const NOT_AVAILABLE: AdmitResult = { kind: 'not-available' };

export const OPERATION_CONFLICT: AdmitResult = { kind: 'operation-conflict' };

/**
 * Launch replay, under the command-key lock: undefined when there is no receipt. Authority on
 * the receipt's story is checked before its intent is read.
 */
export async function replayCommand(
  tx: Tx,
  userId: string,
  commandKey: string,
  prepared: PreparedIntent,
): Promise<AdmitResult | undefined> {
  const storyId = await findCommandStory(tx, userId, commandKey);
  return storyId === undefined
    ? undefined
    : replayExisting(tx, userId, commandKey, storyId, prepared);
}

async function replayExisting(
  tx: Tx,
  userId: string,
  commandKey: string,
  storyId: string,
  prepared: PreparedIntent,
): Promise<AdmitResult> {
  if (!(await lockStoryAndCheckReadAccess(tx, storyId, userId))) {
    return NOT_AVAILABLE;
  }
  const receipt = await findCommand(tx, userId, commandKey);
  if (!receipt) {
    throw new Error('command receipt vanished under its lock');
  }
  return sameCommandIntent(receipt, prepared)
    ? replayed(receipt)
    : OPERATION_CONFLICT;
}

export const replayed = (receipt: CommandReceipt): AdmitResult => ({
  kind: 'replayed',
  storyId: receipt.storyId,
  admissionId: receipt.admissionId,
  attemptId: receipt.attemptId,
});
