import type { ModelSettings } from '../../schemas/model-settings.schema.js';

/**
 * OpenRouter's routing for a model: only its host, no fallback and no kept data (MOD-9, MOD-40,
 * MOD-153 to MOD-155). A live request also carries the highest prices (MOD-65, MOD-160, MOD-184).
 */
export function buildOpenRouterRouting(
  { providerId, unitPrices }: ModelSettings,
  kind: 'live' | 'scripted',
): Readonly<Record<string, unknown>> {
  return {
    only: [providerId],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
    ...(kind === 'live' && {
      max_price: {
        prompt: toUsd(unitPrices.inputMicrousdPerMillionTokens),
        completion: toUsd(unitPrices.outputMicrousdPerMillionTokens),
        request: 0,
      },
    }),
  };
}

function toUsd(microusd: string): number {
  return Number(microusd) / 1e6;
}
