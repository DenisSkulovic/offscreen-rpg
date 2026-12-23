// The operation spans this process makes. Loaded before telemetry starts, so it imports nothing.

export const OPERATION_SCOPE = 'offscreen.api.operations';

/** Every operation span name. The Collector keeps a second copy of this list. */
export const OPERATION_NAMES = [
  'auth.verify_session',
  'story.start',
  'story.choose',
  'story.retry',
] as const;
export type OperationName = (typeof OPERATION_NAMES)[number];
