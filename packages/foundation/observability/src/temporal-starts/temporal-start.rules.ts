export type StartOutcome =
  | 'completed'
  | 'already_started'
  | 'timeout'
  | 'unavailable'
  | 'refused'
  | 'failed';

/** The status codes of gRPC that tell why no answer to a start came. */
const DEADLINE_EXCEEDED = 4;
const UNAVAILABLE = 14;

/** Refusals that the Temporal Client throws under a name of their own. */
const REFUSALS = new Set(['NamespaceNotFoundError', 'WorkflowNotFoundError']);

/** How a failed start ended, read by shape from what the Temporal Client threw (OBS-70). */
export function startOutcome(error: unknown): StartOutcome {
  if (!(error instanceof Error)) {
    return 'failed';
  }
  if (error.name === 'WorkflowExecutionAlreadyStartedError') {
    return 'already_started';
  }
  if (REFUSALS.has(error.name)) {
    return 'refused';
  }
  const code = toStatusCode(error.cause);
  if (code === undefined) {
    return 'failed';
  }
  if (code === DEADLINE_EXCEEDED) {
    return 'timeout';
  }
  return code === UNAVAILABLE ? 'unavailable' : 'refused';
}

function toStatusCode(cause: unknown): number | undefined {
  return typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    typeof cause.code === 'number'
    ? cause.code
    : undefined;
}
