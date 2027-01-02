import type { RecordedAnswer } from '@offscreen/models/execution';
import type { Refusal, StoryPlay } from '@offscreen/story-play';
import type { InspectionSteps } from '@offscreen/story-play/schemas';
import type { Worker } from '@temporalio/worker';

import type { CaseReply, PlayableCase } from '../cases/case.types.js';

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
  /** Development inspection, which the invented person may use. */
  readonly inspection: {
    readonly listSteps: (
      developer: typeof PERSON,
      storyId: string,
    ) => Promise<Readonly<InspectionSteps> | Refusal>;
  };
  readonly latestAttempt: () => string;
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

/** One step as it was played. */
export interface PlayedStep {
  readonly step: PlayableCase['content']['steps'][number];
  /** The number of a measured step, counted from 1. */
  readonly measured?: number;
  /** The replies that the model was given. */
  readonly replies: readonly CaseReply[];
  /** Why the step ended as failed, if it did. */
  readonly failure?: string;
  /** What the story was after it; none where it ended as failed. */
  readonly state?: StoryState;
}

export const NOT_RECORDED = 'not recorded';
type Known<Value> = Value | typeof NOT_RECORDED;

/** What the inspection of a trial's story says of its model calls. */
export interface ModelFacts {
  readonly model: Known<string>;
  readonly calls: Known<number>;
  readonly tokens: Known<{ readonly input: number; readonly output: number }>;
  readonly costMicrousd: Known<string>;
}

/** One trial: how it ended, and what it left. */
export interface TrialPlay {
  readonly end: TrialEnd;
  readonly attempts: readonly string[];
  /** The SHA-256 of every request to the model. */
  readonly requests: readonly string[];
  /** What the model answered to the measured steps, as it can be recorded. */
  readonly answers: readonly RecordedAnswer[];
  readonly prompt: string | undefined;
  readonly libraryBefore: readonly DocumentText[];
  readonly steps: readonly PlayedStep[];
  readonly facts: ModelFacts;
}
