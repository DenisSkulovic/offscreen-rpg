// What the Story Play role registers with Temporal and does at start: its Workflows' file, the
// attempt and recovery Activities, and the recovery schedule (WRK-60).
import {
  attemptWorkflowsPath,
  createAttemptActivities,
  createIllustrationActivities,
  createRecoveryActivities,
  type AttemptActivities,
  type IllustrationActivities,
  type RecoveryActivities,
  type StoryPlayWorkerServices,
  type StoryWorkflowClient,
} from '@offscreen/story-play/worker';

export interface StoryPlayWorkload {
  readonly workflowsPath: string;
  readonly activities: AttemptActivities &
    RecoveryActivities &
    Partial<IllustrationActivities>;
  readonly start: () => Promise<void>;
}

export function createStoryPlayWorkload(deps: {
  readonly services: StoryPlayWorkerServices;
  readonly workflows: Pick<StoryWorkflowClient, 'keepRecoverySchedule'>;
}): StoryPlayWorkload {
  const { imageJobs, writePassage, recovery } = deps.services;
  return {
    workflowsPath: attemptWorkflowsPath,
    activities: {
      ...createAttemptActivities(writePassage),
      // Registered where illustrations are offered.
      ...(imageJobs && createIllustrationActivities(imageJobs)),
      ...createRecoveryActivities(recovery),
    },
    start: () => deps.workflows.keepRecoverySchedule(),
  };
}
