import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import {
  financeTransaction,
  lockActorAndPayer,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPublication,
  type AttemptStatus,
} from '../db/tables/index.js';
import { verifyQuote, type QuoteKeyRing } from './quote-token.js';
import { WRITER_PURPOSES, type WriterPurpose } from '../writing/policy.js';
import {
  currentPlayer,
  lockStoryAndCheckReadAccess,
  isRetryablePredecessor,
  openingStartEligibility,
} from './eligibility.js';
import { findCommand, findCommandStory, lockCommandKey } from './receipts.js';
import { retryCleared } from './retry.js';

/*
 * Status reads of launches and commands (shared contracts section 2.2, FSX sections 4 and
 * 5.1). No read writes. Authority on the receipt's story is checked before anything of it is
 * read. Offered actions come from the predicates the commands use; each command checks them
 * again under its own locks, so an offer is never a clearance.
 */

export interface StatusDeps {
  readonly keys: QuoteKeyRing;
}

export type LaunchPhase =
  | 'queued'
  | 'initializing'
  | 'foundation_ready'
  | 'opening'
  | 'ready'
  | 'funding_hold'
  | 'held'
  | 'failed_known';

export interface RetryOffer {
  readonly admissionId: string;
  readonly expectedAttemptId: string;
}

export interface LaunchView {
  readonly launchId: string;
  readonly storyId: string;
  readonly phase: LaunchPhase;
  readonly foundationReady: boolean;
  readonly firstPublicationId: string | null;
  readonly updatedAt: string;
  readonly actions: {
    readonly checkStatus: boolean;
    readonly openFirstScene?: { readonly publicationId: string };
    readonly reviewOpeningCost?: { readonly expectedFoundationId: string };
    readonly retry?: RetryOffer;
  };
  /** The opening block of a funding hold. */
  readonly safeFailureCode?: string;
}

export type LaunchStatus =
  | { readonly status: 'found'; readonly launch: LaunchView }
  /** Never proof of non-admission. `certainAfter` is the expiry of a verified quote. */
  | { readonly status: 'launch_unknown'; readonly certainAfter?: string }
  /** The only answer that proves the launch was not and will not be admitted. */
  | { readonly status: 'launch_not_admitted' };

export type OperationState =
  'queued' | 'running' | 'published' | 'held' | 'failed_known';

export interface OperationView {
  readonly operationId: string;
  readonly storyId: string;
  readonly kind: 'decision' | 'opening-start' | 'retry';
  readonly admissionId: string;
  readonly attemptId: string;
  readonly state: OperationState;
  readonly publicationId: string | null;
  readonly updatedAt: string;
  readonly actions: {
    readonly checkStatus: boolean;
    readonly retry?: RetryOffer;
  };
}

export type OperationStatus =
  | { readonly status: 'found'; readonly operation: OperationView }
  /** Missing or unauthorized; never proof of non-admission. */
  | { readonly status: 'not_available' }
  /** The only answer that proves the quoted command was not and will not be admitted. */
  | { readonly status: 'command_not_admitted' };

/** The command's own signed quote, offered to prove that it was never admitted. */
export interface CommandProof {
  readonly keys: QuoteKeyRing;
  readonly quoteToken: string;
}

interface Attempt {
  readonly id: string;
  readonly status: AttemptStatus;
  readonly startState: string;
  readonly startedAt: string;
  readonly terminalAt: string | null;
  readonly usageOperationId: string | null;
}

/** A retry the attempt state and the actor allow; its money is not yet cleared. */
interface RetryCandidate extends RetryOffer {
  readonly usageOperationId: string;
  readonly phase: WriterPurpose;
}

/** The latest attempt of an admission, without a lock. */
async function latestAttempt(
  tx: Tx,
  admissionId: string,
): Promise<Attempt | undefined> {
  const [row] = await tx
    .select({
      id: storyPlayAttempt.id,
      status: storyPlayAttempt.status,
      startState: storyPlayAttempt.startState,
      startedAt: storyPlayAttempt.startedAt,
      terminalAt: storyPlayAttempt.terminalAt,
      usageOperationId: storyPlayAttempt.usageOperationId,
    })
    .from(storyPlayAttempt)
    .where(eq(storyPlayAttempt.admissionId, admissionId))
    .orderBy(desc(storyPlayAttempt.ordinal))
    .limit(1);
  return row;
}

const latestOf = (times: readonly (string | null | undefined)[]): string =>
  new Date(
    Math.max(...times.flatMap((time) => (time ? [Date.parse(time)] : []))),
  ).toISOString();

