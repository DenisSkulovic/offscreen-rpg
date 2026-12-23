import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { StarterRelease } from '@offscreen/content-packages';
import type { StoryPlay } from '@offscreen/story-play';

export const STORY_PLAY = Symbol('STORY_PLAY');
export const STORY_RUNTIME_DEPENDENCIES = Symbol('STORY_RUNTIME_DEPENDENCIES');

/** The development inspection and the developers it admits (SP-140). */
export type DevInspection = Readonly<{
  inspection: NonNullable<StoryPlay['inspection']>;
  inspectors: readonly string[];
}>;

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

@Injectable()
export class StoryConnections implements OnApplicationShutdown {
  constructor(
    @Inject(STORY_RUNTIME_DEPENDENCIES)
    private readonly runtime: StoryRuntimeDependencies,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    // A failed close must not stop the rest of shutdown.
    await this.runtime.close?.().catch(() => undefined);
  }
}
