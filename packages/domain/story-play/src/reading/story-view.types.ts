import type { Illustration } from '../schemas/responses.js';
import type { Option, StepState } from '../schemas/shapes.js';
import type { Mode } from '../story/story-play.types.js';

export type { StartOffer } from '../steps/admission/step-admission.rules.js';

/** How Story Play reads a stored text (SP-164): `missing` and `corrupt` both read as `corrupt`. */
export type ContentState = 'present' | 'erased' | 'corrupt';

export interface Passage {
  readonly number: number;
  readonly title?: string;
  readonly text: string;
  readonly content: ContentState;
  readonly options: readonly Option[];
  readonly chosen?: number;
  readonly profile: { readonly id: string; readonly revision: number };
  readonly edition: number;
  readonly publishedAt: string;
  readonly illustration?: Illustration;
}

export interface PassageSummary {
  readonly number: number;
  readonly title?: string;
  readonly preview: string;
  readonly options: readonly Option[];
  readonly publishedAt: string;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly next?: string;
}

export interface StoryView {
  readonly storyId: string;
  readonly title: string;
  readonly mode: Mode;
  readonly passage: Passage | null;
  readonly continuation: StepState | null;
  readonly next: { readonly maximum: string } | null;
}

export interface StorySummary {
  readonly storyId: string;
  readonly title: string;
  readonly state: 'being_started' | 'opening_failed' | 'playable';
  /** The Storyteller profile that writes the story (SP-97). */
  readonly profileName: string;
  /** Present when the opening failed (SP-97). */
  readonly retry?: { readonly attemptId: string; readonly maximum: string };
}

export type StartState =
  | { readonly state: 'not_found' }
  | {
      readonly state: 'being_started' | 'failed' | 'playable';
      readonly storyId: string;
      readonly step?: StepState;
    };
