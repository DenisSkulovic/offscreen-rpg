// What a sent call cost, stated at once from its reply (MEX-13, MEX-14).
import {
  decideCharge,
  type StepOutcome,
  type StepTokens,
  type UnitPrices,
} from '@offscreen/models/execution';
import type { Outcome } from '@offscreen/usage/composition';

/** The single provider identity of the reply, or none. */
const readSoleEffectId = (ids: readonly string[]) =>
  ids.length === 1 ? (ids[0] ?? null) : null;

const priceList = (prices: UnitPrices): Record<string, number> =>
  Object.fromEntries(
    Object.entries(prices).map(([name, price]) => [name, Number(price)]),
  );

const measured = ({ input, cachedInput, output }: StepTokens) =>
  input === undefined || output === undefined
    ? {}
    : {
        measurements: {
          input_tokens: input,
          ...(cachedInput !== undefined && {
            cached_input_tokens: cachedInput,
          }),
          output_tokens: output,
        },
      };

/** MEX-13, MEX-14: what the sent call cost, from its reply and the reservation; never a read. */
export function chargeFor(
  prices: UnitPrices,
  reservedMicrousd: bigint,
  outcome: StepOutcome,
): Outcome {
  const { effectIds, usage, cost, status } = outcome.evidence ?? {
    effectIds: [],
    usage: {},
  };
  const conflicting = effectIds.length > 1;
  const effectId = readSoleEffectId(effectIds);
  const { costUsd, basis } = decideCharge(
    prices,
    reservedMicrousd,
    conflicting
      ? { usage: {} }
      : {
          usage,
          ...(cost !== undefined && { cost }),
          ...(status !== undefined && { status }),
          ...(effectId !== null && { effectId }),
        },
  );
  return {
    costUsd,
    basis,
    effectId,
    ...(conflicting && { contradictoryEffect: true as const }),
    ...measured(usage),
    priceList: priceList(prices),
  };
}
