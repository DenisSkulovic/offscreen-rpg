// The Temporal Search Attributes an operator filters attempt executions by. They are stored
// unencrypted, so they hold ids and fixed words only. The namespace must register all four
// before an attempt is started (locally: `scripts/dev-actions.sh`).
//
// A Workflow imports this file, so it imports nothing.
const keyword = (name: string) => ({ name, type: 'KEYWORD' as const });

export const STORY_ID = keyword('OffscreenStoryId');
export const ATTEMPT_ID = keyword('OffscreenAttemptId');
export const PURPOSE = keyword('OffscreenPurpose');
export const OUTCOME = keyword('OffscreenOutcome');

export const ATTEMPT_SEARCH_ATTRIBUTES = [
  STORY_ID,
  ATTEMPT_ID,
  PURPOSE,
  OUTCOME,
];

/**
 * What the execution last learned about its attempt. It is written once at the end and never
 * updated afterwards, so a hold the reconciler later resolves still reads `held`. A closed
 * execution that still reads `running` ended without recording an outcome.
 */
export type AttemptOutcome =
  | 'running'
  | 'published'
  | 'held'
  | 'failed'
  | 'refused'
  | 'cancelled'
  | 'unknown';
