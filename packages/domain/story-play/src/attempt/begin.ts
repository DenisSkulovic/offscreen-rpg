import { eq } from 'drizzle-orm';
import {
  bindExecution,
  financeTransaction,
} from '@offscreen/usage/composition';
import type { StoryPlayConfig } from '../commands/shared.js';
import { storyAttempt } from '../db/tables/progression.js';
import { readAttempt, type AttemptContext } from './context.js';

export type Begun =
  | { readonly kind: 'running'; readonly context: AttemptContext }
  /** The attempt is not for this execution to run: its state decides what happens next. */
  | { readonly kind: 'other'; readonly state: string };

type Tx = Parameters<Parameters<typeof financeTransaction>[1]>[0];
type Fin = Parameters<Parameters<typeof financeTransaction>[1]>[1];

/** Locks the attempt; an `admitted` one is bound and set `running`, the same execution continues. */
async function start(
  config: Pick<StoryPlayConfig, 'clock'>,
  run: { readonly tx: Tx; readonly fin: Fin },
  who: { readonly attemptId: string; readonly executionRef: string },
): Promise<{ readonly state: string | null }> {
  const { tx, fin } = run;
  const { attemptId, executionRef } = who;
  const [locked] = await tx
    .select()
    .from(storyAttempt)
    .where(eq(storyAttempt.id, attemptId))
    .for('update');
  if (locked === undefined) {
    return { state: 'missing' };
  }
  if (locked.state === 'running' && locked.executionRef === executionRef) {
    return { state: null };
  }
  if (locked.state !== 'admitted') {
    return { state: locked.state };
  }
  const bound = await bindExecution(tx, fin, {
    operationId: locked.operationId,
    execution: executionRef,
  });
  if (bound.status !== 'bound') {
    throw new Error(`the operation was not bound: ${bound.status}`);
  }
  await tx
    .update(storyAttempt)
    .set({
      state: 'running',
      executionRef,
      startedAt: config.clock().toISOString(),
      updatedAt: config.clock().toISOString(),
    })
    .where(eq(storyAttempt.id, attemptId));
  return { state: null };
}

/**
 * SP-110: binds the attempt's operation to this execution and sets it `running`, once, in one
 * finance transaction. A redelivery by the same execution finds it running and continues; any
 * other state is returned as it is.
 */
export async function begin(
  config: Pick<StoryPlayConfig, 'db' | 'clock'>,
  attemptId: string,
  executionRef: string,
): Promise<Begun> {
  const result = await financeTransaction(config.db, (tx, fin) =>
    start(config, { tx, fin }, { attemptId, executionRef }),
  );
  if (result.status !== 'committed') {
    throw new Error(`the attempt was not begun: ${result.status}`);
  }
  if (result.value.state !== null) {
    return { kind: 'other', state: result.value.state };
  }
  const row = await readAttempt(config.db, attemptId);
  if (row === undefined) {
    return { kind: 'other', state: 'missing' };
  }
  const { attempt, step, mode } = row;
  if (attempt.startedAt === null) {
    throw new Error('a running attempt has no start time');
  }
  return {
    kind: 'running',
    context: {
      attemptId,
      storyId: step.storyId,
      stepId: step.id,
      kind: step.kind === 'opening' ? 'opening' : 'continuation',
      mode,
      actorId: attempt.actorId,
      operationId: attempt.operationId,
      executionRef,
      startedAt: new Date(attempt.startedAt),
      capMicrousd: attempt.capMicrousd,
    },
  };
}
