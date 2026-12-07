import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import {
  AuthorityDenied,
  createStoryInTransaction,
  lockStoryRoot,
  readCaptureForAdmission,
  requireCurrentParticipant,
  type CreationOrigin,
  type CurrentParticipant,
} from '@offscreen/stories';
import { insertAttempt, lockLatestAttempt } from '../attempts/attempts.js';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables.js';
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
  type AdmissionShape,
  type AdmitCommand,
  type AdmitResult,
  type CommandReceipt,
} from './command.js';
import {
  checkDecision,
  checkOpeningStart,
  decisionSchema,
  openingStartSchema,
  readHead,
  readOpeningHold,
  slotTaken,
  type Head,
  type PlayRefusal,
} from './head.js';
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

export async function requireReadCommitted(tx: Tx): Promise<void> {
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
 * Opening-start and decision (WVW-08 T04b) follow the retry order, then check the head and
 * the slot under the root lock; a failed check is a typed `refused` result with the reason.
 */
export async function admitInTransaction(
  tx: Tx,
  command: AdmitCommand,
): Promise<AdmitResult | PlayRefusal> {
  switch (command.kind) {
    case 'opening-start':
      return openingStart(tx, command);
    case 'decision':
      return decision(tx, command);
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

  const replay = await replayCommand(tx, userId, command.commandKey, prepared);
  if (replay) return replay;

  const created = await createLaunchStory(tx, {
    userId,
    commandKey: command.commandKey,
    story: command.story,
    prepared,
  });
  if (created.kind !== 'new') return created;

  const storyId = created.storyId;
  await lockContentScopeShared(tx, storyId);
  await storeIntentContent(tx, storyId, prepared.contents);

  const participant = await requireCurrentParticipant(tx, {
    storyId,
    userId,
    capability: 'play',
  });
  const capture = await readCaptureForAdmission(tx, storyId);
  const admissionId = await persistAdmission(tx, {
    storyId,
    shape: shape.shape,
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

async function openingStart(
  tx: Tx,
  raw: AdmitCommand,
): Promise<AdmitResult | PlayRefusal> {
  const parsed = openingStartSchema.safeParse(raw);
  if (!parsed.success)
    return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
  const command = parsed.data;
  return admitPlay(tx, {
    command,
    purpose: 'opening',
    chosenOptionOrdinal: null,
    envelope: {
      v: 1,
      kind: 'opening-start',
      actor: command.actor.userId,
      storyId: command.storyId,
      terms: command.terms as JsonValue,
    },
    check: () => openingStartEligibility(tx, command.storyId),
  });
}

async function decision(
  tx: Tx,
  raw: AdmitCommand,
): Promise<AdmitResult | PlayRefusal> {
  const parsed = decisionSchema.safeParse(raw);
  if (!parsed.success)
    return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
  const command = parsed.data;
  return admitPlay(tx, {
    command,
    purpose: 'continuation',
    chosenOptionOrdinal: command.optionOrdinal,
    envelope: {
      v: 1,
      kind: 'decision',
      actor: command.actor.userId,
      storyId: command.storyId,
      expectedPublicationId: command.expectedPublicationId,
      optionOrdinal: command.optionOrdinal,
      terms: command.terms as JsonValue,
    },
    check: () =>
      decisionEligibility(
        tx,
        command.storyId,
        command.expectedPublicationId,
        command.optionOrdinal,
      ),
  });
}

/**
 * The shared body of opening-start and decision: command-key lock, root lock and
 * read authority, receipt replay or conflict, play authority, shared content scope
 * lock, the head and slot check, then the admission, its first attempt and the receipt.
 */
async function admitPlay(
  tx: Tx,
  input: {
    readonly command: {
      readonly kind: 'opening-start' | 'decision';
      readonly actor: { readonly userId: string };
      readonly commandKey: string;
      readonly storyId: string;
      readonly texts: Readonly<Record<string, string>>;
    };
    readonly purpose: 'opening' | 'continuation';
    readonly chosenOptionOrdinal: number | null;
    readonly envelope: { readonly [key: string]: JsonValue | undefined };
    readonly check: () => Promise<{
      head: { sequence: number; kind: string } | undefined;
      refusal: PlayRefusal | undefined;
    }>;
  },
): Promise<AdmitResult | PlayRefusal> {
  const { command } = input;
  const userId = command.actor.userId;

  let prepared: PreparedIntent;
  try {
    prepared = await prepareIntent({
      envelope: input.envelope,
      texts: command.texts,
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

  const participant = await currentPlayer(tx, command.storyId, userId);
  if (!participant) return NOT_AVAILABLE;

  await lockContentScopeShared(tx, command.storyId);
  const { head, refusal } = await input.check();
  if (refusal) return refusal;
  if (!head) throw new Error('head check passed without a head');
  const shape = admissionShape({
    purpose: input.purpose,
    baseSequence: head.sequence,
    baseKind: head.kind,
    chosenOptionOrdinal: input.chosenOptionOrdinal,
  });
  if (!shape.ok) return { kind: 'invalid-input', issues: shape.issues };

  await storeIntentContent(tx, command.storyId, prepared.contents);
  const capture = await readCaptureForAdmission(tx, command.storyId);
  const admissionId = await persistAdmission(tx, {
    storyId: command.storyId,
    shape: shape.shape,
    memberId: participant.memberId,
    configurationRevision: capture.configurationRevision,
    intent: prepared.intent,
  });
  const attemptId = await insertAttempt(tx, admissionId, 1);
  await insertCommand(tx, {
    actorUserId: userId,
    commandKey: command.commandKey,
    kind: command.kind,
    intent: prepared.intent,
    intentDigest: prepared.intentDigest,
    storyId: command.storyId,
    admissionId,
    attemptId,
  });
  return {
    kind: 'admitted',
    storyId: command.storyId,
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
  if (!(await currentPlayer(tx, command.storyId, userId))) return NOT_AVAILABLE;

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
  // The DUR clearance predicates are re-verified by the step-5 finance composition.
  if (!predecessor || !isRetryablePredecessor(predecessor.status))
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

/*
 * Stages and current-eligibility predicates shared with the finance-first composers and the
 * status reads. Each runs in the caller's transaction under the caller's lock order.
 */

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
    if (error instanceof AuthorityDenied) return undefined;
    throw error;
  }
}

/** Root `FOR NO KEY UPDATE`, then the member `FOR SHARE` with `can_read`. */
export async function currentReader(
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

/**
 * The one Story creation of a launch, keyed by the command key. `new` is the only outcome
 * that continues; every other one is the launch's result. A refusal after a provisional write
 * is thrown by Stories as `StoryCreationRefused`.
 */
export async function createLaunchStory(
  tx: Tx,
  input: {
    readonly userId: string;
    readonly commandKey: string;
    /** The Stories creation input without its operation id. */
    readonly story: Readonly<Record<string, unknown>>;
    readonly prepared: PreparedIntent;
    readonly origin?: CreationOrigin | undefined;
  },
): Promise<{ readonly kind: 'new'; readonly storyId: string } | AdmitResult> {
  const { userId, commandKey, prepared } = input;
  const created = await createStoryInTransaction(
    tx,
    { userId },
    { ...input.story, operationId: commandKey },
    input.origin,
  );
  if (created.kind === 'invalid-input')
    return { kind: 'invalid-input', issues: created.issues };
  if (created.kind === 'invalid-settings')
    return {
      kind: 'invalid-input',
      issues: created.issues.map(
        (issue) => `story.creativeSettings: ${issue.code}`,
      ),
    };
  if (created.kind === 'not-available') return NOT_AVAILABLE;
  if (created.kind === 'operation-conflict') return OPERATION_CONFLICT;
  if (created.kind !== 'created')
    // copy-first is thrown from the Stories savepoint, never returned here.
    throw new Error(`unexpected story creation outcome: ${created.kind}`);
  if (created.replayed) {
    // The winner committed (Stories serialized on its unique key without our
    // command-key lock): replay its receipt, or conflict when it is absent or differs.
    const winner = await findCommand(tx, userId, commandKey);
    if (!winner || !sameCommandIntent(winner, prepared))
      return OPERATION_CONFLICT;
    return replayed(winner);
  }
  return { kind: 'new', storyId: created.storyId };
}

export async function persistAdmission(
  tx: Tx,
  input: {
    readonly storyId: string;
    readonly shape: AdmissionShape;
    readonly memberId: string;
    readonly configurationRevision: number;
    readonly intent: string;
    /** Absent for prepared-opening and provider-free admissions. */
    readonly compositionDigest?: string | undefined;
  },
): Promise<string> {
  const admissionId = randomUUID();
  await tx.insert(storyPlayAdmission).values({
    id: admissionId,
    storyId: input.storyId,
    purpose: input.shape.purpose,
    baseSequence: input.shape.baseSequence,
    baseKind: input.shape.baseKind,
    openingPolicy: input.shape.openingPolicy,
    openingBlock: input.shape.openingBlock,
    chosenOptionOrdinal: input.shape.chosenOptionOrdinal,
    memberId: input.memberId,
    configurationRevision: input.configurationRevision,
    compositionDigest: input.compositionDigest ?? null,
    intent: input.intent,
  });
  return admissionId;
}

/** An attempt whose id is already the Usage `taskId` of its opened operation (start pending). */
export async function insertFundedAttempt(
  tx: Tx,
  input: {
    readonly attemptId: string;
    readonly admissionId: string;
    readonly ordinal: number;
    readonly usageOperationId: string;
  },
): Promise<void> {
  await tx.insert(storyPlayAttempt).values({
    id: input.attemptId,
    admissionId: input.admissionId,
    ordinal: input.ordinal,
    status: 'running',
    usageOperationId: input.usageOperationId,
  });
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
