// What a settlement of an attempt states, decided once; each budget owner makes its own Usage call.
import type { Outcome } from '@offscreen/usage/composition';

/** Micro-USD as exact decimal USD. */
const toUsdText = (micro: bigint) => {
  const digits = micro.toString().padStart(7, '0');
  return `${digits.slice(0, -6)}.${digits.slice(-6)}000000`;
};

/** What a possibly sent call costs when nothing states it: what was reserved, as an estimate (MEX-111). */
export const toReservationOutcome = (amountMicrousd: bigint): Outcome => ({
  costUsd: toUsdText(amountMicrousd),
  basis: 'estimated',
  effectId: null,
});

/** What Usage warned of when it settled, as the line to log; it holds nothing (MEX-169). */
export const toSettlementWarning = (
  attemptId: string,
  outcome: Outcome,
  warnings: readonly string[],
): string =>
  `usage attempt ${attemptId}: ${warnings.join(', ')} (USD ${outcome.costUsd}, effect ${outcome.effectId ?? 'none'})`;
