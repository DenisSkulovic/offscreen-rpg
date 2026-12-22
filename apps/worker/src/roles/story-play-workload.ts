// What the Story Play role registers with Temporal and does at start: its Workflows' file, the
// attempt and recovery Activities, and the recovery schedule (WRK-60).
import {
  attemptWorkflowsPath,
  createAttemptActivities,
  createIllustrationActivities,
  createRecoveryActivities,
  ensureRecoverySchedule,
  lookupExecutionWith,
  type AttemptActivities,
  type IllustrationActivities,
  type AttemptActivityDeps,
  type RecoveryActivities,
} from '@offscreen/story-play/worker';
import type { Client } from '@temporalio/client';

export interface StoryPlayWorkload {
  readonly workflowsPath: string;
  readonly activities: AttemptActivities &
    RecoveryActivities &
    Partial<IllustrationActivities>;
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
      ...illustrationActivities(deps.config),
      ...createRecoveryActivities({
        config: deps.config,
        lookupExecution: lookupExecutionWith(deps.client),
      }),
    },
    start: () => ensureRecoverySchedule(deps.client, deps.taskQueue),
  };
}

/** Registered where illustrations are offered, with the notice the attempt path uses. */
function illustrationActivities(config: AttemptActivityDeps['config']) {
  const { illustrations } = config;
  return illustrations
    ? createIllustrationActivities({
        db: config.db,
        usage: config.usage,
        illustrations,
        clock: config.clock,
        notify: (storyId) => config.notify(storyId),
      })
    : {};
}
