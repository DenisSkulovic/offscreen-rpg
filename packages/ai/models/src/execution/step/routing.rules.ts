import type { UnitPrices } from './quote.rules.js';

/** OpenRouter's provider routing for exactly one provider, with an optional price cap (MOD-40, MOD-65, MOD-159, MOD-160). */
export function buildOpenRouterRouting(
  providerId: string,
  maxPrice?: UnitPrices,
): Readonly<Record<string, unknown>> {
  return {
    only: [providerId],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
    ...(maxPrice && {
      max_price: {
        prompt: toUsd(maxPrice.inputMicrousdPerMillionTokens),
        completion: toUsd(maxPrice.outputMicrousdPerMillionTokens),
        request: 0,
      },
    }),
  };
}

/** A funded step must never let the provider fall back to another route or keep its data (MOD-9, MOD-153 to MOD-156). */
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

function toUsd(microusd: string): number {
  return Number(microusd) / 1e6;
}
