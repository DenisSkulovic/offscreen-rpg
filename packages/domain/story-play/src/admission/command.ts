import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import { z } from 'zod';
import {
  ADMISSION_PURPOSES,
  OPENING_BLOCKS,
  OPENING_POLICIES,
  storyPlayCommand,
  type AdmissionPurpose,
} from '../db/tables.js';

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

export type CommandKind = 'launch' | 'retry';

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

export interface AdmissionShape {
  readonly purpose: AdmissionPurpose;
  readonly baseSequence: number;
  readonly baseKind: 'foundation' | 'passage' | null;
  readonly openingPolicy: 'continue' | 'hold' | null;
  readonly openingBlock: 'funding_unavailable' | 'consent_expired' | null;
  readonly chosenOptionOrdinal: number | null;
}

export type ShapeResult =
  | { readonly ok: true; readonly shape: AdmissionShape }
  | { readonly ok: false; readonly issues: readonly string[] };

const isInt = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n);

/**
 * Mirrors the `story_play_admission` purpose CHECKs as typed refusals, so a
 * malformed combination never reaches the database constraint:
 * base 0 exactly for initialization and prepared-opening; `base_kind` foundation
 * exactly for opening and passage exactly for continuation; `opening_policy`
 * exactly for initialization; `opening_block` initialization only;
 * `chosen_option_ordinal` exactly for continuation and not negative.
 */
export function admissionShape(input: {
  readonly purpose: string;
  readonly baseSequence: number;
  readonly baseKind?: string | null;
  readonly openingPolicy?: string | null;
  readonly openingBlock?: string | null;
  readonly chosenOptionOrdinal?: number | null;
}): ShapeResult {
  const issues: string[] = [];
  const purpose = ADMISSION_PURPOSES.find((p) => p === input.purpose);
  if (!purpose) return { ok: false, issues: ['purpose: unknown purpose'] };
  const baseKind = input.baseKind ?? null;
  const openingPolicy = input.openingPolicy ?? null;
  const openingBlock = input.openingBlock ?? null;
  const chosen = input.chosenOptionOrdinal ?? null;

  if (!isInt(input.baseSequence) || input.baseSequence < 0)
    issues.push('baseSequence: must be a non-negative integer');
  else if (
    (purpose === 'initialization' || purpose === 'prepared-opening') !==
    (input.baseSequence === 0)
  )
    issues.push(
      'baseSequence: 0 exactly for initialization and prepared-opening',
    );

  const expectedBaseKind =
    purpose === 'opening'
      ? 'foundation'
      : purpose === 'continuation'
        ? 'passage'
        : null;
  if (baseKind !== expectedBaseKind)
    issues.push(
      `baseKind: must be ${expectedBaseKind ?? 'absent'} for ${purpose}`,
    );

  if ((purpose === 'initialization') !== (openingPolicy !== null))
    issues.push('openingPolicy: present exactly for initialization');
  else if (
    openingPolicy !== null &&
    !OPENING_POLICIES.some((p) => p === openingPolicy)
  )
    issues.push('openingPolicy: must be continue or hold');

  if (openingBlock !== null) {
    if (purpose !== 'initialization')
      issues.push('openingBlock: initialization only');
    else if (!OPENING_BLOCKS.some((b) => b === openingBlock))
      issues.push(
        'openingBlock: must be funding_unavailable or consent_expired',
      );
  }

  if ((purpose === 'continuation') !== (chosen !== null))
    issues.push('chosenOptionOrdinal: present exactly for continuation');
  else if (chosen !== null && (!isInt(chosen) || chosen < 0))
    issues.push('chosenOptionOrdinal: must be a non-negative integer');

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    shape: {
      purpose,
      baseSequence: input.baseSequence,
      baseKind: expectedBaseKind,
      openingPolicy: openingPolicy as AdmissionShape['openingPolicy'],
      openingBlock: openingBlock as AdmissionShape['openingBlock'],
      chosenOptionOrdinal: chosen,
    },
  };
}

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

const actorSchema = z.strictObject({
  userId: z.string().min(1).max(256),
});
const commandKeySchema = z.string().min(1).max(128);

/**
 * `terms` is the rest of the command intent (selection, profile pin, reference
 * editions, creative settings, inspection request, quote token digest, phase
 * caps, consent), supplied by the API layer as plain JSON.
 */
export const launchSchema = z.strictObject({
  kind: z.literal('launch'),
  actor: actorSchema,
  commandKey: commandKeySchema,
  purpose: z.enum(['initialization', 'prepared-opening']),
  openingPolicy: z.enum(OPENING_POLICIES).optional(),
  /** The Stories creation input without its operation id (the command key is it). */
  story: z.looseObject({ direction: z.string() }),
  /** Free-text intent fields besides `direction` (for example `premise`); stored as content. */
  texts: z.record(z.string(), z.string()).default({}),
  terms: jsonValue,
});

export const retrySchema = z.strictObject({
  kind: z.literal('retry'),
  actor: actorSchema,
  commandKey: commandKeySchema,
  storyId: z.uuid(),
  admissionId: z.uuid(),
  terms: jsonValue,
});

export type LaunchCommand = z.input<typeof launchSchema>;
export type RetryCommand = z.input<typeof retrySchema>;
/** Opening-start and decision read `story_play_publication` and are added by WVW-08 T04b. */
export interface DeferredCommand {
  readonly kind: 'opening-start' | 'decision';
}
export type AdmitCommand = LaunchCommand | RetryCommand | DeferredCommand;

export type AdmitResult =
  | {
      readonly kind: 'admitted';
      readonly storyId: string;
      readonly admissionId: string;
      /** Null exactly for a prepared-opening admission. */
      readonly attemptId: string | null;
      readonly configurationRevision: number;
    }
  | {
      readonly kind: 'replayed';
      readonly storyId: string;
      readonly admissionId: string;
      readonly attemptId: string | null;
    }
  | { readonly kind: 'not-available' }
  | { readonly kind: 'operation-conflict' }
  | { readonly kind: 'not-retryable' }
  | { readonly kind: 'invalid-input'; readonly issues: readonly string[] }
  | {
      readonly kind: 'unsupported-command';
      readonly command: 'opening-start' | 'decision';
    };
