import type { PlayerStreamDeps } from '@offscreen/story-play/progress';
import {
  listAttemptEvents,
  readAttemptExpense,
  readDevEvents,
  readPublicationChanges,
  readWorkbench,
  type InspectionConfig,
  openDevStream,
} from '@offscreen/story-play/inspection';

export const DEV_STORY_DEPENDENCIES = Symbol('DEV_STORY_DEPENDENCIES');
export const DEV_OPERATIONS = Symbol('DEV_OPERATIONS');

export const DEV_OPERATION_DEFAULTS = {
  readWorkbench,
  listAttemptEvents,
  readAttemptExpense,
  readPublicationChanges,
  openDevStream,
  readDevEvents,
};
export type DevOperations = typeof DEV_OPERATION_DEFAULTS;

export type DevStoryDependencies = Readonly<{
  inspection: InspectionConfig;
  subscriber?: PlayerStreamDeps['subscriber'] | undefined;
  previewSubscriber?: PlayerStreamDeps['subscriber'] | undefined;
}>;
