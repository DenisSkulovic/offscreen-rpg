// What a Worker registers for the renewed attempt: the Workflow's file and the Activities.
import { join } from 'node:path';

export { createAttemptActivities } from './attempt.activities.js';
export type { AttemptActivities } from './attempt.activities.js';
export { createRecoveryActivities } from './recovery.activities.js';
export type { RecoveryActivities } from './recovery.activities.js';
export { createIllustrationActivities } from './illustration.activities.js';
export type { IllustrationActivities } from './illustration.activities.js';
export {
  ensureRecoverySchedule,
  lookupExecutionWith,
  startAttemptWith,
  startIllustrationWith,
  STORY_RECOVERY_SCHEDULE_ID,
  storyAttemptWorkflowId,
} from './story-workflow.client.js';

/** The file the Worker bundles for the Workflow sandbox. */
export const attemptWorkflowsPath = join(__dirname, 'story-play.workflow.js');

export { STEP_DEADLINE_MS } from '../story-play-config.module.js';
export { createStoryPlayWorkerServices } from '../story-play.module.js';
export type { StoryPlayWorkerServices } from '../story-play.module.js';
export {
  providerRouting,
  toWriterModels,
} from '../writing/turn/model-step/writer-model.rules.js';
