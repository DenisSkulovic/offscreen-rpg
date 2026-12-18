// What a Worker registers for the renewed attempt: the Workflow's file and the Activities.
import { join } from 'node:path';

export { createAttemptActivities } from './activities.js';
export type { AttemptActivities, AttemptActivityDeps } from './activities.js';
export { startAttemptWith, storyAttemptWorkflowId } from './start.js';

/** The file the Worker bundles for the Workflow sandbox. */
export const attemptWorkflowsPath = join(__dirname, 'workflows.js');
