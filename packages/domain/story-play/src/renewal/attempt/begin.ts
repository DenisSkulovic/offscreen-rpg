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
  const result = await financeTransaction(config.db, async (tx, fin) => {
    const [locked] = await tx
      .select()
      .from(storyAttempt)
      .where(eq(storyAttempt.id, attemptId))
      .for('update');
    if (locked === undefined) {
      return { kind: 'other', state: 'missing' } as const;
    }
    if (locked.state === 'admitted') {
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
          updatedAt: config.clock().toISOString(),
        })
        .where(eq(storyAttempt.id, attemptId));
      return { kind: 'started' } as const;
    }
    return locked.state === 'running' && locked.executionRef === executionRef
      ? ({ kind: 'started' } as const)
      : ({ kind: 'other', state: locked.state } as const);
  });
  if (result.status !== 'committed') {
    throw new Error(`the attempt was not begun: ${result.status}`);
  }
  if (result.value.kind === 'other') {
    return result.value;
  }
  const row = await readAttempt(config.db, attemptId);
  if (row === undefined) {
    return { kind: 'other', state: 'missing' };
  }
  const { attempt, step, mode } = row;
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
      startDeadline: new Date(attempt.startDeadline),
      capMicrousd: attempt.capMicrousd,
    },
  };
}
