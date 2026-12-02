import { isPlainDataObject as isPlainObject } from '../../requests/data.js';
import {
  numericLexemeAt,
  parseNonnegativeCostLexeme,
} from './decimal.js';
import type { KnownUsage } from './observation.js';
import {
  emptyPartial,
  type MeteringParseResult,
} from './observation.js';

export const PROMPT_RATE_MICROUSD_PER_MILLION = 150_000n;
export const OUTPUT_RATE_MICROUSD_PER_MILLION = 600_000n;
export const CACHE_READ_RATE_MICROUSD_PER_MILLION = 75_000n;
export const TOKENS_PER_MILLION = 1_000_000n;

export function isSafeNonnegativeInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

export function ceilingDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function calculatedMicrousdFromUsage(usage: KnownUsage): string | null {
  if (usage.cachedRead === null || usage.cachedWrite === null) {
    return null;
  }
  const ordinaryInput =
    usage.inputTokens - usage.cachedRead - usage.cachedWrite;
  if (ordinaryInput < 0) {
    return null;
  }
  const amount =
    BigInt(ordinaryInput) * PROMPT_RATE_MICROUSD_PER_MILLION +
    BigInt(usage.cachedRead) * CACHE_READ_RATE_MICROUSD_PER_MILLION +
    BigInt(usage.cachedWrite) * PROMPT_RATE_MICROUSD_PER_MILLION +
    BigInt(usage.generatedTokens) * OUTPUT_RATE_MICROUSD_PER_MILLION;
  return ceilingDiv(amount, TOKENS_PER_MILLION).toString(10);
}

export function readOptionalCount(
  record: Record<string, unknown>,
  key: string,
): number | null {
  if (!Object.hasOwn(record, key)) {
    return null;
  }
  const value = record[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (!isSafeNonnegativeInteger(value)) {
    return null;
  }
  return value;
}

export function parseCompletionMetering(
  root: Record<string, unknown>,
  numericLexemes: ReadonlyMap<string, string>,
): MeteringParseResult {
  const partial = emptyPartial();

  const reportedModel =
    typeof root.model === 'string' && root.model.length > 0 ? root.model : null;
  const reportedProvider =
    typeof root.provider === 'string' && root.provider.length > 0
      ? root.provider
      : null;
  partial.reportedModel = reportedModel;
  partial.reportedProvider = reportedProvider;

  if (!isPlainObject(root.usage)) {
    return { kind: 'partial', partial };
  }
  const usageRecord = root.usage;

  const promptTokens = usageRecord.prompt_tokens;
  const completionTokens = usageRecord.completion_tokens;
  const totalTokens = usageRecord.total_tokens;

  partial.inputTokens = isSafeNonnegativeInteger(promptTokens) ? promptTokens : null;
  partial.generatedTokens = isSafeNonnegativeInteger(completionTokens)
    ? completionTokens
    : null;
  partial.totalTokens = isSafeNonnegativeInteger(totalTokens) ? totalTokens : null;

  const hasInput = isSafeNonnegativeInteger(promptTokens);
  const hasGenerated = isSafeNonnegativeInteger(completionTokens);
  const hasTotal = isSafeNonnegativeInteger(totalTokens);

  if (hasInput && hasGenerated && hasTotal) {
    if (promptTokens + completionTokens !== totalTokens) {
      partial.inputTokens = null;
      partial.generatedTokens = null;
      partial.totalTokens = null;
      return { kind: 'partial', partial };
    }
  }

  if (!hasInput || !hasGenerated || !hasTotal) {
    return { kind: 'partial', partial };
  }

  const resolvedPrompt = promptTokens as number;
  const resolvedCompletion = completionTokens as number;
  const resolvedTotal = totalTokens as number;

  let reasoningTokens: number | null = null;
  if (Object.hasOwn(usageRecord, 'completion_tokens_details')) {
    const details = usageRecord.completion_tokens_details;
    if (details !== null && details !== undefined) {
      if (!isPlainObject(details)) {
        return { kind: 'partial', partial };
      }
      if (Object.hasOwn(details, 'reasoning_tokens')) {
        const reasoning = details.reasoning_tokens;
        if (reasoning === null || reasoning === undefined) {
          reasoningTokens = null;
        } else if (!isSafeNonnegativeInteger(reasoning)) {
          return { kind: 'partial', partial };
        } else {
          reasoningTokens = reasoning;
        }
      }
    }
  }
  partial.reasoningTokens = reasoningTokens;

  if (reasoningTokens !== null && reasoningTokens > resolvedCompletion) {
    return { kind: 'partial', partial };
  }

  let cachedRead: number | null = null;
  let cachedWrite: number | null = null;
  if (Object.hasOwn(usageRecord, 'prompt_tokens_details')) {
    const details = usageRecord.prompt_tokens_details;
    if (details !== null && details !== undefined) {
      if (!isPlainObject(details)) {
        return { kind: 'partial', partial };
      }
      if (Object.hasOwn(details, 'cached_tokens')) {
        const cached = details.cached_tokens;
        if (cached === null || cached === undefined) {
          cachedRead = null;
        } else if (!isSafeNonnegativeInteger(cached)) {
          return { kind: 'partial', partial };
        } else {
          cachedRead = cached;
        }
      }
      if (Object.hasOwn(details, 'cache_write_tokens')) {
        const cacheWrite = details.cache_write_tokens;
        if (cacheWrite === null || cacheWrite === undefined) {
          cachedWrite = null;
        } else if (!isSafeNonnegativeInteger(cacheWrite)) {
          return { kind: 'partial', partial };
        } else {
          cachedWrite = cacheWrite;
        }
      }
    }
  }

  if (cachedRead !== null && cachedWrite !== null) {
    if (cachedRead + cachedWrite > resolvedPrompt) {
      return { kind: 'partial', partial };
    }
  }

  partial.cachedRead = cachedRead;
  partial.cachedWrite = cachedWrite;

  const costLexeme = numericLexemeAt(numericLexemes, 'usage.cost');
  if (costLexeme === undefined) {
    return { kind: 'partial', partial };
  }

  const costResult = parseNonnegativeCostLexeme(costLexeme);
  if (costResult.kind !== 'valid') {
    return { kind: 'partial', partial };
  }

  partial.costLexeme = costLexeme;
  partial.chargedMicrousd = costResult.chargedMicrousd.toString(10);

  const usage: KnownUsage = {
    inputTokens: resolvedPrompt,
    generatedTokens: resolvedCompletion,
    totalTokens: resolvedTotal,
    reasoningTokens,
    cachedRead,
    cachedWrite,
    costLexeme,
    chargedMicrousd: costResult.chargedMicrousd.toString(10),
    calculatedMicrousd: calculatedMicrousdFromUsage({
      inputTokens: resolvedPrompt,
      generatedTokens: resolvedCompletion,
      totalTokens: resolvedTotal,
      reasoningTokens,
      cachedRead,
      cachedWrite,
      costLexeme,
      chargedMicrousd: costResult.chargedMicrousd.toString(10),
      calculatedMicrousd: null,
    }),
  };

  if (reasoningTokens !== null && reasoningTokens > 0) {
    return { kind: 'reasoning-unexpected', usage };
  }

  if (reportedModel === null || reportedProvider === null) {
    return { kind: 'partial', partial };
  }

  return { kind: 'complete', usage };
}