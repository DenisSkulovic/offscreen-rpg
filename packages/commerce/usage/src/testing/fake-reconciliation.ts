import type { z } from 'zod';
import {
  decideCorrection,
  decidePostponement,
} from '../decisions/reconciliation.js';
import { claimInput, correctInput, postponeInput } from '../inputs.js';
import { conflict, denied } from '../transaction.js';
import type { HeldAttempt } from './fake-ledger.js';
import { parsed, type FakeRules, type Rules } from './fake-rules.js';

/* Reconciling estimates over the ledger in memory, by the decisions the real operations make. */

const attemptsOf = (rules: FakeRules) =>
  rules.ledger().operations.flatMap((op) => op.attempts);

const attemptOfId = (rules: FakeRules, attemptId: string) =>
  attemptsOf(rules).find((a) => a.attemptId === attemptId);

const dueAt = (attempt: HeldAttempt): number =>
  attempt.reconcileAfter === null
    ? Infinity
    : Date.parse(attempt.reconcileAfter);

function claim(
  rules: FakeRules,
  { provider, limit, claimSeconds }: z.output<typeof claimInput>,
) {
  const now = rules.now().getTime();
  const due = attemptsOf(rules)
    .filter((a) => a.provider === provider && dueAt(a) <= now)
    .sort((a, b) => dueAt(a) - dueAt(b) || (a.attemptId < b.attemptId ? -1 : 1))
    .slice(0, limit);
  const attempts = due.map((attempt) => {
    const { attemptId, effectId, endedAt, amountMicrousd } = attempt;
    if (effectId === null || endedAt === null) {
      throw new Error(
        'a read is due only of an ended attempt with its identity',
      );
    }
    const { source, provider, item, host } = attempt;
    attempt.reconcileAfter = new Date(now + claimSeconds * 1000).toISOString();
    return {
      ...{ attemptId, effectId, source, provider, item, host },
      ...{ amountMicrousd, endedAt },
    };
  });
  return { status: 'claimed', attempts } as const;
}

function correct(
  rules: FakeRules,
  { attemptId, costUsd, measurements }: z.output<typeof correctInput>,
) {
  const attempt = attemptOfId(rules, attemptId);
  if (attempt === undefined) {
    return denied('attempt_missing');
  }
  const decided = decideCorrection(attempt, costUsd);
  if (decided.kind === 'refused') {
    return denied(decided.reason);
  }
  if (decided.kind !== 'corrected') {
    return decided.kind === 'conflict'
      ? conflict
      : ({ status: 'existing' } as const);
  }
  Object.assign(attempt, {
    costUsd: decided.costUsd,
    costMicrousd: decided.costMicrousd,
    costBasis: 'reported',
    reconcileAfter: null,
    measurements: measurements ?? attempt.measurements,
  } satisfies Partial<HeldAttempt>);
  const { costMicrousd, deltaMicrousd } = decided;
  return { status: 'corrected', costMicrousd, deltaMicrousd } as const;
}

function postpone(
  rules: FakeRules,
  { attemptId, otherIdentity }: z.output<typeof postponeInput>,
) {
  const attempt = attemptOfId(rules, attemptId);
  if (attempt === undefined) {
    return denied('attempt_missing');
  }
  const { answer, write } = decidePostponement(attempt, {
    now: rules.now().getTime(),
    otherIdentity: otherIdentity === true,
  });
  if (write) {
    attempt.reconcileAfter =
      answer.status === 'postponed' ? answer.readAfter : null;
  }
  return answer;
}

export const reconciliationRules = (
  rules: FakeRules,
): Rules<
  'claimReconciliations' | 'correctAttempt' | 'postponeReconciliation'
> => ({
  claimReconciliations: parsed(claimInput, (asked) => claim(rules, asked)),
  correctAttempt: parsed(correctInput, (asked) => correct(rules, asked)),
  postponeReconciliation: parsed(postponeInput, (asked) =>
    postpone(rules, asked),
  ),
});
