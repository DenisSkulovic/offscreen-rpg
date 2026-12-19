import type { StarterRelease } from '@offscreen/content-packages';
import type { StoryPlay } from '@offscreen/story-play/renewal';
import type { DevInspection } from '../dev-stories/dev-stories.providers.js';

export const STORY_PLAY = Symbol('STORY_PLAY');
export const STORY_RUNTIME_DEPENDENCIES = Symbol('STORY_RUNTIME_DEPENDENCIES');

/**
 * What the process supplies to the story routes. Without Story Play the routes answer 503;
 * `dev` exists only in the development deployment and serves the development routes.
 */
export type StoryRuntimeDependencies = Readonly<{
  storyPlay?: StoryPlay | undefined;
  release?: StarterRelease | undefined;
  dev?: DevInspection | undefined;
  /** Releases the process connections after the server has drained. */
  close?: (() => Promise<void>) | undefined;
}>;
