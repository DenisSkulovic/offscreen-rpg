import type { StarterRelease } from '@offscreen/content-packages';
import type { StoryPlay } from '@offscreen/story-play/renewal';
import type { PlayerStreamDeps } from '@offscreen/story-play/progress';
import type { InspectionConfig } from '@offscreen/story-play/inspection';

export const STORY_PLAY = Symbol('STORY_PLAY');
export const STORY_RUNTIME_DEPENDENCIES = Symbol('STORY_RUNTIME_DEPENDENCIES');

/**
 * What the process supplies to the story routes. Without Story Play the routes answer 503;
 * the inspection fields serve the development routes only.
 */
export type StoryRuntimeDependencies = Readonly<{
  storyPlay?: StoryPlay | undefined;
  release?: StarterRelease | undefined;
  /** Development inspection. Absent or not `development-poc`: inspect and hold are refused. */
  inspection?: InspectionConfig | undefined;
  subscriber?: PlayerStreamDeps['subscriber'] | undefined;
  /** The dedicated preview user, for the development stream only. */
  previewSubscriber?: PlayerStreamDeps['subscriber'] | undefined;
  /** Releases the process connections after the server has drained. */
  close?: (() => Promise<void>) | undefined;
}>;
