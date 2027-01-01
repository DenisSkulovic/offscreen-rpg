// One step of a story as `pnpm dev:load:money` (DEV-75) pays for it. Usage is the built package, as the
// applications run it.
import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import { createUsageServices } from '../../../packages/commerce/usage/dist/src/public/composition.index.js';
import type {
  FinanceLock,
  NamedPayer,
} from '../../../packages/commerce/usage/dist/src/public/composition.index.js';

/** Model calls of one step: with opening, binding and closing, 15 changes of money. */
const CALLS = 4;
const HOUR_MS = 3_600_000;

export const usage = createUsageServices();

/** One change of money in its own transaction. */
export type Change = <T>(
  payer: NamedPayer,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
) => Promise<T>;

/** Who pays in a round. */
export interface Payer {
  readonly userId: string;
  readonly accountId: string;
}

/** The answer of a kind that the step needs; any other ends the measurement. */
export function expectKind<
  R extends { readonly kind: string },
  K extends R['kind'],
>(result: R, kind: K): Extract<R, { readonly kind: K }> {
  if (isKind(result, kind)) {
    return result;
  }
  const named = 'code' in result ? String(result.code) : result.kind;
  throw new Error(`dev: the measurement ends: expected ${kind}, got ${named}`);
}

function isKind<R extends { readonly kind: string }, K extends R['kind']>(
  result: R,
  kind: K,
): result is Extract<R, { readonly kind: K }> {
  return result.kind === kind;
}

/** One step of a story: open, bind, four calls, close. */
export async function takeStep(
  change: Change,
  { userId, accountId }: Payer,
): Promise<void> {
  const execution = 'execution';
  const route = { source: 'llm', provider: 'openrouter', item: 'model' };
  const { operationId } = expectKind(
    await change({ userId }, (tx, fin) =>
      usage.operations.openOperation(tx, fin, {
        taskKey: randomUUID(),
        mode: 'scripted',
        accountId,
        allocations: [{ ...route, maxMicrousd: 1000n }],
        maxAttempts: CALLS,
        deadline: new Date(Date.now() + HOUR_MS),
        actorId: 'actor',
        purpose: 'measurement',
        subjectId: null,
      }),
    ),
    'opened',
  );
  expectKind(
    await change({ operationId }, (tx, fin) =>
      usage.operations.bindExecution(tx, fin, { operationId, execution }),
    ),
    'bound',
  );
  for (let call = 0; call < CALLS; call += 1) {
    await makeCall(change, {
      ...route,
      operationId,
      execution,
      attemptKey: `call-${String(call)}`,
      amountMicrousd: 100n,
    });
  }
  expectKind(
    await change({ operationId }, (tx, fin) =>
      usage.operations.closeOperation(tx, fin, {
        operationId,
        execution,
        outcome: 'delivered',
      }),
    ),
    'closed',
  );
}

/** One model call: reserve, authorize, settle. */
async function makeCall(
  change: Change,
  input: Parameters<typeof usage.attempts.reserveAttempt>[2],
): Promise<void> {
  const { operationId } = input;
  const { attemptId } = expectKind(
    await change({ operationId }, (tx, fin) =>
      usage.attempts.reserveAttempt(tx, fin, input),
    ),
    'reserved',
  );
  expectKind(
    await change({ operationId }, (tx, fin) =>
      usage.attempts.authorizeAttempt(tx, fin, {
        attemptId,
        execution: input.execution,
      }),
    ),
    'authorized',
  );
  expectKind(
    await change({ operationId }, (tx, fin) =>
      usage.settlement.settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: '0.00005', effectId: randomUUID() },
      }),
    ),
    'settled',
  );
}
