import type { UnitPrices } from './quote.rules.js';

/** MOD-40: OpenRouter's provider routing for exactly one provider, with an optional price cap. */
export function openRouterRouting(
  providerId: string,
  maxPrice?: UnitPrices,
): Readonly<Record<string, unknown>> {
  const usdPerMillion = (microusd: string): number => Number(microusd) / 1e6;
  return {
    only: [providerId],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
    ...(maxPrice && {
      max_price: {
        prompt: usdPerMillion(maxPrice.inputMicrousdPerMillionTokens),
        completion: usdPerMillion(maxPrice.outputMicrousdPerMillionTokens),
        request: 0,
      },
    }),
  };
}

/**
 * Spend safety (MOD-9): a funded step must never let the provider fall back to another route. Fallbacks must be
 * disabled, parameters required, data collection denied, zero data retention required and the provider allowlist
 * non-empty.
 */
export function requireStrictRouting(
  routing: Readonly<Record<string, unknown>>,
): void {
  const only = Array.isArray(routing.only) ? (routing.only as unknown[]) : [];
  const strict =
    routing.allow_fallbacks === false &&
    routing.require_parameters === true &&
    routing.data_collection === 'deny' &&
    routing.zdr === true &&
    only.length > 0 &&
    only.every((p) => typeof p === 'string' && p !== '');
  if (!strict) {
    throw new TypeError(
      'step invoker routing must set allow_fallbacks: false, require_parameters: true, data_collection: deny, zdr: true and a non-empty only list',
    );
  }
}
