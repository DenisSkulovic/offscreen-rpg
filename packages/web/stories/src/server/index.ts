import 'server-only';

import type { HomeView, StoryPage } from '@offscreen/story-play/schemas';
import { fetchHome, fetchStoryPage, type StoriesRequest } from '../queries';

const REQUEST_TIMEOUT_MS = 10_000;

export type StoriesLoaderInput = {
  /** The internal API origin, resolved by the app. */
  apiOrigin: string;
  /** The incoming request's cookie header. */
  cookie: string;
  ownerTag: string;
};

/**
 * `undefined` means this read failed, never that there is nothing: the screen then reads again
 * in the browser, where a lost or changed session is handled.
 */
async function load<T>(
  { apiOrigin, cookie, ownerTag }: StoriesLoaderInput,
  read: (request: StoriesRequest) => Promise<T>,
): Promise<T | undefined> {
  try {
    return await read({
      origin: apiOrigin,
      cookie,
      ownerTag,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    return undefined;
  }
}

export function loadHome(
  input: StoriesLoaderInput,
): Promise<HomeView | undefined> {
  return load(input, fetchHome);
}

export function loadFirstStoryPage(
  input: StoriesLoaderInput,
): Promise<StoryPage | undefined> {
  return load(input, (request) => fetchStoryPage(undefined, request));
}
