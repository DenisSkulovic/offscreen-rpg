import { IMAGE_JOB_LIFETIME_MS } from '@offscreen/model-execution';
import { ATTEMPT_RUN_TIMEOUT_MS } from '../writing/recovery/recovery.rules.js';

/** The longest execution that holds payloads: an attempt's or an illustration's (WRK-68, WRK-69). */
export const LONGEST_STORY_EXECUTION_MS = Math.max(
  ATTEMPT_RUN_TIMEOUT_MS,
  IMAGE_JOB_LIFETIME_MS,
);

/** The id of an attempt's Workflow: one per attempt. */
export const storyAttemptWorkflowId = (attemptId: string): string =>
  `story-attempt-${attemptId}`;
