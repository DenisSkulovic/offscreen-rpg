// What a sent call cost, stated at once from its reply (MEX-13, MEX-14).
import {
  chargeOf,
  type StepOutcome,
  type StepTokens,
  type UnitPrices,
} from '@offscreen/models/execution';
import type { Outcome } from '@offscreen/usage/composition';

/** The single provider identity of the reply, or none. */
const identityOf = (ids: readonly string[]) =>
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
): {
  readonly outcome: Extract<Outcome, { kind: 'charged' }>;
  /** The cost rated from the reply's token counts, when it states them. */
  readonly ratedUsd: string | undefined;
} {
  const { effectIds, usage, cost, status } = outcome.evidence ?? {
    effectIds: [],
    usage: {},
  };
  const conflicting = effectIds.length > 1;
  if (conflicting) {
    console.warn('model call: the reply named two provider ids');
  }
  const effectId = identityOf(effectIds);
  const { costUsd, basis, ratedUsd } = chargeOf(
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
    outcome: {
      kind: 'charged',
      costUsd,
      basis,
      effectId,
      ...(conflicting && { contradictoryEffect: true as const }),
      ...measured(usage),
      priceList: priceList(prices),
    },
    ratedUsd,
  };
}

/** Micro-USD as exact decimal USD. */
export const usdOf = (micro: bigint) => {
  const digits = micro.toString().padStart(7, '0');
  return `${digits.slice(0, -6)}.${digits.slice(-6)}000000`;
};
