import type { PreparedWire } from './step-invoker.js';

/** Whole micro-USD per million tokens, as decimal strings (MOD-39). */
export interface UnitPrices {
  readonly inputMicrousdPerMillionTokens: string;
  readonly outputMicrousdPerMillionTokens: string;
  /** The price of input read from the provider's cache; the input price when absent. */
  readonly cachedInputMicrousdPerMillionTokens?: string;
}

export interface QuoteBounds {
  /** The input-token ceiling; without one, the wire's byte length bounds the input. */
  readonly maxInputTokens?: number;
  readonly maxOutputTokens: number;
}

const roundedUp = (tokens: bigint, pricePerMillion: bigint): bigint =>
  (tokens * pricePerMillion + 999_999n) / 1_000_000n;

/** MOD-39: the micro-USD to reserve for one prepared wire at the route's prices and bounds. */
export function quoteMicrousd(
  prices: UnitPrices,
  bounds: QuoteBounds,
): (wire: Pick<PreparedWire, 'bytes'>) => bigint {
  const input = BigInt(prices.inputMicrousdPerMillionTokens);
  const output = BigInt(prices.outputMicrousdPerMillionTokens);
  const outputPart = roundedUp(BigInt(bounds.maxOutputTokens), output);
  return (wire) => {
    const size = wire.bytes.byteLength;
    const inputTokens = BigInt(Math.min(bounds.maxInputTokens ?? size, size));
    return roundedUp(inputTokens, input) + outputPart;
  };
}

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
