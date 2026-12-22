import type { z } from 'zod';
import type { ClearanceBlock } from '../clearance.js';
import type { UsageOperations } from '../composition/operations.js';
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
import {
  conflict,
  denied,
  type DenyReason,
  type Refusal,
} from '../transaction.js';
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
 * Usage's operations over the ledger in memory. Each keeps the promises its consumers rely on;
 * `usage-contract` runs the same cases against these and against the real ones.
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

const sameRoutes = (
  held: HeldOperation['allocations'],
  asked: z.output<typeof openInput>['allocations'],
): boolean =>
  held.length === asked.length &&
  asked.every((route) =>
    held.some(
      (allocation) =>
        onRoute(route)(allocation) &&
        allocation.capMicrousd === route.maxMicrousd,
    ),
  );

const sameOpening = (
  held: HeldOperation,
  asked: z.output<typeof openInput>,
): boolean =>
  held.mode === asked.mode &&
  held.accountId === asked.accountId &&
  held.maxAttempts === asked.maxAttempts &&
  Date.parse(held.deadline) === new Date(asked.deadline).getTime() &&
  held.actorId === asked.actorId &&
  held.purpose === asked.purpose &&
  held.storyId === asked.storyId &&
  sameRoutes(held.allocations, asked.allocations);

const sameCall = (
  held: HeldAttempt,
  asked: z.output<typeof reserveInput>,
): boolean =>
  onRoute(held)(asked) && held.amountMicrousd === asked.amountMicrousd;

/** USG-34, USG-58: what holds an operation's result back. */
function blocksOf(op: HeldOperation): ClearanceBlock[] {
  const has = (state: string) => op.attempts.some((a) => a.state === state);
  return [
    ...(has('reserved') ? (['attempt_reserved'] as const) : []),
    ...(has('authorized') ? (['attempt_authorized'] as const) : []),
    ...(op.attempts.some((a) => a.flags.length > 0)
      ? (['flag_unresolved'] as const)
      : []),
  ];
}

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
        return op.execution === execution
          ? { op, attempt }
          : denied('execution_mismatch');
      }
    }
    return denied('attempt_missing');
  };
  /** Why the operation can spend nothing more, if it cannot (USG-17, USG-20, USG-70). */
  const spendingRefusal = (op: HeldOperation): DenyReason | undefined => {
    if (op.closedAt !== null) {
      return 'operation_closed';
    }
    if (Date.parse(op.deadline) <= rules.now().getTime()) {
      return 'operation_expired';
    }
    return rules.ledger().frozen ? 'frozen' : undefined;
  };
  return { operation, owned, spendingRefusal };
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
        const existing = operations.find((op) => op.taskKey === asked.taskKey);
        if (existing !== undefined) {
          return sameOpening(existing, asked)
            ? { status: 'existing', operationId: existing.operationId }
            : conflict;
        }
        if (!accounts.some((a) => a.accountId === asked.accountId)) {
          return denied('payer_missing');
        }
        if (frozen) {
          return denied('frozen');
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
        if (op === undefined) {
          return denied('operation_missing');
        }
        if (op.execution !== null) {
          return op.execution === execution ? { status: 'bound' } : conflict;
        }
        if (op.closedAt !== null) {
          return denied('operation_closed');
        }
        op.execution = execution;
        return { status: 'bound' };
      }),
    closeOperation: (input) =>
      parsed(closeInput, input, ({ operationId, execution, outcome }) => {
        const op = operation(operationId);
        if (op === undefined) {
          return denied('operation_missing');
        }
        if (op.execution !== execution) {
          return denied('execution_mismatch');
        }
        if (op.closedAt !== null) {
          return op.outcome === outcome ? { status: 'closed' } : conflict;
        }
        for (const attempt of op.attempts) {
          if (attempt.state === 'reserved') {
            attempt.state = 'released';
          }
        }
        op.closedAt = rules.now().toISOString();
        op.outcome = outcome;
        return { status: 'closed' };
      }),
    deliverability: (input) =>
      parsed(deliverabilityInput, input, ({ operationId }) => {
        const op = operation(operationId);
        if (op === undefined) {
          return { status: 'absent' };
        }
        const reasons = blocksOf(op);
        if (op.closedAt !== null) {
          return { status: 'closed' };
        }
        return reasons.length === 0
          ? { status: 'clear' }
          : { status: 'blocked', reasons };
      }),
    attemptClearance: (input) =>
      parsed(attemptClearanceInput, input, (asked) => {
        const op = operation(asked.operationId);
        const attempt = op?.attempts.find(
          (a) => a.attemptKey === asked.attemptKey,
        );
        if (attempt === undefined || op?.execution !== asked.binding) {
          return { status: 'absent' };
        }
        const { attemptId, state, amountMicrousd, costMicrousd, effectId } =
          attempt;
        const settled = state === 'settled' ? 'clear' : 'pending';
        return {
          status: attempt.flags.length > 0 ? 'flagged' : settled,
          attemptId,
          state,
          amountMicrousd,
          settlement: costMicrousd === null ? null : { costMicrousd, effectId },
        };
      }),
  };
}

