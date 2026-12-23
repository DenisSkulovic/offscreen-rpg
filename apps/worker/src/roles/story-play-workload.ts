// What the Story Play role registers with Temporal and does at start: its Workflows' file, the
// attempt and recovery Activities, and the recovery schedule (WRK-60).
import {
  attemptWorkflowsPath,
  createAttemptActivities,
  createIllustrationActivities,
  createRecoveryActivities,
  ensureRecoverySchedule,
  type AttemptActivities,
  type IllustrationActivities,
  type RecoveryActivities,
  type StoryPlayWorkerServices,
} from '@offscreen/story-play/worker';
import type { Client } from '@temporalio/client';

export interface StoryPlayWorkload {
  readonly workflowsPath: string;
  readonly activities: AttemptActivities &
    RecoveryActivities &
    Partial<IllustrationActivities>;
  readonly start: () => Promise<void>;
}

export function storyPlayWorkload(deps: {
  readonly services: StoryPlayWorkerServices;
  readonly client: Pick<Client, 'schedule'>;
  readonly taskQueue: string;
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
    start: () => ensureRecoverySchedule(deps.client, deps.taskQueue),
  };
}
