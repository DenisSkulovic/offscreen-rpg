import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  AuthorityDenied,
  createStoryInTransaction,
  lockStoryRoot,
  requireCurrentParticipant,
  type CreationOrigin,
  type CurrentParticipant,
} from '@offscreen/stories';
import type { Tx } from '@offscreen/db';
import { storyPlayAdmission, storyPlayAttempt } from '../db/tables.js';
import {
  findCommand,
  findCommandStory,
  sameCommandIntent,
  type AdmitResult,
  type CommandReceipt,
  type NewAdmission,
} from './command.js';
import {
  checkDecision,
  checkOpeningStart,
  readHead,
  readOpeningHold,
  slotTaken,
  type Head,
  type PlayRefusal,
} from './head.js';
import type { PreparedIntent } from './intent.js';

/**
 * Thrown, so the caller's transaction rolls back, when admission is not run at READ COMMITTED:
 * the locks and the receipt replay rely on seeing rows committed before the lock was granted.
 */
export class IsolationLevelRefused extends Error {
  constructor(readonly found: string) {
    super(
      `a story command requires a READ COMMITTED transaction, found ${found}`,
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

/*
 * Stages and current-eligibility predicates shared with the command composers and the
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
    readonly admission: NewAdmission;
    readonly memberId: string;
    readonly configurationRevision: number;
    readonly intent: string;
    /** Absent for prepared-opening, which uses no model. */
    readonly compositionDigest?: string | undefined;
  },
): Promise<string> {
  const admissionId = randomUUID();
  await tx.insert(storyPlayAdmission).values({
    id: admissionId,
    storyId: input.storyId,
    ...purposeColumns(input.admission),
    // Set later, only on an initialization whose opening could not be admitted.
    openingBlock: null,
    memberId: input.memberId,
    configurationRevision: input.configurationRevision,
    compositionDigest: input.compositionDigest ?? null,
    intent: input.intent,
  });
  return admissionId;
}

/** The columns that differ by purpose, as the table's CHECKs require them. */
function purposeColumns(admission: NewAdmission) {
  const absent = {
    baseSequence: 0,
    baseKind: null,
    openingPolicy: null,
    chosenOptionOrdinal: null,
  };
  switch (admission.purpose) {
    case 'initialization':
    case 'prepared-opening':
      return { ...absent, ...admission };
    case 'opening':
      return { ...absent, ...admission, baseKind: 'foundation' as const };
    case 'continuation':
      return { ...absent, ...admission, baseKind: 'passage' as const };
  }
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