function attemptRules(
  rules: FakeRules,
): Pick<
  Rules,
  'authorizeAttempt' | 'releaseAttempt' | 'reserveAttempt' | 'settleAttempt'
> {
  const { operation, owned, spendingRefusal } = finders(rules);

  type Call = z.output<typeof reserveInput>;
  const verify = (op: HeldOperation | undefined, call: Call) => {
    const held = op?.attempts.find((a) => a.attemptKey === call.attemptKey);
    return held?.state === 'reserved' &&
      op?.execution === call.execution &&
      sameCall(held, call)
      ? ({ status: 'existing', attemptId: held.attemptId } as const)
      : denied('reservation_mismatch');
  };
  const reserve = (op: HeldOperation, call: Call) => {
    const allocation = op.allocations.find(onRoute(call));
    if (allocation === undefined) {
      return denied('route_mismatch');
    }
    const refusal = spendingRefusal(op);
    if (refusal !== undefined) {
      return denied(refusal);
    }
    if (op.attempts.length >= op.maxAttempts) {
      return denied('attempts_exhausted');
    }
    const { capMicrousd, settledMicrousd, reservedMicrousd } = spendingOf(
      op,
      allocation,
    );
    if (
      call.amountMicrousd >
      capMicrousd - settledMicrousd - reservedMicrousd
    ) {
      return denied('envelope_exceeded');
    }
    const { source, provider, item, attemptKey, amountMicrousd, host } = call;
    const attemptId = rules.newId();
    op.attempts.push(
      attemptOf({
        ...{ attemptId, attemptKey, amountMicrousd },
        ...{ source, provider, item, host: host ?? null },
      }),
    );
    return { status: 'reserved', attemptId } as const;
  };

  return {
    reserveAttempt: (input) =>
      parsed(reserveInput, input, (call) => {
        const op = operation(call.operationId);
        if (call.expect === 'existing') {
          return verify(op, call);
        }
        if (op === undefined) {
          return denied('operation_missing');
        }
        if (op.execution !== call.execution) {
          return denied('execution_mismatch');
        }
        const held = op.attempts.find((a) => a.attemptKey === call.attemptKey);
        if (held !== undefined) {
          return sameCall(held, call)
            ? { status: 'existing', attemptId: held.attemptId }
            : conflict;
        }
        return reserve(op, call);
      }),
    authorizeAttempt: (input) =>
      parsed(attemptInput, input, (asked) => {
        const found = owned(asked);
        if ('status' in found) {
          return found;
        }
        if (found.attempt.state !== 'reserved') {
          return { status: 'not_reserved' };
        }
        const refusal = spendingRefusal(found.op);
        if (refusal !== undefined) {
          return denied(refusal);
        }
        found.attempt.state = 'authorized';
        return { status: 'authorized' };
      }),
    releaseAttempt: (input) =>
      parsed(releaseInput, input, (asked) => {
        const found = owned(asked);
        if ('status' in found) {
          return found;
        }
        const { attempt } = found;
        const unsent =
          attempt.state === 'authorized' &&
          asked.notSent === true &&
          !attempt.reported &&
          attempt.effectId === null;
        if (attempt.state !== 'reserved' && !unsent) {
          return { status: 'not_reserved' };
        }
        attempt.state = 'released';
        return { status: 'released' };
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
