import type { Sha256, UUID } from '../contracts/index.js';
import { LibraryError } from '../server/capture.js';
import type { ExecutorContext } from '../server/access.js';
import { assertBoundedExecutorId, assertBoundedOutcomeCode } from './row-shapes.js';

export type RecoveryKey = Readonly<{
  originalId: UUID;
  expectedRequestDigest: Sha256;
}>;

export type EffectAttemptState =
  | 'issued'
  | 'returned'
  | 'verified'
  | 'retired-unknown'
  | 'quarantined';

export type EffectSlotDisposition = 'active' | 'quarantined' | 'abandoned';

export type ConfirmedRevisionRef = Readonly<{
  documentId: UUID;
  revisionId: Sha256;
  generation: number;
}>;

export type EffectAttempt = Readonly<{
  attemptNumber: 1 | 2;
  attemptId: UUID;
  executorId: string;
  permitId: UUID;
  state: EffectAttemptState;
  outcomeCode?: string;
  confirmedRef?: ConfirmedRevisionRef;
}>;

export type EffectSlot = Readonly<{
  originalItemId: UUID;
  originalCanonical: string;
  originalDigest: Sha256;
  attemptCount: number;
  attempts: readonly EffectAttempt[];
  disposition: EffectSlotDisposition;
  pendingIssue?: Readonly<{
    attemptNumber: 1 | 2;
    attemptId: UUID;
    executorId: string;
    permitId: UUID;
  }>;
}>;

export type IssuePermitInput = Readonly<{
  executorId: string;
  attemptId: UUID;
  permitId: UUID;
  recoveryKey?: RecoveryKey;
  /** ordinary (default) permits only the initial attempt; recovery is reachable solely via recoverIssuePermit. */
  mode?: 'ordinary' | 'recovery';
}>;

export type ReturnEffectInput = Readonly<{
  permitId: UUID;
  executorId: string;
  outcomeCode: string;
}>;

export type SettleEffectInput = Readonly<{
  permitId: UUID;
  executorId: string;
  attemptNumber: 1 | 2;
  confirmedRef: ConfirmedRevisionRef;
}>;

export type RetireHolderInput = Readonly<{
  priorExecutorId: string;
  exitReceiptId: UUID;
}>;

export type HeldEffectDisposition = Readonly<{
  originalItemId: UUID;
  disposition: 'held' | 'quarantined' | 'abandoned';
}>;

const MAX_ATTEMPTS = 2;

function withoutPendingIssue(slot: EffectSlot): EffectSlot {
  const { pendingIssue: _pending, ...rest } = slot;
  return rest;
}

function latestAttempt(slot: EffectSlot): EffectAttempt | undefined {
  return slot.attempts.length === 0 ? undefined : slot.attempts[slot.attempts.length - 1];
}

function findAttempt(slot: EffectSlot, attemptNumber: 1 | 2): EffectAttempt | undefined {
  return slot.attempts.find((attempt) => attempt.attemptNumber === attemptNumber);
}

function assertActiveDisposition(slot: EffectSlot): void {
  if (slot.disposition === 'quarantined' || slot.disposition === 'abandoned') {
    throw new LibraryError('not-eligible');
  }
}

export function assertRecoveryDigest(slot: EffectSlot, key: RecoveryKey): void {
  if (key.originalId !== slot.originalItemId || key.expectedRequestDigest !== slot.originalDigest) {
    throw new LibraryError('conflict');
  }
}

export function createReservedEffectSlot(input: Readonly<{
  originalItemId: UUID;
  originalCanonical: string;
  originalDigest: Sha256;
}>): EffectSlot {
  return {
    originalItemId: input.originalItemId,
    originalCanonical: input.originalCanonical,
    originalDigest: input.originalDigest,
    attemptCount: 0,
    attempts: [],
    disposition: 'active',
  };
}

function assertRecoveryEligible(
  slot: EffectSlot,
  executor: ExecutorContext,
): void {
  const current = latestAttempt(slot);
  if (current === undefined) {
    return;
  }
  if (current.state === 'returned' || current.state === 'retired-unknown') {
    return;
  }
  if (current.state !== 'issued') {
    throw new LibraryError('not-eligible');
  }
  const stopped = executor.stoppedExecutors.some(
    (entry) =>
      entry.executorId === current.executorId &&
      entry.exitReceiptId.length > 0,
  );
  if (!stopped) {
    throw new LibraryError('not-eligible');
  }
}

