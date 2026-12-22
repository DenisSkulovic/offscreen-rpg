import type { z } from 'zod';
import {
  allocationToReserve,
  decideAuthorization,
  decideRelease,
  replayedReservation,
  verifiedReservation,
  type Reservation,
} from '../decisions/attempts.js';
import { boundTo, payerRefusal } from '../decisions/operations.js';
import { decideEffect, decideSettlement } from '../decisions/settlement.js';
import {
  attemptInput,
  effectInput,
  releaseInput,
  reserveInput,
  settleInput,
} from '../inputs.js';
import type { Settled } from '../settlement.js';
import { denied, type Refusal } from '../transaction.js';
import {
  attemptOf,
  correctHeld,
  onRoute,
  spendingOf,
  type HeldAttempt,
  type HeldOperation,
} from './fake-ledger.js';
import {
  operationOfId,
  parsed,
  type FakeRules,
  type Rules,
} from './fake-rules.js';

/* Provider calls over the ledger in memory, by the decisions the real ones make. */

/** What a spending decision asks of an operation, at the fake's own time. */
const spendingFacts = (rules: FakeRules, op: HeldOperation) => ({
  op: {
    closedAt: op.closedAt,
    expired: Date.parse(op.deadline) <= rules.now().getTime(),
    attemptCount: op.attempts.length,
    maxAttempts: op.maxAttempts,
  },
  // The payer of an operation exists; it may be frozen (USG-70).
  payer: payerRefusal({ exists: true, frozen: rules.ledger().frozen }),
});

function reserve(rules: FakeRules, call: Reservation) {
  const held = operationOfId(rules, call.operationId);
  const used = held?.attempts.find((a) => a.attemptKey === call.attemptKey);
  if (call.expect === 'existing') {
    return verifiedReservation(used, held?.execution, call);
  }
  const op = boundTo(held, call.execution);
  if ('status' in op) {
    return op;
  }
  const replay = replayedReservation(used, call);
  if (replay !== undefined) {
    return replay;
  }
  const { source, provider, item, attemptKey, amountMicrousd } = call;
  const route = op.allocations.find(onRoute(call));
  const allocation = allocationToReserve({
    ...spendingFacts(rules, op),
    allocation: route && spendingOf(op, route),
    amountMicrousd,
  });
  if ('status' in allocation) {
    return allocation;
  }
  const attemptId = rules.newId();
  op.attempts.push(
    attemptOf({
      ...{ attemptId, attemptKey, amountMicrousd },
      ...{ source, provider, item, host: call.host ?? null },
    }),
  );
  return { status: 'reserved', attemptId } as const;
}

/** The attempt and its operation, when `execution` is the operation's (USG-15). */
function ownAttempt(
  rules: FakeRules,
  { attemptId, execution }: z.output<typeof attemptInput>,
): { op: HeldOperation; attempt: HeldAttempt } | Refusal {
  for (const op of rules.ledger().operations) {
    const attempt = op.attempts.find((a) => a.attemptId === attemptId);
    if (attempt !== undefined) {
      const bound = boundTo(op, execution);
      return 'status' in bound ? bound : { op, attempt };
    }
  }
  return denied('attempt_missing');
}

function authorize(rules: FakeRules, asked: z.output<typeof attemptInput>) {
  const found = ownAttempt(rules, asked);
  if ('status' in found) {
    return found;
  }
  const { op, payer } = spendingFacts(rules, found.op);
  const { answer, write } = decideAuthorization(found.attempt, op, payer);
  if (write) {
    found.attempt.state = 'authorized';
  }
  return answer;
}

function release(
  rules: FakeRules,
  { notSent, ...asked }: z.output<typeof releaseInput>,
) {
  const found = ownAttempt(rules, asked);
  if ('status' in found) {
    return found;
  }
  const { answer, write } = decideRelease(found.attempt, notSent === true);
  if (write) {
    found.attempt.state = 'released';
  }
  return answer;
}

/**
 * The attempt, and whether another one of its provider already has the identity named for its
 * effect (USG-26).
 */
function reportedOn(
  rules: FakeRules,
  attemptId: string,
  effectId: string | null,
): { attempt: HeldAttempt; effectClaimed: boolean } | undefined {
  const attempts = rules.ledger().operations.flatMap((op) => op.attempts);
  const attempt = attempts.find((a) => a.attemptId === attemptId);
  return (
    attempt && {
      attempt,
      effectClaimed:
        effectId !== null &&
        attempts.some(
          (other) =>
            other !== attempt &&
            other.provider === attempt.provider &&
            other.effectId === effectId,
        ),
    }
  );
}

function recordEffect(
  rules: FakeRules,
  { attemptId, effectId }: z.output<typeof effectInput>,
) {
  const found = reportedOn(rules, attemptId, effectId);
  if (found === undefined) {
    return denied('attempt_missing');
  }
  const { answer, write } = decideEffect(found.attempt, found.effectClaimed);
  if (write) {
    found.attempt.effectId = effectId;
  }
  return answer;
}

/** Keeps in memory what `decideSettlement` says a cost does to an attempt. */
function settle(
  rules: FakeRules,
  { attemptId, outcome }: z.output<typeof settleInput>,
): Settled | Refusal {
  const found = reportedOn(rules, attemptId, outcome.effectId);
  if (found === undefined) {
    return denied('attempt_missing');
  }
  const { attempt } = found;
  const now = rules.now().toISOString();
  const decided = decideSettlement(attempt, outcome, found.effectClaimed);
  if (decided.kind === 'refused') {
    return denied(decided.reason);
  }
  if (decided.kind === 'corrected') {
    attempt.effectId = decided.effectId;
    correctHeld(attempt, decided, decided.outcome.measurements);
  } else if (decided.kind === 'booked') {
    const { effectId, costUsd, costMicrousd, costBasis } = decided;
    Object.assign(attempt, {
      state: 'settled',
      settledBy: 'runtime',
      measurements: decided.outcome.measurements ?? null,
      ...{ effectId, costUsd, costMicrousd, costBasis, endedAt: now },
      reconcileAfter: decided.readAgain ? now : null,
    } satisfies Partial<HeldAttempt>);
  } else if (decided.learnedEffectId !== null) {
    attempt.effectId = decided.learnedEffectId;
    attempt.reconcileAfter = now;
  }
  return { status: 'settled', warnings: decided.warnings };
}

export const attemptRules = (
  rules: FakeRules,
): Rules<
  | 'authorizeAttempt'
  | 'recordEffect'
  | 'releaseAttempt'
  | 'reserveAttempt'
  | 'settleAttempt'
> => ({
  reserveAttempt: parsed(reserveInput, (call) => reserve(rules, call)),
  authorizeAttempt: parsed(attemptInput, (asked) => authorize(rules, asked)),
  releaseAttempt: parsed(releaseInput, (asked) => release(rules, asked)),
  recordEffect: parsed(effectInput, (asked) => recordEffect(rules, asked)),
  settleAttempt: parsed(settleInput, (asked) => settle(rules, asked)),
});
