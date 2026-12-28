import type { ImageGenerator } from '@offscreen/images';
import type { ImageJobFailure } from './db/image-job-failure.types.js';
import {
  IMAGE_JOB_SEND_MARGIN_MS,
  readDeadlineMs,
} from './image-job-policy.rules.js';
import type {
  Admission,
  ImageJobRow,
  ImageJobStatus,
  ImageJobStep,
  JobEnding,
} from './image-job.types.js';

export const END: ImageJobStep = { next: 'end' };
export const SUBMIT: ImageJobStep = { next: 'submit' };

const REFUSALS = { gone: 'gone', stop: 'stopped' } as const;

/** Why a job may not spend or send now: its subject is gone or may not continue (IMJ-8). */
export const decideRefusal = (
  admission: Admission,
): Extract<ImageJobFailure, 'gone' | 'stopped'> | undefined =>
  admission === 'continue' ? undefined : REFUSALS[admission];

/** IMJ-88: the latest time a job can be sent. */
export const toLatestSendMs = (row: { readonly deadline: string }): number =>
  readDeadlineMs(row) - IMAGE_JOB_SEND_MARGIN_MS;

/** IMJ-16: why a job is refused at the send gate, from its subject, its deadline and its quote. */
export function decideSendRefusal(facts: {
  readonly admission: Admission;
  readonly now: Date;
  readonly row: ImageJobRow;
  /** The quote of the wire prepared now; none without a wire. */
  readonly quoteMicrousd: bigint | undefined;
  readonly reservedMicrousd: bigint;
}): ImageJobFailure | undefined {
  const refusal = decideRefusal(facts.admission);
  if (refusal !== undefined) {
    return refusal;
  }
  if (facts.now.getTime() > toLatestSendMs(facts.row)) {
    return 'deadline';
  }
  return facts.quoteMicrousd === facts.reservedMicrousd
    ? undefined
    : 'prompt_unavailable';
}

const STATUS_KIND = {
  completed: 'completed',
  not_found: 'lost',
  queued: 'waiting',
  running: 'waiting',
  unavailable: 'waiting',
} as const;

/** What the provider's answer means for the job (IMJ-26, IMJ-29). */
export const toJobStatus = (
  status: Awaited<ReturnType<ImageGenerator['status']>>,
): ImageJobStatus =>
  status.kind === 'failed'
    ? { kind: 'failed', charge: status.charge }
    : { kind: STATUS_KIND[status.kind] };

/** What the Workflow does after a status read: wait and read again, cancel or finish (IMJ-24). */
export function decideNextStep(
  status: ImageJobStatus,
  pollMs: number,
): ImageJobStep {
  if (status.kind === 'waiting') {
    return { next: 'poll', pollMs };
  }
  return status.kind === 'timeout'
    ? { next: 'cancel' }
    : { next: 'finish', end: status };
}

/**
 * The job's outcome is not provable as unsent: it costs its quote, keeps the id when known, and
 * fails, so no record is left without a way to finish (IMJ-19).
 */
export const toUnprovenEnding = (
  row: ImageJobRow,
  failure: ImageJobFailure,
): JobEnding => ({
  failure,
  ...(row.requestId !== null && { requestId: row.requestId }),
  ...(row.submission !== 'accepted' && { submission: 'unknown' as const }),
});
