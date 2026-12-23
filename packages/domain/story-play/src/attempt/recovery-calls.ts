import type { CallBudgetService } from '@offscreen/model-execution';
import { createStoryTransactionServices } from '@offscreen/stories';

const { stories } = createStoryTransactionServices();

/** SP-115: settles every model call an attempt that ends left open; it sends nothing. */
export async function settleAttemptCalls(
  budget: Pick<CallBudgetService, 'settleOpenCalls'>,
  attempt: {
    readonly attemptId: string;
    readonly storyId: string;
    readonly operationId: string;
    readonly executionRef: string;
  },
): Promise<void> {
  await budget.settleOpenCalls({
    operationId: attempt.operationId,
    execution: attempt.executionRef,
    traceAttributes: {
      'offscreen.story.id': attempt.storyId,
      'offscreen.story.attempt.id': attempt.attemptId,
    },
    scope: {
      id: attempt.storyId,
      lock: async (tx) => {
        await stories.lockRoot(tx, attempt.storyId);
      },
    },
  });
}
