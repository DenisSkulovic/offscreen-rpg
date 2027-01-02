import { ReplyQueueState } from './reply-queue.state.js';
import { UNKNOWN_FACTS } from './trial.rules.js';
import type {
  DocumentText,
  ModelFacts,
  PlayedStep,
  TrialEnd,
  TrialPlay,
} from './trial.types.js';

/** What one trial has left so far: it is kept also when the trial breaks. */
export class TrialRecordState {
  readonly replies = new ReplyQueueState();
  readonly attempts: string[] = [];
  readonly steps: PlayedStep[] = [];
  prompt: string | undefined;
  libraryBefore: readonly DocumentText[] = [];
  /** None until the story is started. */
  storyId: string | undefined;
  /** The Library as it is now; before a setup it is empty (EVL-51). */
  library: readonly DocumentText[] = [];
  facts: ModelFacts = UNKNOWN_FACTS;

  /** A copy: what a trial that was cut short still does changes nothing. */
  toPlay(end: TrialEnd): TrialPlay {
    return {
      end,
      attempts: [...this.attempts],
      requests: this.replies.requests,
      prompt: this.prompt,
      libraryBefore: this.libraryBefore,
      steps: [...this.steps],
      facts: this.facts,
    };
  }
}
