/**
 * Fixed local profile of the story-execution fixture Worker (CONSTRUCTION 5.1, 7.2).
 * Constants only: this is a distinct local profile, never registered by the default entrypoints,
 * with no selector, switch or caller-supplied route.
 */
import {
  FIXTURE_QUEUE,
  FIXTURE_WORKFLOW_TYPE,
} from '@offscreen/story-execution/contracts';
import { ACTIVITY_IDS } from './activity-contract.js';

export { FIXTURE_QUEUE, FIXTURE_WORKFLOW_TYPE };

export const PROFILE = Object.freeze({
  taskQueue: FIXTURE_QUEUE,
  workflowType: FIXTURE_WORKFLOW_TYPE,
  maxConcurrentActivityTaskExecutions: 2,
  maxConcurrentWorkflowTaskExecutions: 1,
  maxCachedWorkflows: 4,
  activityIds: ACTIVITY_IDS,
} as const);
