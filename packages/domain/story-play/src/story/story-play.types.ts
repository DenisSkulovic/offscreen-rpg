import type { RefusalCode } from '../schemas/refusals.schema.js';
import type { Microusd } from '../schemas/shapes.schema.js';

export type Mode = 'live' | 'scripted';
export type StepKind = 'setup' | 'opening' | 'continuation';
/** The text of a story's prompt at one of its configuration revisions. */
interface StoryPrompt {
  readonly revision: number;
  readonly prompt: string;
}

/** The current Story Prompt and, once there is a setup, those it was written and kept for. */
export interface SetupPrompts {
  readonly current: StoryPrompt;
  readonly written?: StoryPrompt;
  readonly kept?: StoryPrompt;
}
/** What a finished step published: a passage, or a setup, by its number. */
export type Finished =
  { readonly passage: number } | { readonly setup: number };

export interface StepPolicy {
  readonly cap: Microusd;
  readonly steps: number;
  readonly toolCalls: number;
  readonly tokens: number;
  readonly deadlineMs: number;
}
export type ExecutionPolicy = Readonly<
  Record<StepKind, Readonly<Record<Mode, StepPolicy>>>
>;

export interface Actor {
  readonly userId: string;
}

export type Refusal =
  | {
      readonly refused: Exclude<RefusalCode, 'maximum_changed'>;
    }
  | { readonly refused: 'maximum_changed'; readonly maximum: Microusd };
export type Result<T> = T | Refusal;

/** What is not there, or is not the actor's to see: one answer for both. */
export const NOT_FOUND: Refusal = { refused: 'not_found' };

/** One page of a list, with the cursor of the rest while more remains. */
export interface Page<T> {
  readonly items: readonly T[];
  readonly next?: string;
}
