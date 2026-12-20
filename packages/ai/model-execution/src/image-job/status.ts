// Reading a job's status and what its end means for its cost (MEX-38 to MEX-41). The provider's
// image URL is used only where the image is acquired: it never reaches Workflow history or the
// database.
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import type { ImageJobEvidence } from '../settle.js';
import { generatorOf, untilOf } from './job.js';
import { IMAGE_JOB_SIZE } from './policy.js';
import type {
  ImageJobDeps,
  ImageJobEnd,
  ImageJobFailure,
  ImageJobRow,
  ImageJobStatus,
} from './types.js';

const STATUS_KIND = {
  completed: 'completed',
  not_found: 'lost',
  queued: 'waiting',
  running: 'waiting',
  unavailable: 'waiting',
} as const;

/** One status read of the job; a read that did not answer is waiting, bounded by the deadline (MEX-38). */
export async function statusOf(
  deps: ImageJobDeps,
  row: ImageJobRow | undefined,
  signal: AbortSignal,
): Promise<ImageJobStatus> {
  const generator =
    row?.state === 'pending' ? generatorOf(deps, row) : undefined;
  if (row?.requestId == null || generator === undefined) {
    return { kind: 'lost' };
  }
  if (deps.clock().getTime() >= untilOf(row)) {
    return { kind: 'timeout' };
  }
  const status = await generator.status(row.requestId, { signal });
  return status.kind === 'failed'
    ? { kind: 'failed', charge: status.charge }
    : { kind: STATUS_KIND[status.kind] };
}

/** MEX-39: a submitted job unfinished at its deadline is asked to stop; one attempt, whatever it answers. */
export async function cancelJob(
  deps: ImageJobDeps,
  row: ImageJobRow,
  signal: AbortSignal,
): Promise<void> {
  if (row.requestId !== null) {
    await generatorOf(deps, row)?.cancel(row.requestId, { signal });
  }
}

/** What finishing found out: the cost to report, and either why the job fails or how to get the image. */
export type Found =
  | { readonly evidence: ImageJobEvidence; readonly failure: ImageJobFailure }
  | {
      readonly evidence: ImageJobEvidence;
      readonly acquire: () => ReturnType<ImageGenerator['acquire']>;
    };

const chargeOf = (
  charge: ChargeEvidence,
  failed: boolean,
): ImageJobEvidence => ({ kind: 'charge', charge, failed });

const unknownOf = (row: ImageJobRow, failure: ImageJobFailure): Found => ({
  evidence: { kind: 'unknown', requestId: row.requestId },
  failure,
});

/** The provider's answer to a completed job. */
async function resultOf(
  row: ImageJobRow,
  generator: ImageGenerator | undefined,
  requestId: string,
  signal: AbortSignal,
): Promise<Found> {
  if (generator === undefined) {
    return unknownOf(row, 'no_generator');
  }
  const result = await generator.result(requestId, { signal });
  switch (result.kind) {
    case 'succeeded': {
      const evidence = chargeOf(result.charge, false);
      return result.flagged
        ? { evidence, failure: 'image_flagged' }
        : {
            evidence,
            acquire: () =>
              generator.acquire(result.image, IMAGE_JOB_SIZE, { signal }),
          };
    }
    case 'invalid':
      return {
        evidence: chargeOf(result.charge, false),
        failure: 'image_invalid',
      };
    case 'expired':
      return unknownOf(row, 'result_expired');
    case 'unavailable':
      return unknownOf(row, 'result_unavailable');
  }
}

/** What the end of the job means for its cost and its image (MEX-40, MEX-41). */
export async function findOutcome(
  row: ImageJobRow,
  generator: ImageGenerator | undefined,
  end: ImageJobEnd,
  signal: AbortSignal,
): Promise<Found> {
  const { requestId } = row;
  if (requestId === null) {
    return unknownOf(row, 'no_job');
  }
  switch (end.kind) {
    case 'timeout':
      return unknownOf(row, 'deadline');
    case 'lost':
      return unknownOf(row, 'job_lost');
    case 'failed':
      // A failed job reports the charge evidence its status carried.
      return {
        evidence: chargeOf(end.charge, true),
        failure: 'provider_failed',
      };
    case 'completed':
      return resultOf(row, generator, requestId, signal);
  }
}
