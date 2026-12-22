import type { z } from 'zod';
import type { UsageOperations } from '../composition/operations.js';
import { replayedOpening } from '../decisions/admission.js';
import {
  allocationToReserve,
  decideAuthorization,
  decideRelease,
  replayedReservation,
  verifiedReservation,
} from '../decisions/attempts.js';
import {
  decideAttemptClearance,
  decideDeliverability,
  type OpenWork,
} from '../decisions/clearance.js';
import {
  boundTo,
  decideBinding,
  decideClosing,
  payerRefusal,
} from '../decisions/operations.js';
import {
  attemptClearanceInput,
  attemptInput,
  bindInput,
  closeInput,
  deliverabilityInput,
  openInput,
  releaseInput,
  reserveInput,
  settleInput,
  userInput,
} from '../inputs.js';
import { denied, type Refusal } from '../transaction.js';
import {
  attemptOf,
  onRoute,
  operationOf,
  spendingOf,
  viewOf,
  type HeldAttempt,
  type HeldOperation,
  type Ledger,
} from './fake-ledger.js';
import { settleHeld } from './fake-settlement.js';
import type { UsageAnswers, UsageInputs } from './told-answers.js';

/*
 * Usage's operations over the ledger in memory: each finds what it needs, asks the decision the real
 * operation asks (`../decisions`) and keeps the change; `usage-contract` runs the same cases against these and against the real ones.
 */

export interface FakeRules {
  readonly ledger: () => Ledger;
  readonly now: () => Date;
  readonly newId: () => string;
}

/** Runs `then` on a parsed input; one out of bounds is refused (USG-46). */
const parsed = <S extends z.ZodType, R>(
  schema: S,
  input: unknown,
  then: (value: z.output<S>) => R,
): R | Refusal => {
  const result = schema.safeParse(input);
  return result.success ? then(result.data) : denied('invalid_input');
};

/** USG-34, USG-58: what an operation still has open. */
const openWorkOf = (op: HeldOperation | undefined): OpenWork | undefined =>
  op && {
    closed: op.closedAt !== null,
    states: op.attempts.map((a) => a.state),
    flagged: op.attempts.some((a) => a.flags.length > 0),
  };

/** The operation as a spending decision sees it at the fake's own time. */
const spending = (op: HeldOperation, now: Date) => ({
  closedAt: op.closedAt,
  expired: Date.parse(op.deadline) <= now.getTime(),
  attemptCount: op.attempts.length,
  maxAttempts: op.maxAttempts,
});

function finders(rules: FakeRules) {
  const operation = (id: string) =>
    rules.ledger().operations.find((op) => op.operationId === id);
  /** The attempt and its operation, when `execution` is the operation's (USG-15). */
  const owned = ({
    attemptId,
    execution,
  }: {
    readonly attemptId: string;
    readonly execution: string;
  }): { op: HeldOperation; attempt: HeldAttempt } | Refusal => {
    for (const op of rules.ledger().operations) {
      const attempt = op.attempts.find((a) => a.attemptId === attemptId);
      if (attempt !== undefined) {
        const bound = boundTo(op, execution);
        return 'status' in bound ? bound : { op, attempt };
      }
    }
    return denied('attempt_missing');
  };
  /** A payer of an operation exists; it may be frozen (USG-70). */
  const payer = () =>
    payerRefusal({ exists: true, frozen: rules.ledger().frozen });
  return { operation, owned, payer };
}

type Rule<K extends keyof UsageInputs & keyof UsageAnswers> = (
  input: UsageInputs[K],
) => UsageAnswers[K];
type Rules = {
  readonly [K in Exclude<keyof UsageOperations, 'financeTransaction'>]: Rule<K>;
};

