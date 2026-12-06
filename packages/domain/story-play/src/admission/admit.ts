import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import {
  AuthorityDenied,
  createStoryInTransaction,
  lockStoryRoot,
  readCaptureForAdmission,
  requireCurrentParticipant,
} from '@offscreen/stories';
import { insertAttempt, lockLatestAttempt } from '../attempts/attempts.js';
import { storyPlayAdmission } from '../db/tables.js';
import {
  admissionShape,
  findCommand,
  findCommandStory,
  insertCommand,
  launchSchema,
  lockCommandKey,
  lockContentScopeShared,
  retrySchema,
  sameCommandIntent,
  type AdmitCommand,
  type AdmitResult,
  type CommandReceipt,
} from './command.js';
import {
  prepareIntent,
  type JsonValue,
  storeIntentContent,
  type PreparedIntent,
} from './intent.js';

/** Thrown, so the caller's transaction rolls back, when admission is not run at READ COMMITTED. */
export class IsolationLevelRefused extends Error {
  constructor(readonly found: string) {
    super(
      `admitInTransaction requires a READ COMMITTED transaction, found ${found}`,
    );
    this.name = 'IsolationLevelRefused';
  }
}

async function requireReadCommitted(tx: Tx): Promise<void> {
  const { rows } = await tx.execute<{ level: string }>(
    sql`select current_setting('transaction_isolation') as level`,
  );
  const level = rows[0]?.level ?? 'unknown';
  if (level !== 'read committed') throw new IsolationLevelRefused(level);
}

const NOT_AVAILABLE: AdmitResult = { kind: 'not-available' };
const OPERATION_CONFLICT: AdmitResult = { kind: 'operation-conflict' };

const issuesOf = (error: {
  issues: readonly { path: PropertyKey[]; message: string }[];
}) => error.issues.map((i) => `${i.path.map(String).join('.')}: ${i.message}`);

/**
 * The provider-free body of a Story Play admission (CHANGE "Operations",
 * shared contracts section 2.2 steps 2b, 3, 4, 5 and 7). Not exported from the
 * package: the API layer's finance transaction composes it at step 5.
 *
 * The caller owns a READ COMMITTED transaction; any other isolation is refused with
 * `IsolationLevelRefused` after input validation and before any lock or read (the locks and the receipt replay
 * rely on seeing rows committed before the lock was granted). Lock order:
 *   1. the command-key advisory lock;
 *   2. for an existing story, the root `FOR NO KEY UPDATE`, then
 *      `requireCurrentParticipant(read)`; a removed or foreign actor gets
 *      `not-available` before any receipt intent is read;
 *   3. receipt replay (equal intent) or `operation-conflict`;
 *   4. the shared content scope lock (launch);
 *   5. the purpose-specific step, the admission, the attempt and the receipt.
 * A launch reads the receipt row only for its story id before the participant check
 * (the story id is derived inside Stories and is not otherwise known), never its
 * intent. A Stories refusal after a provisional write throws `StoryCreationRefused`
 * so the caller's transaction rolls back completely.
 *
 * Opening-start and decision read `story_publication` and belong to WVW-08 T04b:
 * they return `unsupported-command` before taking any lock.
 */
export async function admitInTransaction(
  tx: Tx,
  command: AdmitCommand,
): Promise<AdmitResult> {
  switch (command.kind) {
    case 'opening-start':
    case 'decision':
      return { kind: 'unsupported-command', command: command.kind };
    case 'launch':
      return launch(tx, command);
    case 'retry':
      return retry(tx, command);
  }
}

