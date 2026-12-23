/** The id of an attempt's Workflow: one per attempt. */
export const storyAttemptWorkflowId = (attemptId: string): string =>
  `story-attempt-${attemptId}`;
