// What a finished job tells: the cost to report, and the image when there is one to store.
import { Context } from '@temporalio/activity';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import type { Outcome } from '@offscreen/usage/composition';
import {
  generatorOf,
  unknownOutcome,
  untilOf,
  type IllustrationActivityDeps,
  type IllustrationEnd,
  type IllustrationStatus,
  type IllustrationRow,
} from './illustration-job.js';

export type ProviderImage = Parameters<ImageGenerator['acquire']>[0];

const ZERO = /^0*(?:\.0*)?$/u;

/** What the supplier's evidence reports to Usage; a failed job whose exact cost is zero is not charged. */
function outcomeOf(charge: ChargeEvidence, failed: boolean): Outcome {
  if (charge.state === 'unresolved') {
    return { kind: 'unknown', effectId: charge.effectId };
  }
  return failed && ZERO.test(charge.costUsd)
    ? { kind: 'not_charged', effectId: charge.effectId }
    : { kind: 'charged', costUsd: charge.costUsd, effectId: charge.effectId };
}

/** What finishing found out: the cost to report, and the image when there is one to store. */
export type Found =
  | { readonly kind: 'failed'; readonly outcome: Outcome; readonly why: string }
  | {
      readonly kind: 'image';
      readonly outcome: Outcome;
      readonly image: ProviderImage;
    };

const unknownFound = (row: IllustrationRow, why: string): Found => ({
  kind: 'failed',
  outcome: unknownOutcome(row.requestId),
  why,
});

/** The provider's answer to a completed job. */
async function resultOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  requestId: string,
  signal: AbortSignal,
): Promise<Found> {
  const generator = await generatorOf(deps, row);
  if (generator === undefined) {
    return unknownFound(row, 'no_generator');
  }
  const result = await generator.result(requestId, { signal });
  switch (result.kind) {
    case 'succeeded':
      return result.flagged
        ? {
            kind: 'failed',
            outcome: outcomeOf(result.charge, false),
            why: 'image_flagged',
          }
        : {
            kind: 'image',
            outcome: outcomeOf(result.charge, false),
            image: result.image,
          };
    case 'invalid':
      return {
        kind: 'failed',
        outcome: outcomeOf(result.charge, false),
        why: 'image_invalid',
      };
    case 'expired':
      return unknownFound(row, 'result_expired');
    case 'unavailable':
      return unknownFound(row, 'result_unavailable');
  }
}

export async function find(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  end: IllustrationEnd,
  signal: AbortSignal,
): Promise<Found> {
  const { requestId } = row;
  if (requestId === null) {
    return unknownFound(row, 'no_job');
  }
  switch (end.kind) {
    case 'timeout':
      return unknownFound(row, 'deadline');
    case 'lost':
      return unknownFound(row, 'job_lost');
    case 'failed':
      // A failed job reports the charge evidence its status carried.
      return {
        kind: 'failed',
        outcome: outcomeOf(end.charge, true),
        why: 'provider_failed',
      };
    case 'completed':
      return resultOf(deps, row, requestId, signal);
  }
}

/** One status read of the job; a read that did not answer is waiting, bounded by the deadline. A failure brings its charge evidence, which the last Activity reports. */
export async function statusOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow | undefined,
): Promise<IllustrationStatus> {
  const generator = row ? await generatorOf(deps, row) : undefined;
  if (row?.state !== 'pending' || row.requestId === null || !generator) {
    return { kind: 'lost' };
  }
  if (deps.clock().getTime() >= untilOf(row)) {
    return { kind: 'timeout' };
  }
  const status = await generator.status(row.requestId, {
    signal: Context.current().cancellationSignal,
  });
  if (status.kind === 'failed') {
    return { kind: 'failed', charge: status.charge };
  }
  return { kind: STATUS_KIND[status.kind] };
}

const STATUS_KIND = {
  completed: 'completed',
  not_found: 'lost',
  queued: 'waiting',
  running: 'waiting',
  unavailable: 'waiting',
} as const;
