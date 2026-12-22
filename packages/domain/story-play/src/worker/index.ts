// What a Worker registers for the renewed attempt: the Workflow's file and the Activities.
import { join } from 'node:path';

export { createAttemptActivities } from './attempt.activities.js';
export type { AttemptActivities } from './attempt.activities.js';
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
} from '../illustrations/activities.js';
export type { IllustrationActivityDeps } from '../illustrations/activities.js';
export {
  startAttemptWith,
  startIllustrationWith,
  storyAttemptWorkflowId,
} from './start.js';

/** The file the Worker bundles for the Workflow sandbox. */
export const attemptWorkflowsPath = join(__dirname, 'workflows.js');

export { providerRouting, STEP_DEADLINE_MS } from '../compose.js';
export { createPassageWriter } from '../story-play.module.js';
export type { WritePassageService } from '../writing-a-passage/write-passage.service.js';
export { toWriterModels } from '../writing-a-passage/writer-model.rules.js';
