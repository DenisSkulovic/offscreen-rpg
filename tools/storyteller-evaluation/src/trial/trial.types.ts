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
  readonly reading: Pick<StoryPlay['reading'], 'readStory'>;
  /** Waits for the Workflow of the latest attempt; throws if that Workflow failed. */
  readonly awaitLatestAttempt: () => Promise<void>;
  /** Not running yet. */
  readonly worker: Pick<Worker, 'runUntil'>;
}

/** The invented person of every trial. */
export const PERSON = { userId: 'evaluation-person' };
/** The key under which a case's starting Library is given to Story Play. */
export const STARTER = 'evaluation';