function openingRules(
  rules: FakeRules,
): Pick<Rules, 'lockPayer' | 'openOperation' | 'readOperation'> {
  const { ledger, now, newId } = rules;
  return {
    lockPayer: (input) =>
      parsed(userInput, input, (userId) => {
        const account = ledger().accounts.find((a) => a.userId === userId);
        return account === undefined
          ? denied('payer_missing')
          : { status: 'payer', accountId: account.accountId };
      }),
    openOperation: (input) =>
      parsed(openInput, input, (asked) => {
        const { operations, accounts, frozen } = ledger();
        const held = operations.find((op) => op.taskKey === asked.taskKey);
        const replay = replayedOpening(
          held && {
            ...held,
            sameDeadline:
              Date.parse(held.deadline) === new Date(asked.deadline).getTime(),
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
        const { allocations, capMicrousd: _cap, ...facts } = asked;
        const operationId = newId();
        operations.push(
          operationOf({
            ...facts,
            operationId,
            deadline: new Date(asked.deadline).toISOString(),
            openedAt: now().toISOString(),
            allocations: allocations.map(({ maxMicrousd, ...route }) => ({
              ...route,
              capMicrousd: maxMicrousd,
            })),
          }),
        );
        return { status: 'opened', operationId };
      }),
    readOperation: (by) => {
      const op = ledger().operations.find((held) =>
        'operationId' in by
          ? held.operationId === by.operationId
          : held.taskKey === by.taskKey,
      );
      return op && viewOf(op);
    },
  };
}

function operationRules(
  rules: FakeRules,
): Pick<
  Rules,
  'attemptClearance' | 'bindExecution' | 'closeOperation' | 'deliverability'
> {
  const { operation } = finders(rules);
  return {
    bindExecution: (input) =>
      parsed(bindInput, input, ({ operationId, execution }) => {
        const op = operation(operationId);
        const { answer, write } = decideBinding(op, execution);
        if (op !== undefined && write) {
          op.execution = execution;
        }
        return answer;
      }),
    closeOperation: (input) =>
      parsed(closeInput, input, ({ operationId, execution, outcome }) => {
        const op = operation(operationId);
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
      }),
    deliverability: (input) =>
      parsed(deliverabilityInput, input, ({ operationId }) =>
        decideDeliverability(openWorkOf(operation(operationId))),
      ),
    attemptClearance: (input) =>
      parsed(attemptClearanceInput, input, (asked) => {
        const op = operation(asked.operationId);
        const attempt =
          op?.execution === asked.binding
            ? op.attempts.find((a) => a.attemptKey === asked.attemptKey)
            : undefined;
        return decideAttemptClearance(
          attempt,
          attempt !== undefined && attempt.flags.length > 0,
        );
      }),
  };
}

function attemptRules(
  rules: FakeRules,
): Pick<
  Rules,
  'authorizeAttempt' | 'releaseAttempt' | 'reserveAttempt' | 'settleAttempt'
> {
  const { operation, owned, payer } = finders(rules);
  return {
    reserveAttempt: (input) =>
      parsed(reserveInput, input, (call) => {
        const held = operation(call.operationId);
        const used = held?.attempts.find(
          (a) => a.attemptKey === call.attemptKey,
        );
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
        const allocation = op.allocations.find(onRoute(call));
        const reservable = allocationToReserve({
          op: spending(op, rules.now()),
          allocation: allocation && spendingOf(op, allocation),
          payer: payer(),
          amountMicrousd: call.amountMicrousd,
        });
        if ('status' in reservable) {
          return reservable;
        }
        const { source, provider, item, attemptKey, amountMicrousd } = call;
        const attemptId = rules.newId();
        op.attempts.push(
          attemptOf({
            ...{ attemptId, attemptKey, amountMicrousd },
            ...{ source, provider, item, host: call.host ?? null },
          }),
        );
        return { status: 'reserved', attemptId };
      }),
    authorizeAttempt: (input) =>
      parsed(attemptInput, input, (asked) => {
        const found = owned(asked);
        if ('status' in found) {
          return found;
        }
        const { answer, write } = decideAuthorization(
          found.attempt,
          spending(found.op, rules.now()),
          payer(),
        );
        if (write) {
          found.attempt.state = 'authorized';
        }
        return answer;
      }),
    releaseAttempt: (input) =>
      parsed(releaseInput, input, (asked) => {
        const found = owned(asked);
        if ('status' in found) {
          return found;
        }
        const { answer, write } = decideRelease(found.attempt, {
          notSent: asked.notSent === true,
          reported: found.attempt.reported,
        });
        if (write) {
          found.attempt.state = 'released';
        }
        return answer;
      }),
    settleAttempt: (input) =>
      parsed(settleInput, input, ({ attemptId, outcome }) => {
        const all = rules.ledger().operations.flatMap((op) => op.attempts);
        const attempt = all.find((a) => a.attemptId === attemptId);
        if (attempt === undefined) {
          return denied('attempt_missing');
        }
        const effectId = outcome.effectId ?? null;
        const claimed =
          effectId !== null &&
          all.some(
            (other) =>
              other !== attempt &&
              other.provider === attempt.provider &&
              other.effectId === effectId,
          );
        return settleHeld(attempt, outcome, claimed);
      }),
  };
}

export const fakeRules = (rules: FakeRules): Rules => ({
  ...openingRules(rules),
  ...operationRules(rules),
  ...attemptRules(rules),
});
