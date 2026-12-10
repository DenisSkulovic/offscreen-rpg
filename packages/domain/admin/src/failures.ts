/*
 * What may be said about an unexpected failure: which step it happened in and a short
 * error code. Messages, SQL, bound values and account data never leave this file.
 */

/** Called with the raw error; log only the step and `errorCode(error)`. */
export type ReportFailure = (step: string, error: unknown) => void;

/** Reporting is best effort: a reporter that throws never changes an answer. */
export const nonThrowing =
  (report: ReportFailure): ReportFailure =>
  (step, error) => {
    try {
      report(step, error);
    } catch {
      // Nothing else can be done with a failure to report a failure.
    }
  };

/** A SQLSTATE or system code such as `57014` or `ECONNREFUSED`, else `unknown`. */
export function errorCode(error: unknown): string {
  let current = error;
  // Drivers and Drizzle put the code on the error or on one of its causes.
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== 'object' || current === null) {
      break;
    }
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === 'string' && /^\w{1,32}$/.test(code)) {
      return code;
    }
    current = cause;
  }
  return 'unknown';
}

class StepFailed extends Error {
  constructor(
    readonly step: string,
    cause: unknown,
  ) {
    super(`step failed: ${step}`, { cause });
  }
}

/** Names the step of whatever this work throws. */
export async function inStep<T>(step: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw new StepFailed(step, error);
  }
}

export const reportThrown = (
  report: ReportFailure,
  operation: string,
  error: unknown,
): void => {
  if (error instanceof StepFailed) {
    report(error.step, error.cause);
  } else {
    report(operation, error);
  }
};
