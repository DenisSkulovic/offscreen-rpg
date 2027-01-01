import type { ModelSettings } from '../../schemas/model-settings.schema.js';

/**
 * OpenRouter's routing for a model: only its host, no fallback, no kept data and the highest prices
 * (MOD-9, MOD-40, MOD-65, MOD-153 to MOD-155, MOD-160).
 */
export function buildOpenRouterRouting({
  providerId,
  unitPrices,
}: ModelSettings): Readonly<Record<string, unknown>> {
  return {
    only: [providerId],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
    max_price: {
      prompt: toUsd(unitPrices.inputMicrousdPerMillionTokens),
      completion: toUsd(unitPrices.outputMicrousdPerMillionTokens),
      request: 0,
    },
  };
}

function toUsd(microusd: string): number {
  return Number(microusd) / 1e6;
}