export function retryCandidate(
  admission: { readonly id: string; readonly purpose: string },
  attempt: Pick<Attempt, 'id' | 'status' | 'usageOperationId'> | undefined,
  player: boolean,
): RetryCandidate | undefined {
  const phase = WRITER_PURPOSES.find((p) => p === admission.purpose);
  return player &&
    phase &&
    attempt?.usageOperationId &&
    isRetryablePredecessor(attempt.status)
    ? {
        admissionId: admission.id,
        expectedAttemptId: attempt.id,
        usageOperationId: attempt.usageOperationId,
        phase,
      }
    : undefined;
}

/**
 * The retry command's financial clearance for the reading actor and their payer. It needs
 * the finance lock, which is first in the lock order, so it runs after the read transaction.
 * Anything but a committed clearance offers nothing.
 */
export async function clearedRetry(
  db: Db,
  actorId: string,
  candidate: RetryCandidate | undefined,
): Promise<RetryOffer | undefined> {
  if (!candidate) {
    return undefined;
  }
  const { usageOperationId, phase, ...offer } = candidate;
  const result = await financeTransaction(db, async (tx, fin) => {
    const payer = await lockActorAndPayer(tx, fin, actorId);
    if (payer.status === 'denied') {
      return false;
    }
    const scope = { actorId, accountId: payer.accountId, purpose: phase };
    return retryCleared(tx, fin, usageOperationId, scope);
  });
  return result.status === 'committed' && result.value ? offer : undefined;
}

function launchPhase(input: {
  readonly firstPassage: boolean;
  readonly foundation: boolean;
  readonly opening: boolean;
  readonly block: string | null;
  readonly attempt: Attempt | undefined;
}): LaunchPhase {
  const { attempt } = input;
  if (input.firstPassage) {
    return 'ready';
  }
  if (attempt?.status === 'held') {
    return 'held';
  }
  if (attempt?.status === 'failed_known') {
    return 'failed_known';
  }
  if (input.opening) {
    return 'opening';
  }
  if (input.foundation) {
    return input.block === null ? 'foundation_ready' : 'funding_hold';
  }
  return attempt?.startState === 'pending' ? 'queued' : 'initializing';
}

/** `undefined`: no receipt. `hidden`: a receipt that does not answer this read. */
async function launchSnapshot(
  tx: Tx,
  userId: string,
  launchId: string,
): Promise<
  { view: LaunchView; retry?: RetryCandidate } | 'hidden' | undefined
> {
  const storyId = await findCommandStory(tx, userId, launchId);
  if (storyId === undefined) {
    return undefined;
  }
  if (!(await lockStoryAndCheckReadAccess(tx, storyId, userId))) {
    return 'hidden';
  }
  const receipt = await findCommand(tx, userId, launchId);
  if (receipt?.kind !== 'launch') {
    return 'hidden';
  }

  const admissions = await tx
    .select({
      id: storyPlayAdmission.id,
      purpose: storyPlayAdmission.purpose,
      openingBlock: storyPlayAdmission.openingBlock,
      createdAt: storyPlayAdmission.createdAt,
    })
    .from(storyPlayAdmission)
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        inArray(storyPlayAdmission.purpose, [
          'initialization',
          'opening',
          'prepared-opening',
        ]),
      ),
    );
  const launched = admissions.find((row) => row.id === receipt.admissionId);
  if (!launched) {
    throw new Error('a launch receipt without its admission');
  }
  const opening = admissions.find((row) => row.purpose === 'opening');
  const current = opening ?? launched;

  const publications = await tx
    .select({
      id: storyPublication.id,
      kind: storyPublication.kind,
      createdAt: storyPublication.createdAt,
    })
    .from(storyPublication)
    .where(
      and(
        eq(storyPublication.storyId, storyId),
        or(
          isNull(storyPublication.passageOrdinal),
          eq(storyPublication.passageOrdinal, 1),
        ),
      ),
    );
  const foundation = publications.find((row) => row.kind === 'foundation');
  const passage = publications.find((row) => row.kind === 'passage');
  const attempt = await latestAttempt(tx, current.id);
  const phase = launchPhase({
    firstPassage: passage !== undefined,
    foundation: foundation !== undefined,
    opening: opening !== undefined,
    block: launched.openingBlock,
    attempt,
  });

  const player =
    phase !== 'ready' &&
    (await currentPlayer(tx, storyId, userId)) !== undefined;
  let expectedFoundationId: string | undefined;
  if (player && foundation && !opening) {
    const { head, refusal } = await openingStartEligibility(tx, storyId);
    if (!refusal) {
      expectedFoundationId = head?.id;
    }
  }
  const retry = retryCandidate(current, attempt, player);

  return {
    view: {
      launchId,
      storyId,
      phase,
      foundationReady: foundation !== undefined,
      firstPublicationId: passage?.id ?? null,
      updatedAt: latestOf([
        launched.createdAt,
        opening?.createdAt,
        attempt?.startedAt,
        attempt?.terminalAt,
        foundation?.createdAt,
        passage?.createdAt,
      ]),
      actions: {
        checkStatus: phase !== 'ready',
        ...(passage && { openFirstScene: { publicationId: passage.id } }),
        ...(expectedFoundationId && {
          reviewOpeningCost: { expectedFoundationId },
        }),
      },
      ...(phase === 'funding_hold' &&
        launched.openingBlock && {
          safeFailureCode: launched.openingBlock,
        }),
    },
    ...(retry && { retry }),
  };
}

