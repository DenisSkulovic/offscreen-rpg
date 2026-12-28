// What a settlement of a call's attempt states without a reply from its supplier.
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
