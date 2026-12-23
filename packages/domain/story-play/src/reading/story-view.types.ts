import type { Illustration } from '../schemas/responses.schema.js';
import type { Option, StepState } from '../schemas/shapes.schema.js';
import type { Mode } from '../story/story-play.types.js';
import type { ContentState } from '../story/stored-text.rules.js';

export type { StartOffer } from '../steps/admission/step-admission.rules.js';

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