export function issuePermit(slot: EffectSlot, input: IssuePermitInput): EffectSlot {
  assertBoundedExecutorId(input.executorId);
  assertActiveDisposition(slot);
  if (input.recoveryKey !== undefined) {
    assertRecoveryDigest(slot, input.recoveryKey);
  }

  const current = latestAttempt(slot);
  if ((input.mode ?? 'ordinary') === 'ordinary' && (current !== undefined || slot.attemptCount > 0)) {
    throw new LibraryError('not-eligible');
  }
  if (current !== undefined && current.state === 'verified') {
    throw new LibraryError('not-eligible');
  }
  if (current !== undefined && current.state === 'issued') {
    throw new LibraryError('not-eligible');
  }
  if (slot.attemptCount >= MAX_ATTEMPTS) {
    throw new LibraryError('not-eligible');
  }
  if (slot.pendingIssue !== undefined) {
    throw new LibraryError('conflict');
  }

  const nextAttemptNumber = (slot.attemptCount + 1) as 1 | 2;
  if (nextAttemptNumber === 1) {
    if (current !== undefined) {
      throw new LibraryError('not-eligible');
    }
  } else {
    if (current === undefined) {
      throw new LibraryError('not-eligible');
    }
    if (current.state === 'verified' || current.state === 'quarantined') {
      throw new LibraryError('not-eligible');
    }
    if (current.state !== 'returned' && current.state !== 'retired-unknown') {
      throw new LibraryError('not-eligible');
    }
  }

  return {
    ...slot,
    pendingIssue: {
      attemptNumber: nextAttemptNumber,
      attemptId: input.attemptId,
      executorId: input.executorId,
      permitId: input.permitId,
    },
  };
}

export function acknowledgePermitIssue(
  slot: EffectSlot,
  acknowledgement: 'confirmed' | 'unknown',
): EffectSlot {
  if (slot.pendingIssue === undefined) {
    throw new LibraryError('conflict');
  }
  if (acknowledgement === 'unknown') {
    throw new LibraryError('uncertain');
  }

  const pending = slot.pendingIssue;
  return {
    ...withoutPendingIssue(slot),
    attemptCount: slot.attemptCount + 1,
    attempts: [
      ...slot.attempts,
      {
        attemptNumber: pending.attemptNumber,
        attemptId: pending.attemptId,
        executorId: pending.executorId,
        permitId: pending.permitId,
        state: 'issued',
      },
    ],
  };
}

export function readConfirmedPermit(slot: EffectSlot): Readonly<{
  permitId: UUID;
  executorId: string;
  attemptNumber: 1 | 2;
}> {
  const current = latestAttempt(slot);
  if (current === undefined || current.state !== 'issued') {
    throw new LibraryError('not-eligible');
  }
  return {
    permitId: current.permitId,
    executorId: current.executorId,
    attemptNumber: current.attemptNumber,
  };
}

export function replayEffectPermit(slot: EffectSlot): Readonly<{
  permitId: UUID;
  attemptNumber: 1 | 2;
  replayed: true;
}> {
  assertActiveDisposition(slot);
  const current = latestAttempt(slot);
  if (current === undefined) {
    throw new LibraryError('not-eligible');
  }
  if (current.state === 'verified') {
    throw new LibraryError('not-eligible');
  }
  if (current.state === 'issued') {
    return {
      permitId: current.permitId,
      attemptNumber: current.attemptNumber,
      replayed: true,
    };
  }
  throw new LibraryError('not-eligible');
}

export function authorizeOriginPermit(
  slot: EffectSlot,
  permitId: UUID,
  executorId: string,
): void {
  assertActiveDisposition(slot);
  const current = latestAttempt(slot);
  if (current === undefined || current.state !== 'issued') {
    throw new LibraryError('not-eligible');
  }
  if (current.permitId !== permitId || current.executorId !== executorId) {
    throw new LibraryError('conflict');
  }
}

export function markEffectReturned(slot: EffectSlot, input: ReturnEffectInput): EffectSlot {
  assertBoundedExecutorId(input.executorId);
  assertBoundedOutcomeCode(input.outcomeCode);
  assertActiveDisposition(slot);
  const current = latestAttempt(slot);
  if (current === undefined || current.state !== 'issued') {
    throw new LibraryError('conflict');
  }
  if (current.permitId !== input.permitId || current.executorId !== input.executorId) {
    throw new LibraryError('conflict');
  }

  const attempts = [...slot.attempts];
  const index = attempts.length - 1;
  attempts[index] = {
    ...current,
    state: 'returned',
    outcomeCode: input.outcomeCode,
  };
  return { ...slot, attempts };
}

