import type { z } from 'zod';
import type { UsageOperations } from '../composition/operations.js';
import { replayedOpening, type Opening } from '../decisions/admission.js';
import {
  decideAttemptClearance,
  decideDeliverability,
} from '../decisions/clearance.js';
import {
  decideBinding,
  decideClosing,
  payerRefusal,
} from '../decisions/operations.js';
import {
  attemptClearanceInput,
  bindInput,
  closeInput,
  deliverabilityInput,
  openInput,
  userInput,
} from '../inputs.js';
import { denied } from '../transaction.js';
import { attemptRules } from './fake-attempts.js';
import { operationOf, viewOf } from './fake-ledger.js';
import {
  operationOfId,
  parsed,
  type FakeRules,
  type Rules,
} from './fake-rules.js';
import { reconciliationRules } from './fake-reconciliation.js';

/*
 * Usage's operations over the ledger in memory. Each finds what it needs, asks the decision the
 * real operation asks (`../decisions`) and keeps the change; `usage-contract` runs the same cases
 * against these and against the real ones.
 */

function lockPayer({ ledger }: FakeRules, userId: string) {
  const account = ledger().accounts.find((a) => a.userId === userId);
  return account === undefined
    ? denied('payer_missing')
    : ({ status: 'payer', accountId: account.accountId } as const);
}

function open({ ledger, now, newId }: FakeRules, asked: Opening) {
  const { operations, accounts, frozen } = ledger();
  const { allocations, capMicrousd: _cap, ...facts } = asked;
  const deadline = new Date(asked.deadline).toISOString();
  const held = operations.find((op) => op.taskKey === asked.taskKey);
  const replay = replayedOpening(
    held && {
      ...held,
      sameDeadline: Date.parse(held.deadline) === Date.parse(deadline),
    },
    asked,
  );
  if (replay !== undefined) {
    return replay;
  }
  const refusal = payerRefusal({
    exists: accounts.some((a) => a.accountId === asked.accountId),
    frozen,
  });
  if (refusal !== undefined) {
    return denied(refusal);
  }
  const operationId = newId();
  operations.push(
    operationOf({
      ...{ ...facts, operationId, deadline, openedAt: now().toISOString() },
      allocations: allocations.map(({ maxMicrousd, ...route }) => ({
        ...route,
        capMicrousd: maxMicrousd,
      })),
    }),
  );
  return { status: 'opened', operationId } as const;
}

function read(
  { ledger }: FakeRules,
  by: Parameters<UsageOperations['readOperation']>[1],
) {
  const op = ledger().operations.find((held) =>
    'operationId' in by
      ? held.operationId === by.operationId
      : held.taskKey === by.taskKey,
  );
  return op && viewOf(op);
}

function bind(
  rules: FakeRules,
  { operationId, execution }: z.output<typeof bindInput>,
) {
  const op = operationOfId(rules, operationId);
  const { answer, write } = decideBinding(op, execution);
  if (op !== undefined && write) {
    op.execution = execution;
  }
  return answer;
}

function close(
  rules: FakeRules,
  { operationId, execution, outcome }: z.output<typeof closeInput>,
) {
  const op = operationOfId(rules, operationId);
  const { answer, write } = decideClosing(op, { execution, outcome });
  if (op !== undefined && write) {
    for (const attempt of op.attempts) {
      if (attempt.state === 'reserved') {
        attempt.state = 'released';
      }
    }
    op.closedAt = rules.now().toISOString();
    op.outcome = outcome;
  }
  return answer;
}

function deliverability(
  rules: FakeRules,
  { operationId }: z.output<typeof deliverabilityInput>,
) {
  const op = operationOfId(rules, operationId);
  return decideDeliverability(
    op && {
      closed: op.closedAt !== null,
      states: op.attempts.map((a) => a.state),
      flagged: op.attempts.some((a) => a.flags.length > 0),
    },
  );
}

function attemptClearance(
  rules: FakeRules,
  asked: z.output<typeof attemptClearanceInput>,
) {
  const op = operationOfId(rules, asked.operationId);
  const attempt =
    op?.execution === asked.binding
      ? op.attempts.find((a) => a.attemptKey === asked.attemptKey)
      : undefined;
  return decideAttemptClearance(attempt, (attempt?.flags.length ?? 0) > 0);
}

export const fakeRules = (rules: FakeRules): Rules => ({
  lockPayer: parsed(userInput, (userId) => lockPayer(rules, userId)),
  openOperation: parsed(openInput, (asked) => open(rules, asked)),
  readOperation: (by) => read(rules, by),
  bindExecution: parsed(bindInput, (asked) => bind(rules, asked)),
  closeOperation: parsed(closeInput, (asked) => close(rules, asked)),
  deliverability: parsed(deliverabilityInput, (asked) =>
    deliverability(rules, asked),
  ),
  attemptClearance: parsed(attemptClearanceInput, (asked) =>
    attemptClearance(rules, asked),
  ),
  ...attemptRules(rules),
  ...reconciliationRules(rules),
});
