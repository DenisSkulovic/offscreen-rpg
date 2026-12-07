import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import {
  listAttemptEvents,
  readDevEvents,
  readWorkbench,
  type InspectionConfig,
} from '@offscreen/story-play/inspection';
import {
  openDevStream,
  PlayerStreamLimitError,
  type PlayerStreamDeps,
} from '@offscreen/story-play/progress';
import { AuthorityDenied } from '@offscreen/stories';
import { RefusalError } from '../../http/refusal-codes.js';

export const DEV_SURFACE = Symbol('DEV_SURFACE');
export const DEV_OPERATIONS = Symbol('DEV_OPERATIONS');

export const DEV_OPERATION_DEFAULTS = {
  readWorkbench,
  listAttemptEvents,
  openDevStream,
  readDevEvents,
};
export type DevOperations = typeof DEV_OPERATION_DEFAULTS;

export type DevSurface = Readonly<{
  inspection: InspectionConfig;
  subscriber?: PlayerStreamDeps['subscriber'] | undefined;
  previewSubscriber?: PlayerStreamDeps['subscriber'] | undefined;
}>;

export const PRIVATE_NO_STORE = 'private, no-store';

/** Ties the audit rows of one request together; it carries nothing from the client. */
export const requestCorrelation = (): string => randomUUID();

/**
 * Every failure of a dev read is the one concealed 404: denied, foreign, missing, an
 * unwritable audit row and an unexpected error are indistinguishable. Only the stream cap
 * keeps its own status, which says nothing about any story.
 */
export async function concealed<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof PlayerStreamLimitError) throw error;
    // Nothing from the error is logged.
    if (!(error instanceof AuthorityDenied))
      new Logger('DevStories').warn('dev read failed');
    throw new RefusalError('not_available');
  }
}
