// Reading a job's status and what its end means for its cost (MEX-38 to MEX-41). The provider's
// image URL is used only where the image is acquired: it never reaches Workflow history or the
// database.
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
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

/** What finishing found out: the charge the provider stated, if any, and why the job fails or how to get the image. */
export type Found = { readonly charge?: ChargeEvidence } & (
  | { readonly failure: ImageJobFailure }
  | { readonly acquire: () => ReturnType<ImageGenerator['acquire']> }
);

/** The provider's answer to a completed job. */
async function resultOf(
  generator: ImageGenerator | undefined,
  requestId: string,
  signal: AbortSignal,
): Promise<Found> {
  if (generator === undefined) {
    return { failure: 'no_generator' };
  }
  const result = await generator.result(requestId, { signal });
  switch (result.kind) {
    case 'succeeded':
      return result.flagged
        ? { charge: result.charge, failure: 'image_flagged' }
        : {
            charge: result.charge,
            acquire: () =>
              generator.acquire(result.image, IMAGE_JOB_SIZE, { signal }),
          };
    case 'invalid':
      return { charge: result.charge, failure: 'image_invalid' };
    case 'expired':
      return { failure: 'result_expired' };
    case 'unavailable':
      return { failure: 'result_unavailable' };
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
    return { failure: 'no_job' };
  }
  switch (end.kind) {
    case 'timeout':
      return { failure: 'deadline' };
    case 'lost':
      return { failure: 'job_lost' };
    case 'failed':
      return { charge: end.charge, failure: 'provider_failed' };
    case 'completed':
      return resultOf(generator, requestId, signal);
  }
}