async function readReceiptedLaunch(
  db: Db,
  userId: string,
  launchId: string,
): Promise<LaunchStatus | undefined> {
  const snapshot = await db.transaction(
    (tx) => launchSnapshot(tx, userId, launchId),
    { isolationLevel: 'read committed' },
  );
  if (snapshot === undefined) {
    return undefined;
  }
  // A receipt the actor may not read answers as a missing one and proves nothing.
  if (snapshot === 'hidden') {
    return UNKNOWN;
  }
  const { view } = snapshot;
  const retry = await clearedRetry(db, userId, snapshot.retry);
  return {
    status: 'found',
    launch: retry ? { ...view, actions: { ...view.actions, retry } } : view,
  };
}

/** Whether the primary clock is past `expiresAt`, in its own statement. */
async function isPast(db: Db | Tx, expiresAt: string): Promise<boolean> {
  const { rows } = await db.execute<{ past: boolean }>(
    sql`select clock_timestamp() > ${expiresAt}::timestamptz as "past"`,
  );
  return rows[0]?.past === true;
}

/** PostgreSQL `lock_not_available`, possibly wrapped by the driver layer. */
function isLockTimeout(error: unknown): boolean {
  for (let at = error; at instanceof Error; at = at.cause) {
    if ((at as { code?: unknown }).code === '55P03') {
      return true;
    }
  }
  return false;
}

/**
 * Conclusive absence (section 2.2), for a quote already seen expired. Under the command-key
 * lock every T0 of this key has finished or will refuse at its own expiry check. The lock
 * holder takes nothing else, and each read is a later statement than the lock.
 */
