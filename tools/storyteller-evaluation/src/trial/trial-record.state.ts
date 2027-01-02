import { ReplyQueueState } from './reply-queue.state.js';
import { toNotRecorded, UNKNOWN_FACTS } from './trial.rules.js';
import type {
  DocumentText,
  ModelFacts,
  PlayedStep,
  TrialEnd,
  TrialPlay,
} from './trial.types.js';

/** What one trial has left so far: it is kept also when the trial breaks. */
export class TrialRecordState {
  readonly replies: ReplyQueueState;
  readonly attempts: string[] = [];
  readonly steps: PlayedStep[] = [];
  /** The step that is being played: kept with its replies, also if the trial ends in it (EVL-46). */
  pending: Pick<PlayedStep, 'step' | 'measured'> | undefined;
  prompt: string | undefined;
  libraryBefore: readonly DocumentText[] = [];
  /** None until the story is started. */
  storyId: string | undefined;
  /** The Library as it is now; before a setup it is empty (EVL-51). */
  library: readonly DocumentText[] = [];
  facts: ModelFacts = UNKNOWN_FACTS;

  /** `recorded` are the answers that a replayed trial gives. */
  constructor(recorded?: readonly unknown[]) {
    this.replies = new ReplyQueueState(recorded);
  }

  /** A copy: what a trial that was cut short still does changes nothing. */
  toPlay(end: TrialEnd): TrialPlay {
    const { missed } = this.replies;
    return {
      // A miss is the reason, whatever else ended the trial after it (EVL-80).
      end: missed === undefined ? end : toNotRecorded(missed),
      attempts: [...this.attempts],
      requests: this.replies.requests,
      answers: this.replies.answers,
      prompt: this.prompt,
      libraryBefore: this.libraryBefore,
      steps: this.pending
        ? [...this.steps, { ...this.pending, replies: this.replies.given }]
        : [...this.steps],
      facts: this.facts,
    };
  }
}
