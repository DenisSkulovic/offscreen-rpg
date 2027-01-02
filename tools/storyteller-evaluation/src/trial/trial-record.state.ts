import { ReplyQueueState } from './reply-queue.state.js';
import type {
  DocumentText,
  PlayedStep,
  TrialEnd,
  TrialPlay,
} from './trial.types.js';

/** What one trial has left so far: it is kept also when the trial breaks. */
export class TrialRecordState {
  readonly replies = new ReplyQueueState();
  readonly steps: PlayedStep[] = [];
  prompt: string | undefined;
  libraryBefore: readonly DocumentText[] = [];
  /** None until the story is started. */
  storyId: string | undefined;
  /** The Library as it is now; before a setup it is empty (EVL-51). */
  library: readonly DocumentText[] = [];

  /** A copy: what a trial that was cut short still does changes nothing. */
  toPlay(end: TrialEnd): TrialPlay {
    return {
      end,
      prompt: this.prompt,
      libraryBefore: this.libraryBefore,
      steps: [...this.steps],
    };
  }
}
