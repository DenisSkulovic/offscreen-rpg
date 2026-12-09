import {
  admitDecision,
  admitOpeningStart,
  admitRetry,
  launchStory,
  quoteCommand,
  quoteLaunch,
  readLaunchStatus,
  readOperationStatus,
} from '@offscreen/story-play/commands';
import type {
  QuoteKeyRing,
  StartAdmittedDeps,
  StoryPlayAuthorityByTransport,
  StoryPlayAuthorityDeps,
  StoryPlayRuntimeContext,
} from '@offscreen/story-play/execution';
import type {
  createStreamLimits,
  PlayerStreamDeps,
} from '@offscreen/story-play/progress';
import type { InspectionConfig } from '@offscreen/story-play/inspection';
import {
  listPublications,
  listStories,
  readHome,
  readPublication,
  readStoryView,
} from '@offscreen/story-play/reads';
import type { StarterRelease } from '@offscreen/content-packages';

export const STORY_RUNTIME_DEPENDENCIES = Symbol('STORY_RUNTIME_DEPENDENCIES');
export const STORY_OPERATIONS = Symbol('STORY_OPERATIONS');
export const STREAM_LIMITS = Symbol('STREAM_LIMITS');
export type StreamLimits = ReturnType<typeof createStreamLimits>;

/** The package operations the story routes delegate to. */
export const STORY_OPERATION_DEFAULTS = {
  quoteLaunch,
  quoteCommand,
  launchStory,
  admitDecision,
  admitOpeningStart,
  admitRetry,
  readLaunchStatus,
  readOperationStatus,
  readHome,
  listStories,
  readStoryView,
  listPublications,
  readPublication,
};
export type StoryOperations = typeof STORY_OPERATION_DEFAULTS;

/**
 * What the process supplies to the story routes. The settings are all present or all
 * absent; a route that needs an absent one answers 503.
 */
export type StoryRuntimeDependencies = Readonly<{
  keys?: QuoteKeyRing | undefined;
  quoteTtlSeconds?: number | undefined;
  release?: StarterRelease | undefined;
  subscriber?: PlayerStreamDeps['subscriber'] | undefined;
  /** The dedicated preview user, for the development stream only. */
  previewSubscriber?: PlayerStreamDeps['subscriber'] | undefined;
  hints?: { storyChanged(storyId: string): void | Promise<void> } | undefined;
  /** Writer route and funding. Absent: quotes and commands answer 503. */
  writer?:
    | (StoryPlayAuthorityDeps & {
        readonly authority?: StoryPlayAuthorityByTransport | undefined;
        readonly storyRuntime?: StoryPlayRuntimeContext | undefined;
      })
    | undefined;
  /** Development inspection. Absent or not `development-poc`: inspect and hold are refused. */
  inspection?: InspectionConfig | undefined;
  /** Where admitted attempts are started. Absent: quotes and commands answer 503. */
  execution?: Pick<StartAdmittedDeps, 'client' | 'taskQueue'> | undefined;
  /** Releases the process connections after the server has drained. */
  close?: (() => Promise<void>) | undefined;
  /** Replaced only by tests. */
  operations?: Partial<StoryOperations> | undefined;
}>;
