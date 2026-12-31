import type { Route } from '../../allowance/meters/meter.rules.js';
import { buildRouteKey } from '../../allowance/meters/meter.rules.js';

/** The most an operation asks to spend on one route. */
export type RequestedAllocation = Route & { readonly maxMicrousd: bigint };

export interface RequestedRoutes {
  readonly allocations: readonly RequestedAllocation[];
}

/** The allocations in route order, so two spellings of one set compare equal, and the cap they sum to (USG-66). */
export function toRouteOrder<Input extends RequestedRoutes>(
  input: Input,
): Input & RequestedRoutes & { readonly capMicrousd: bigint } {
  return {
    ...input,
    allocations: [...input.allocations].sort(
      (first, second) =>
        Number(buildRouteKey(first) > buildRouteKey(second)) -
        Number(buildRouteKey(first) < buildRouteKey(second)),
    ),
    capMicrousd: input.allocations.reduce(
      (sum, { maxMicrousd }) => sum + maxMicrousd,
      0n,
    ),
  };
}
