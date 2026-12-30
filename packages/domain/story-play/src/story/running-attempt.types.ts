import type { Mode, StepKind } from './story-play.types.js';

/** An attempt as its execution reads it, running, sealed or ended: who it is for, what pays for it and when it began. */
export interface RunningAttempt {
  readonly attemptId: string;
  readonly storyId: string;
  readonly stepId: string;
  /** How many passages the step is written after. */
  readonly base: number;
  readonly kind: StepKind;
  readonly mode: Mode;
  readonly actorId: string;
  readonly operationId: string;
  /** The Workflow run the attempt is bound to, the same on every retry of it. */
  readonly executionRef: string;
  /** Its work deadline is counted from here (SP-197). */
  readonly startedAt: Date;
  readonly capMicrousd: number;
}
