import { proxyActivities } from '@temporalio/workflow';
import type { StoryPlayActivities } from '../activities/types.js';

// A pass mutates, so it is never retried; the next scheduled run is the retry.
const { reconcile } = proxyActivities<StoryPlayActivities>({
  startToCloseTimeout: '5 minutes',
  retry: { maximumAttempts: 1 },
});

export async function reconcileWorkflow(): Promise<void> {
  await reconcile();
}
