import type { StoryPlay } from '@offscreen/story-play';
import type { Worker } from '@temporalio/worker';

/** How a trial ended. */
export type TrialEnd =
  | { readonly kind: 'played' }
  /** `step` is the number of the measured step, counted from 1. */
  | {
      readonly kind: 'failed';
      readonly step: number;
      readonly reason: string;
    }
  | { readonly kind: 'broken'; readonly reason: string };

/** What a trial uses of Story Play and of the Worker that plays its story. */
export interface TrialStory {
  readonly commands: Pick<
    StoryPlay['commands'],
    'start' | 'beginStory' | 'choose'
  >;
  readonly reading: Pick<StoryPlay['reading'], 'readStory' | 'readPrompts'>;
  readonly library: Pick<
    StoryPlay['library'],
    'listForParticipant' | 'readForParticipant'
  >;
  /** Waits for the Workflow of the latest attempt; throws if that Workflow failed. */
  readonly awaitLatestAttempt: () => Promise<void>;
  /** Not running yet. */
  readonly worker: Pick<Worker, 'runUntil'>;
}

/** The invented person of every trial. */
export const PERSON = { userId: 'evaluation-person' };
/** The key under which a case's starting Library is given to Story Play. */
export const STARTER = 'evaluation';

export interface DocumentText {
  readonly path: string;
  readonly text: string;
}

/** What the story is after a step. */
export interface StoryState {
  /** None after a setup. */
  readonly passage?: {
    readonly text: string;
    readonly options: readonly string[];
    readonly ends: boolean;
  };
  readonly library: readonly DocumentText[];
}

/** What the expectations of a case are judged on. */
export interface JudgedTrial {
  readonly prompt: string | undefined;
  /** The Library before the first measured step. */
  readonly libraryBefore: readonly DocumentText[];
  /** After each measured step. */
  readonly states: readonly StoryState[];
}

/** One measured step as it was played. */
export interface PlayedStep {
  /** Counted from 1. */
  readonly measured: number;
  /** What the story was after it; none where it ended as failed. */
  readonly state?: StoryState;
}

/** One trial: how it ended, and what it left to be judged. */
export interface TrialPlay {
  readonly end: TrialEnd;
  readonly prompt: string | undefined;
  readonly libraryBefore: readonly DocumentText[];
  readonly steps: readonly PlayedStep[];
}
