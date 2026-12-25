import type { PreparedWire } from './step.types.js';

/** Whole micro-USD per million tokens, as decimal strings (MOD-157). */
export interface UnitPrices {
  readonly inputMicrousdPerMillionTokens: string;
  readonly outputMicrousdPerMillionTokens: string;
  /** The price of input read from the provider's cache; the input price when absent (MOD-164). */
  readonly cachedInputMicrousdPerMillionTokens?: string;
}

export interface QuoteBounds {
  /** The input-token ceiling; without one, the wire's byte length bounds the input (MOD-63, MOD-158). */
  readonly maxInputTokens?: number;
  readonly maxOutputTokens: number;
}

/** The micro-USD to reserve for one prepared wire at the route's prices and bounds (MOD-39, MOD-64). */
export function quoteMicrousd(
  prices: UnitPrices,
  bounds: QuoteBounds,
): (wire: Pick<PreparedWire, 'bytes'>) => bigint {
  const input = BigInt(prices.inputMicrousdPerMillionTokens);
  const output = BigInt(prices.outputMicrousdPerMillionTokens);
  const outputPart = roundUp(BigInt(bounds.maxOutputTokens), output);
  return (wire) => {
    const size = wire.bytes.byteLength;
    const inputTokens = BigInt(Math.min(bounds.maxInputTokens ?? size, size));
    return roundUp(inputTokens, input) + outputPart;
  };
}

function roundUp(tokens: bigint, pricePerMillion: bigint): bigint {
  return (tokens * pricePerMillion + 999_999n) / 1_000_000n;
}
