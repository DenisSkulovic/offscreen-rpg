import type { ModelSettings } from '../../schemas/model-settings.schema.js';
import type { PreparedWire } from './step.types.js';

/** The micro-USD to reserve for one prepared wire at a model's prices and limits (MOD-39, MOD-63, MOD-64, MOD-158). */
export function quoteMicrousd({
  unitPrices,
  maxInputTokensPerStep,
  maxOutputTokensPerStep,
}: ModelSettings): (wire: Pick<PreparedWire, 'bytes'>) => bigint {
  const input = BigInt(unitPrices.inputMicrousdPerMillionTokens);
  const output = BigInt(unitPrices.outputMicrousdPerMillionTokens);
  const outputPart = roundUp(BigInt(maxOutputTokensPerStep), output);
  return (wire) => {
    const size = wire.bytes.byteLength;
    const inputTokens = BigInt(Math.min(maxInputTokensPerStep ?? size, size));
    return roundUp(inputTokens, input) + outputPart;
  };
}

function roundUp(tokens: bigint, pricePerMillion: bigint): bigint {
  return (tokens * pricePerMillion + 999_999n) / 1_000_000n;
}
