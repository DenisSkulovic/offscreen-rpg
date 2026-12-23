import {
  buildRouteKey,
  type Route,
} from '../../allowance/meters/meter.rules.js';

/** The allocations in route order, so two spellings of one set compare equal, and the cap they sum to. */
export const toRouteOrder = <
  T extends {
    allocations: readonly (Route & { readonly maxMicrousd: bigint })[];
  },
>(
  input: T,
) => ({
  ...input,
  allocations: [...input.allocations].sort(
    (a, b) =>
      Number(buildRouteKey(a) > buildRouteKey(b)) -
      Number(buildRouteKey(a) < buildRouteKey(b)),
  ),
  capMicrousd: input.allocations.reduce((sum, a) => sum + a.maxMicrousd, 0n),
});