export function settleEffectVerified(slot: EffectSlot, input: SettleEffectInput): EffectSlot {
  assertActiveDisposition(slot);
  const attempt = findAttempt(slot, input.attemptNumber);
  const current = latestAttempt(slot);
  if (attempt === undefined) {
    throw new LibraryError('conflict');
  }
  if (current === undefined || attempt.attemptNumber !== current.attemptNumber) {
    throw new LibraryError('conflict');
  }
  if (attempt.state === 'retired-unknown' || attempt.state === 'verified') {
    throw new LibraryError('conflict');
  }
  if (attempt.state !== 'returned') {
    throw new LibraryError('conflict');
  }
  if (attempt.permitId !== input.permitId || attempt.executorId !== input.executorId) {
    throw new LibraryError('conflict');
  }

  const attempts = [...slot.attempts];
  const index = attempts.findIndex((entry) => entry.attemptNumber === input.attemptNumber);
  attempts[index] = {
    ...attempt,
    state: 'verified',
    confirmedRef: input.confirmedRef,
  };
  return { ...slot, attempts };
}

export function retireHolderForRecovery(
  slot: EffectSlot,
  input: RetireHolderInput,
  executor: ExecutorContext,
): EffectSlot {
  assertActiveDisposition(slot);
  const current = latestAttempt(slot);
  if (current === undefined || current.state !== 'issued') {
    throw new LibraryError('not-eligible');
  }
  if (current.executorId !== input.priorExecutorId) {
    throw new LibraryError('conflict');
  }
  const stopped = executor.stoppedExecutors.some(
    (entry) =>
      entry.executorId === input.priorExecutorId &&
      entry.exitReceiptId === input.exitReceiptId,
  );
  if (!stopped) {
    throw new LibraryError('not-eligible');
  }

  const attempts = [...slot.attempts];
  const index = attempts.length - 1;
  attempts[index] = {
    ...current,
    state: 'retired-unknown',
  };
  return { ...slot, attempts };
}

export function recoverIssuePermit(
  slot: EffectSlot,
  key: RecoveryKey,
  executor: ExecutorContext,
  input: Omit<IssuePermitInput, 'recoveryKey'>,
): EffectSlot {
  assertRecoveryDigest(slot, key);
  assertRecoveryEligible(slot, executor);
  return issuePermit(slot, { ...input, recoveryKey: key, mode: 'recovery' });
}

export type ExpectedAttempt = Readonly<{
  permitId: UUID;
  attemptNumber: 1 | 2;
  executorId?: string;
}>;

/**
 * Single fencing guard: the exact latest attempt must match the issued permit,
 * attempt number and (when given) executor. Pure; throws conflict and never
 * mutates. Every return/quarantine/settle callback calls this under the
 * receipt-row lock before changing attempt or preparation state.
 */
export function assertCurrentAttempt(slot: EffectSlot, expected: ExpectedAttempt): EffectAttempt {
  const current = latestAttempt(slot);
  if (
    current === undefined ||
    current.permitId !== expected.permitId ||
    current.attemptNumber !== expected.attemptNumber ||
    (expected.executorId !== undefined && current.executorId !== expected.executorId)
  ) {
    throw new LibraryError('conflict');
  }
  return current;
}

export function quarantineEffectSlot(
  slot: EffectSlot,
  expected?: ExpectedAttempt,
): EffectSlot {
  assertActiveDisposition(slot);
  if (expected !== undefined) {
    assertCurrentAttempt(slot, expected);
  }
  const current = latestAttempt(slot);
  if (current === undefined || current.state === 'verified') {
    return {
      ...withoutPendingIssue(slot),
      disposition: 'quarantined',
    };
  }
  const attempts = [...slot.attempts];
  const index = attempts.length - 1;
  attempts[index] = {
    ...current,
    state: 'quarantined',
  };
  return {
    ...withoutPendingIssue(slot),
    disposition: 'quarantined',
    attempts,
  };
}

export function abandonEffectSlot(
  slot: EffectSlot,
  key: RecoveryKey,
): Readonly<{ slot: EffectSlot; held: HeldEffectDisposition }> {
  assertRecoveryDigest(slot, key);
  const next: EffectSlot = {
    ...withoutPendingIssue(slot),
    disposition: 'abandoned',
  };
  return {
    slot: next,
    held: {
      originalItemId: next.originalItemId,
      disposition: 'abandoned',
    },
  };
}