async function proveAbsence(
  db: Db,
  userId: string,
  commandKey: string,
  expiresAt: string,
): Promise<'absent' | 'receipted' | 'unknown'> {
  try {
    return await db.transaction(
      async (tx) => {
        await tx.execute(sql`set local lock_timeout = '2s'`);
        await lockCommandKey(tx, userId, commandKey);
        if (!(await isPast(tx, expiresAt))) {
          return 'unknown';
        }
        const storyId = await findCommandStory(tx, userId, commandKey);
        return storyId === undefined ? 'absent' : 'receipted';
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (isLockTimeout(error)) {
      return 'unknown';
    }
    throw error;
  }
}

const UNKNOWN: LaunchStatus = { status: 'launch_unknown' };

/**
 * The status of one launch of this actor. Without a receipt, only the original quote token,
 * past its expiry, can prove that nothing was admitted. A database failure throws.
 */
export async function readLaunchStatus(
  db: Db,
  deps: StatusDeps,
  actor: Actor,
  launchId: string,
  quoteToken?: string,
): Promise<LaunchStatus> {
  const { userId } = actor;
  const found = await readReceiptedLaunch(db, userId, launchId);
  if (found) {
    return found;
  }
  if (quoteToken === undefined) {
    return UNKNOWN;
  }
  const verified = verifyQuote(deps.keys, quoteToken, {
    actorId: userId,
    commandKey: launchId,
    purpose: 'launch',
  });
  if (!verified.ok) {
    return UNKNOWN;
  }
  const { expiresAt } = verified.payload;
  const unknown: LaunchStatus = {
    status: 'launch_unknown',
    certainAfter: expiresAt,
  };
  // No lock while the quote lives, so the read never delays its T0.
  if (!(await isPast(db, expiresAt))) {
    return unknown;
  }
  switch (await proveAbsence(db, userId, launchId, expiresAt)) {
    case 'absent':
      return { status: 'launch_not_admitted' };
    case 'unknown':
      return unknown;
    case 'receipted':
      // T0 committed while the lock was awaited.
      return (await readReceiptedLaunch(db, userId, launchId)) ?? UNKNOWN;
  }
}

export const operationState = (
  attempt: Pick<Attempt, 'status' | 'startState'>,
): OperationState => {
  if (attempt.status === 'running' && attempt.startState === 'pending') {
    return 'queued';
  }
  if (attempt.status === 'running' || attempt.status === 'sealed') {
    return 'running';
  }
  return attempt.status;
};

const NOT_AVAILABLE: OperationStatus = { status: 'not_available' };

async function operationSnapshot(
  tx: Tx,
  userId: string,
  storyId: string,
  operationId: string,
): Promise<{ view: OperationView; retry?: RetryCandidate } | undefined> {
  if (
    (await findCommandStory(tx, userId, operationId)) !== storyId ||
    !(await lockStoryAndCheckReadAccess(tx, storyId, userId))
  ) {
    return undefined;
  }
  const receipt = await findCommand(tx, userId, operationId);
  // A launch has its own status read.
  if (!receipt || receipt.kind === 'launch') {
    return undefined;
  }
  const { admissionId, attemptId } = receipt;
  const kind = receipt.kind as OperationView['kind'];
  // Only a prepared launch has no attempt.
  if (attemptId === null) {
    throw new Error('a command receipt without attempt');
  }

  const [attempt] = await tx
    .select({
      id: storyPlayAttempt.id,
      status: storyPlayAttempt.status,
      startState: storyPlayAttempt.startState,
      startedAt: storyPlayAttempt.startedAt,
      terminalAt: storyPlayAttempt.terminalAt,
      usageOperationId: storyPlayAttempt.usageOperationId,
    })
    .from(storyPlayAttempt)
    .where(eq(storyPlayAttempt.id, attemptId));
  if (!attempt) {
    throw new Error('a command receipt without its attempt');
  }
  const [publication] = await tx
    .select({
      id: storyPublication.id,
      attemptId: storyPublication.attemptId,
      createdAt: storyPublication.createdAt,
    })
    .from(storyPublication)
    .where(eq(storyPublication.admissionId, admissionId));
  const published =
    publication?.attemptId === attempt.id ? publication : undefined;

  const state = operationState(attempt);
  // Only the admission's latest attempt can be retried.
  const player =
    isRetryablePredecessor(attempt.status) &&
    (await latestAttempt(tx, admissionId))?.id === attempt.id &&
    (await currentPlayer(tx, storyId, userId)) !== undefined;
  let retry: RetryCandidate | undefined;
  if (player) {
    const [admission] = await tx
      .select({
        id: storyPlayAdmission.id,
        purpose: storyPlayAdmission.purpose,
      })
      .from(storyPlayAdmission)
      .where(eq(storyPlayAdmission.id, admissionId));
    if (admission) {
      retry = retryCandidate(admission, attempt, player);
    }
  }

  return {
    view: {
      operationId,
      storyId,
      kind,
      admissionId,
      attemptId: attempt.id,
      state,
      publicationId: published?.id ?? null,
      updatedAt: latestOf([
        attempt.startedAt,
        attempt.terminalAt,
        published?.createdAt,
      ]),
      actions: { checkStatus: state === 'queued' || state === 'running' },
    },
    ...(retry && { retry }),
  };
}

async function readReceiptedOperation(
  db: Db,
  userId: string,
  storyId: string,
  operationId: string,
): Promise<OperationStatus | undefined> {
  const snapshot = await db.transaction(
    (tx) => operationSnapshot(tx, userId, storyId, operationId),
    { isolationLevel: 'read committed' },
  );
  if (!snapshot) {
    return undefined;
  }
  const { view } = snapshot;
  const retry = await clearedRetry(db, userId, snapshot.retry);
  return {
    status: 'found',
    operation: retry ? { ...view, actions: { ...view.actions, retry } } : view,
  };
}

const COMMAND_PURPOSES = ['decision', 'opening-start', 'retry'] as const;

/**
 * The status of one decision, opening start or retry. Absence is proven as for a launch:
 * only by the command's own quote, past its expiry, under the command-key lock. The proof
 * speaks of that quote; a client that quotes the same key again is asking a new question.
 */
export async function readOperationStatus(
  db: Db,
  actor: Actor,
  storyId: string,
  operationId: string,
  proof?: CommandProof,
): Promise<OperationStatus> {
  const { userId } = actor;
  const found = await readReceiptedOperation(db, userId, storyId, operationId);
  if (found) {
    return found;
  }
  if (!proof) {
    return NOT_AVAILABLE;
  }
  const verified = COMMAND_PURPOSES.map((purpose) =>
    verifyQuote(proof.keys, proof.quoteToken, {
      actorId: userId,
      commandKey: operationId,
      purpose,
    }),
  ).find((result) => result.ok);
  if (!verified?.ok) {
    return NOT_AVAILABLE;
  }
  const { expiresAt } = verified.payload;
  // No lock while the quote lives, so the read never delays its admission.
  if (!(await isPast(db, expiresAt))) {
    return NOT_AVAILABLE;
  }
  switch (await proveAbsence(db, userId, operationId, expiresAt)) {
    case 'absent':
      return { status: 'command_not_admitted' };
    case 'unknown':
      return NOT_AVAILABLE;
    case 'receipted':
      // It committed while the lock was awaited, or its receipt is not this read's.
      return (
        (await readReceiptedOperation(db, userId, storyId, operationId)) ??
        NOT_AVAILABLE
      );
  }
}
