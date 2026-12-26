// What a settlement of an attempt states, decided once; each budget owner makes its own Usage call.
import type { ChargeEvidence } from '@offscreen/images';
import type { Outcome } from '@offscreen/usage/composition';

/** Micro-USD as exact decimal USD. */
const toUsdText = (micro: bigint) => {
  const digits = micro.toString().padStart(7, '0');
  return `${digits.slice(0, -6)}.${digits.slice(-6)}000000`;
};

/** What a possibly sent call or job costs when nothing states it: what was reserved, as an estimate (MEX-111, MEX-132). */
export const toReservationOutcome = (amountMicrousd: bigint): Outcome => ({
  costUsd: toUsdText(amountMicrousd),
  basis: 'estimated',
  effectId: null,
});

/** MEX-40: an image job costs exactly what the provider states, zero included; none when it states no exact cost. */
export const toStatedOutcome = (
  charge: ChargeEvidence | undefined,
): (Outcome & { readonly effectId: string }) | undefined =>
  charge?.state === 'exact'
    ? {
        costUsd: charge.costUsd,
        basis: 'reported',
        effectId: charge.effectId,
      }
    : undefined;

/** What Usage warned of when it settled, as the line to log; it holds nothing (MEX-169). */
export const toSettlementWarning = (
  attemptId: string,
  outcome: Outcome,
  warnings: readonly string[],
): string =>
  `usage attempt ${attemptId}: ${warnings.join(', ')} (USD ${outcome.costUsd}, effect ${outcome.effectId ?? 'none'})`;
