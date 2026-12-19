// What the Story Play role registers with Temporal and does at start: its Workflows' file, the
// attempt and recovery Activities, and the recovery schedule (WRK-60).
import {
  attemptWorkflowsPath,
  createAttemptActivities,
  createRecoveryActivities,
  ensureRecoverySchedule,
  lookupExecutionWith,
  type AttemptActivities,
  type AttemptActivityDeps,
  type RecoveryActivities,
} from '@offscreen/story-play/worker';
import type { Client } from '@temporalio/client';

export interface StoryPlayWorkload {
  readonly workflowsPath: string;
  readonly activities: AttemptActivities & RecoveryActivities;
  readonly start: () => Promise<void>;
}

export function storyPlayWorkload(
  deps: AttemptActivityDeps & {
    readonly client: Pick<Client, 'schedule' | 'workflow'>;
    readonly taskQueue: string;
  },
): StoryPlayWorkload {
  return {
    workflowsPath: attemptWorkflowsPath,
    activities: {
      ...createAttemptActivities({
        config: deps.config,
        depsFor: deps.depsFor,
      }),
      ...createRecoveryActivities({
        config: deps.config,
        lookupExecution: lookupExecutionWith(deps.client),
      }),
    },
    start: () => ensureRecoverySchedule(deps.client, deps.taskQueue),
  };
}