async function launch(tx: Tx, raw: AdmitCommand): Promise<AdmitResult> {
  const parsed = launchSchema.safeParse(raw);
  if (!parsed.success)
    return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
  const command = parsed.data;
  const userId = command.actor.userId;

  const { direction, ...storyRest } = command.story;
  if ('direction' in command.texts)
    return {
      kind: 'invalid-input',
      issues: ['texts.direction: reserved for the story direction'],
    };
  const shape = admissionShape({
    purpose: command.purpose,
    baseSequence: 0,
    openingPolicy: command.openingPolicy ?? null,
  });
  if (!shape.ok) return { kind: 'invalid-input', issues: shape.issues };

  let prepared: PreparedIntent;
  try {
    prepared = await prepareIntent({
      envelope: {
        v: 1,
        kind: 'launch',
        actor: userId,
        purpose: command.purpose,
        openingPolicy: command.openingPolicy ?? null,
        story: storyRest as Record<string, JsonValue>,
        terms: command.terms as JsonValue,
      },
      texts: { ...command.texts, direction },
    });
  } catch (error) {
    if (error instanceof RangeError)
      return { kind: 'invalid-input', issues: [error.message] };
    throw error;
  }

  await requireReadCommitted(tx);
  await lockCommandKey(tx, userId, command.commandKey);

  const existingStoryId = await findCommandStory(
    tx,
    userId,
    command.commandKey,
  );
  if (existingStoryId !== undefined)
    return replayExisting(
      tx,
      userId,
      command.commandKey,
      existingStoryId,
      prepared,
    );

  const created = await createStoryInTransaction(
    tx,
    { userId },
    { ...command.story, operationId: command.commandKey },
  );
  if (created.kind === 'invalid-input')
    return { kind: 'invalid-input', issues: created.issues };
  if (created.kind === 'not-available') return NOT_AVAILABLE;
  if (created.kind === 'operation-conflict') return OPERATION_CONFLICT;
  if (created.kind !== 'created')
    // copy-first is thrown from the Stories savepoint, never returned here.
    throw new Error(`unexpected story creation outcome: ${created.kind}`);
  if (created.replayed) {
    // The winner committed (Stories serialized on its unique key without our
    // command-key lock): replay its receipt, or conflict when it is absent or differs.
    const winner = await findCommand(tx, userId, command.commandKey);
    if (!winner || !sameCommandIntent(winner, prepared))
      return OPERATION_CONFLICT;
    return replayed(winner);
  }

  const storyId = created.storyId;
  await lockContentScopeShared(tx, storyId);
  await storeIntentContent(tx, storyId, prepared.contents);

  const participant = await requireCurrentParticipant(tx, {
    storyId,
    userId,
    capability: 'play',
  });
  const capture = await readCaptureForAdmission(tx, storyId);
  const admissionId = randomUUID();
  await tx.insert(storyPlayAdmission).values({
    id: admissionId,
    storyId,
    purpose: shape.shape.purpose,
    baseSequence: shape.shape.baseSequence,
    baseKind: shape.shape.baseKind,
    openingPolicy: shape.shape.openingPolicy,
    openingBlock: shape.shape.openingBlock,
    chosenOptionOrdinal: shape.shape.chosenOptionOrdinal,
    memberId: participant.memberId,
    configurationRevision: capture.configurationRevision,
    intent: prepared.intent,
  });
  // A prepared-opening admission never has an attempt.
  const attemptId =
    shape.shape.purpose === 'prepared-opening'
      ? null
      : await insertAttempt(tx, admissionId, 1);
  await insertCommand(tx, {
    actorUserId: userId,
    commandKey: command.commandKey,
    kind: 'launch',
    intent: prepared.intent,
    intentDigest: prepared.intentDigest,
    storyId,
    admissionId,
    attemptId,
  });
  return {
    kind: 'admitted',
    storyId,
    admissionId,
    attemptId,
    configurationRevision: capture.configurationRevision,
  };
}

