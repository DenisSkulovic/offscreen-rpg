// What a Worker registers for the renewed attempt: the Workflow's file and the Activities.
import { join } from 'node:path';

export { createAttemptActivities } from './activities.js';
export type { AttemptActivities, AttemptActivityDeps } from './activities.js';
export {
  createRecoveryActivities,
  ensureRecoverySchedule,
  STORY_RECOVERY_SCHEDULE_ID,
} from './recovery.js';
export type { RecoveryActivities, RecoveryActivityDeps } from './recovery.js';
export { lookupExecutionWith } from './lookup.js';
export {
  createIllustrationActivities,
  type IllustrationActivities,
} from './illustrations.js';
export type { IllustrationActivityDeps } from './illustration-job.js';
export {
  startAttemptWith,
  startIllustrationWith,
  storyAttemptWorkflowId,
  storyIllustrationWorkflowId,
} from './start.js';

/** The file the Worker bundles for the Workflow sandbox. */
export const attemptWorkflowsPath = join(__dirname, 'workflows.js');

export {
  composeAttemptDeps,
  providerRouting,
  STEP_DEADLINE_MS,
} from '../compose.js';
