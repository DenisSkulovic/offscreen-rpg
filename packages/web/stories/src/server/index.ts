import 'server-only';

import {
  storyPageSchema,
  type StoryPage,
} from '@offscreen/story-play/renewal/schemas';
import { requestJson } from '@offscreen/web-http/server';
import { storyListPath } from '../paths';
import { problemSchema } from '../wire';

export interface StoriesLoaderInput {
  /** The internal API origin, resolved by the app. */
  apiOrigin: string;
  /** The incoming request's cookie header. */
  cookie: string;
  ownerTag: string;
}

export function fetchStoryPage(input: StoriesLoaderInput): Promise<StoryPage> {
  return requestJson({
    origin: input.apiOrigin,
    cookie: input.cookie,
    path: storyListPath(),
    ownerTag: input.ownerTag,
    schema: storyPageSchema,
    problemSchema,
  });
}

/**
 * `undefined` means this read failed, never that there is nothing: the screen then reads again
 * in the browser, where a lost or changed session is handled.
 */
export function loadFirstStoryPage(
  input: StoriesLoaderInput,
): Promise<StoryPage | undefined> {
  return fetchStoryPage(input).catch(() => undefined);
}
