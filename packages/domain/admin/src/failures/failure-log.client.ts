import { StepFailed } from './failures.errors.js';

/** Called with the raw error; log only the step and `errorCode(error)`. */
export type ReportFailure = (step: string, error: unknown) => void;

/** The host's log. Reporting is best effort: a log that throws never changes an answer. */
export class FailureLog {
  constructor(private readonly write: ReportFailure) {}

  report(step: string, error: unknown): void {
    try {
      this.write(step, error);
    } catch {
      // Nothing else can be done with a failure to report a failure.
    }
  }

  /** Reports the step that failed, or else the operation. */
  reportThrown(operation: string, error: unknown): void {
    if (error instanceof StepFailed) {
      this.report(error.step, error.cause);
    } else {
      this.report(operation, error);
    }
  }
}
