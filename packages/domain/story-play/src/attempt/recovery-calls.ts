import { settleOpenCalls } from '@offscreen/model-execution';
import { lockStoryRoot } from '@offscreen/stories';
import type { StoryPlayConfig } from '../commands/shared.js';

/** SP-45, SP-115: settles every model call an attempt that ends left open; it sends nothing. */
export async function settleAttemptCalls(
  config: Pick<StoryPlayConfig, 'db' | 'usage'>,
  attempt: {
    readonly attemptId: string;
    readonly storyId: string;
    readonly operationId: string;
    readonly executionRef: string;
  },
): Promise<void> {
  await settleOpenCalls(config.db, {
    usage: config.usage,
    operationId: attempt.operationId,
    execution: attempt.executionRef,
    traceAttributes: {
      'offscreen.story.id': attempt.storyId,
      'offscreen.story.attempt.id': attempt.attemptId,
    },
    scope: {
      id: attempt.storyId,
      lock: async (tx) => {
        await lockStoryRoot(tx, attempt.storyId);
      },
    },
  });
}