async function retry(tx: Tx, raw: AdmitCommand): Promise<AdmitResult> {
  const parsed = retrySchema.safeParse(raw);
  if (!parsed.success)
    return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
  const command = parsed.data;
  const userId = command.actor.userId;

  let prepared: PreparedIntent;
  try {
    prepared = await prepareIntent({
      envelope: {
        v: 1,
        kind: 'retry',
        actor: userId,
        storyId: command.storyId,
        admissionId: command.admissionId,
        terms: command.terms as JsonValue,
      },
      texts: {},
    });
  } catch (error) {
    if (error instanceof RangeError)
      return { kind: 'invalid-input', issues: [error.message] };
    throw error;
  }

  await requireReadCommitted(tx);
  await lockCommandKey(tx, userId, command.commandKey);
  if (!(await currentReader(tx, command.storyId, userId))) return NOT_AVAILABLE;
  const receipt = await findCommand(tx, userId, command.commandKey);
  if (receipt)
    return sameCommandIntent(receipt, prepared)
      ? replayed(receipt)
      : OPERATION_CONFLICT;

  // A new retry needs the play capability; the member row is already share-locked.
  try {
    await requireCurrentParticipant(tx, {
      storyId: command.storyId,
      userId,
      capability: 'play',
    });
  } catch (error) {
    if (error instanceof AuthorityDenied) return NOT_AVAILABLE;
    throw error;
  }

  const [admission] = await tx
    .select({
      id: storyPlayAdmission.id,
      purpose: storyPlayAdmission.purpose,
      configurationRevision: storyPlayAdmission.configurationRevision,
    })
    .from(storyPlayAdmission)
    .where(
      and(
        eq(storyPlayAdmission.id, command.admissionId),
        eq(storyPlayAdmission.storyId, command.storyId),
      ),
    );
  if (!admission) return NOT_AVAILABLE;
  // A prepared-opening admission has no attempt to retry.
  if (admission.purpose === 'prepared-opening')
    return { kind: 'not-retryable' };
  const predecessor = await lockLatestAttempt(tx, admission.id);
  // Only a known failure qualifies; `held`, `running`, `sealed` and `published` never do.
  // The DUR clearance predicates are re-verified by the step-5 finance composition.
  if (!predecessor || predecessor.status !== 'failed_known')
    return { kind: 'not-retryable' };

  const attemptId = await insertAttempt(
    tx,
    admission.id,
    predecessor.ordinal + 1,
  );
  await insertCommand(tx, {
    actorUserId: userId,
    commandKey: command.commandKey,
    kind: 'retry',
    intent: prepared.intent,
    intentDigest: prepared.intentDigest,
    storyId: command.storyId,
    admissionId: admission.id,
    attemptId,
  });
  return {
    kind: 'admitted',
    storyId: command.storyId,
    admissionId: admission.id,
    attemptId,
    configurationRevision: admission.configurationRevision,
  };
}

/** Root `FOR NO KEY UPDATE`, then the member `FOR SHARE` with `can_read`. */
async function currentReader(
  tx: Tx,
  storyId: string,
  userId: string,
): Promise<boolean> {
  if (!(await lockStoryRoot(tx, storyId))) return false;
  try {
    await requireCurrentParticipant(tx, {
      storyId,
      userId,
      capability: 'read',
    });
    return true;
  } catch (error) {
    if (error instanceof AuthorityDenied) return false;
    throw error;
  }
}

async function replayExisting(
  tx: Tx,
  userId: string,
  commandKey: string,
  storyId: string,
  prepared: PreparedIntent,
): Promise<AdmitResult> {
  if (!(await currentReader(tx, storyId, userId))) return NOT_AVAILABLE;
  const receipt = await findCommand(tx, userId, commandKey);
  if (!receipt) throw new Error('command receipt vanished under its lock');
  return sameCommandIntent(receipt, prepared)
    ? replayed(receipt)
    : OPERATION_CONFLICT;
}

const replayed = (receipt: CommandReceipt): AdmitResult => ({
  kind: 'replayed',
  storyId: receipt.storyId,
  admissionId: receipt.admissionId,
  attemptId: receipt.attemptId,
});
