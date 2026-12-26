// What a Worker registers for the renewed attempt: the Workflow's file and the Activities.
import { join } from 'node:path';

export { createAttemptActivities } from './attempt.activities.js';
export type { AttemptActivities } from './attempt.activities.js';
export { createRecoveryActivities } from './recovery.activities.js';
export type { RecoveryActivities } from './recovery.activities.js';
export { createIllustrationActivities } from './illustration.activities.js';
export type { IllustrationActivities } from './illustration.activities.js';
export {
  STORY_RECOVERY_SCHEDULE_ID,
  StoryWorkflowClient,
} from './story-workflow.client.js';
export {
  LONGEST_STORY_EXECUTION_MS,
  storyAttemptWorkflowId,
} from './story-workflow.rules.js';

/** The file the Worker bundles for the Workflow sandbox. */
export const attemptWorkflowsPath = join(
  import.meta.dirname,
  'story-play.workflow.js',
);

export { toNoticeChannel } from '../watching/progress/notice.rules.js';
export { STEP_DEADLINE_MS } from '../story-play-config.module.js';
export { LONGEST_STEP_TRY_MS } from '../writing/recovery/recovery.rules.js';
export { createStoryPlayWorkerServices } from '../story-play-worker.module.js';
export type { StoryPlayWorkerServices } from '../story-play-worker.module.js';
export {
  providerRouting,
  toWriterModels,
} from '../writing/turn/model-step/writer-model.rules.js';
