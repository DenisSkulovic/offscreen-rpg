import 'server-only';

import type { HomeView, StoryPage } from '@offscreen/story-play/schemas';
import {
  homeViewSchema,
  problemSchema,
  storyPageSchema,
} from '@offscreen/story-play/schemas';
import { requestJson } from '@offscreen/web-http/server';
import { homePath, storyListPath } from '../paths';

export interface StoriesLoaderInput {
  /** The internal API origin, resolved by the app. */
  apiOrigin: string;
  /** The incoming request's cookie header. */
  cookie: string;
  ownerTag: string;
}

/**
 * `undefined` means this read failed, never that there is nothing: the screen then reads again
 * in the browser, where a lost or changed session is handled.
 */
function load<T>(read: Promise<T>): Promise<T | undefined> {
  return read.catch(() => undefined);
}

export function fetchHome(input: StoriesLoaderInput): Promise<HomeView> {
  return requestJson({
    origin: input.apiOrigin,
    cookie: input.cookie,
    path: homePath,
    ownerTag: input.ownerTag,
    schema: homeViewSchema,
    problemSchema,
  });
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

export function loadHome(
  input: StoriesLoaderInput,
): Promise<HomeView | undefined> {
  return load(fetchHome(input));
}

export function loadFirstStoryPage(
  input: StoriesLoaderInput,
): Promise<StoryPage | undefined> {
  return load(fetchStoryPage(input));
}
