import type { FailureReason } from '../../../schemas/shapes.schema.js';

/** The model calls of one turn: which is under way, why one failed, and what one threw. */
export class ModelStepsState {
  private ordinal = 0;
  private failure: FailureReason | undefined;
  private crash: { readonly error: unknown } | undefined;

  /** The current call's position in its attempt, from 1. */
  get currentStep(): number {
    return this.ordinal;
  }

  get failureReason(): FailureReason | undefined {
    return this.failure;
  }

  /** The turn names its steps `…s<n>`. */
  startStep(stepId: string): void {
    this.ordinal = Number(stepId.slice(stepId.lastIndexOf('s') + 1));
  }

  recordFailure(reason: FailureReason): void {
    this.failure = reason;
  }

  recordCrash(error: unknown): void {
    this.crash = { error };
  }

  /**
   * Agents ends a turn whose model call throws as a failed generation. The throw leaves the call's
   * outcome unknown, so it is thrown again after the turn: the execution ends and recovery decides.
   */
  rethrowCrash(): void {
    if (this.crash !== undefined) {
      throw this.crash.error;
    }
  }
}
