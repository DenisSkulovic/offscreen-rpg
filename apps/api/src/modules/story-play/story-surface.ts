import {
  admitDecision,
  admitOpeningStart,
  admitRetry,
  launchStory,
  quoteCommand,
  quoteLaunch,
  readLaunchStatus,
  readOperationStatus,
  type QuoteKeyRing,
  type StoryPlayAuthorityDeps,
} from '@offscreen/story-play/admission';
import type {
  createStreamLimits,
  PlayerStreamDeps,
} from '@offscreen/story-play/progress';
import {
  listPublications,
  listStories,
  readHome,
  readPublication,
  readStoryView,
} from '@offscreen/story-play/reads';
import type { StarterRelease } from '@offscreen/content-packages';

export const STORY_SURFACE = Symbol('STORY_SURFACE');
export const STORY_OPERATIONS = Symbol('STORY_OPERATIONS');
export const STREAM_LIMITS = Symbol('STREAM_LIMITS');
/** Starts an admitted attempt. No default: without it the command surface is unavailable. */
export const START_ATTEMPT = Symbol('START_ATTEMPT');
export type StartAttempt = (attemptId: string) => Promise<unknown>;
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

/** What the process supplies to the story routes. */
export type StorySurface = Readonly<{
  keys: QuoteKeyRing;
  quoteTtlSeconds: number;
  release: StarterRelease;
  subscriber: PlayerStreamDeps['subscriber'];
  hints?: { storyChanged(storyId: string): void | Promise<void> } | undefined;
  /** Writer route and funding. Absent: quotes and commands answer 503. */
  writer?: StoryPlayAuthorityDeps | undefined;
  startAttempt?: StartAttempt | undefined;
  /** Releases the process connections after the server has drained. */
  close?: (() => void) | undefined;
  /** Replaced only by tests. */
  operations?: Partial<StoryOperations> | undefined;
}>;
