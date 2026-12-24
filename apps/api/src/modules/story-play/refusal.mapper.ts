import type { Refusal, StoryPlay } from '@offscreen/story-play';
import { RefusalError } from '../../http/problems/refusal.errors.js';

const isRefusal = (value: unknown): value is Refusal =>
  typeof value === 'object' && value !== null && 'refused' in value;

/** Story Play, or the refusal every story route answers without it (API-31). */
export function requireStoryPlay(storyPlay: StoryPlay | undefined): StoryPlay {
  if (storyPlay === undefined) {
    throw new RefusalError('unavailable');
  }
  return storyPlay;
}

/** The method's success value, or the refusal the error filter renders through the table. */
export function served<T>(result: T | Refusal): T {
  if (!isRefusal(result)) {
    return result;
  }
  if (result.refused === 'maximum_changed') {
    throw new RefusalError(result.refused, { maximum: result.maximum });
  }
  // Story Play's own name for what every route answers as `invalid_request` (API-41).
  throw new RefusalError(
    result.refused === 'invalid_input' ? 'invalid_request' : result.refused,
  );
}
