// What a finished job tells: the cost to report, and the image when there is one to store.
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import type { Outcome } from '@offscreen/usage/composition';
import {
  generatorOf,
  unknownOutcome,
  type IllustrationActivityDeps,
  type IllustrationRow,
} from './illustration-job.js';

export type ProviderImage = Parameters<ImageGenerator['acquire']>[0];
export type End = 'completed' | 'failed' | 'timeout' | 'lost';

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

/** A failed job reports its own charge evidence; without it the outcome is unknown. */
async function failureOf(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  requestId: string,
  signal: AbortSignal,
): Promise<Found> {
  const status = await (
    await generatorOf(deps, row)
  )?.status(requestId, { signal });
  return status?.kind === 'failed'
    ? {
        kind: 'failed',
        outcome: outcomeOf(status.charge, true),
        why: 'provider_failed',
      }
    : unknownFound(row, 'provider_failed');
}

export async function find(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  end: End,
  signal: AbortSignal,
): Promise<Found> {
  const { requestId } = row;
  if (requestId === null) {
    return unknownFound(row, 'no_job');
  }
  switch (end) {
    case 'timeout':
      return unknownFound(row, 'deadline');
    case 'lost':
      return unknownFound(row, 'job_lost');
    case 'failed':
      return failureOf(deps, row, requestId, signal);
    case 'completed':
      return resultOf(deps, row, requestId, signal);
  }
}
