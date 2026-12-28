// What the Story Play role registers with Temporal and does at start: its Workflows' file, the
// attempt and recovery Activities, and the recovery schedule (WRK-60).
import {
  createImageJobActivities,
  type ImageJobActivities,
} from '@offscreen/model-execution/worker';
import {
  attemptWorkflowsPath,
  createAttemptActivities,
  createRecoveryActivities,
  type AttemptActivities,
  type RecoveryActivities,
  type StoryPlayWorkerServices,
  type StoryWorkflowClient,
} from '@offscreen/story-play/worker';

export interface StoryPlayWorkload {
  readonly workflowsPath: string;
  readonly activities: AttemptActivities &
    RecoveryActivities &
    Partial<ImageJobActivities>;
  readonly start: () => Promise<void>;
}

export function createStoryPlayWorkload(deps: {
  readonly services: StoryPlayWorkerServices;
  readonly workflows: Pick<StoryWorkflowClient, 'keepRecoverySchedule'>;
}): StoryPlayWorkload {
  const { imageJobs, recovery } = deps.services;
  return {
    workflowsPath: attemptWorkflowsPath,
    activities: {
      ...createAttemptActivities(deps.services),
      // Registered where illustrations are offered.
      ...(imageJobs && createImageJobActivities(imageJobs)),
      ...createRecoveryActivities(recovery),
    },
    start: () => deps.workflows.keepRecoverySchedule(),
  };
}
