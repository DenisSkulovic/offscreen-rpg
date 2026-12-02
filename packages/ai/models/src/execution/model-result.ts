import type {
  LanguageModelV4GenerateResult,
} from '@ai-sdk/provider';

import type { KnownUsage, StoredResult, StoredResultContent } from '../providers/openrouter/normalize.js';
import { isToolCallId, validateReadArguments } from '../requests/recipe-contract.js';
import type { WirePhase } from '../requests/wire.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateTerminalAnswerShape(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) return false;
    const keys = Object.keys(parsed);
    return keys.length === 1 && typeof parsed.answer === 'string';
  } catch {
    return false;
  }
}

export function storedResultDeliverable(result: StoredResult, expectedPhase: WirePhase): boolean {
  if (result.phase !== expectedPhase) return false;
  if (result.content.length !== 1) return false;
  const item = result.content[0];
  if (item === undefined) return false;
  if (expectedPhase === 'terminal') {
    if (item.type !== 'text') return false;
    if (result.finishReason !== 'stop') return false;
    return validateTerminalAnswerShape(item.text);
  }
  if (expectedPhase === 'tool') {
    if (item.type !== 'tool-call') return false;
    if (result.finishReason !== 'tool-calls') return false;
    if (item.toolName !== 'read_source') return false;
    if (!isToolCallId(item.toolCallId)) return false;
    try {
      return validateReadArguments(JSON.parse(item.input));
    } catch {
      return false;
    }
  }
  return false;
}

function mapStoredContent(
  item: StoredResultContent,
): LanguageModelV4GenerateResult['content'][number] {
  if (item.type === 'text') {
    return { type: 'text', text: item.text };
  }
  return {
    type: 'tool-call',
    toolCallId: item.toolCallId,
    toolName: item.toolName,
    input: JSON.parse(item.input),
  };
}

function mapUsage(usage: KnownUsage): LanguageModelV4GenerateResult['usage'] {
  const cacheRead =
    usage.cachedRead === null ? undefined : usage.cachedRead;
  const cacheWrite =
    usage.cachedWrite === null ? undefined : usage.cachedWrite;
  let noCache: number | undefined;
  if (usage.cachedRead !== null && usage.cachedWrite !== null) {
    noCache = usage.inputTokens - usage.cachedRead - usage.cachedWrite;
  }
  const reasoning =
    usage.reasoningTokens === null ? undefined : usage.reasoningTokens;
  let text: number | undefined;
  if (usage.reasoningTokens !== null) {
    text = usage.generatedTokens - usage.reasoningTokens;
  }
  return {
    inputTokens: {
      total: usage.inputTokens,
      noCache,
      cacheRead,
      cacheWrite,
    },
    outputTokens: {
      total: usage.generatedTokens,
      text,
      reasoning,
    },
  };
}

export function mapStoredResultToV4(result: StoredResult): LanguageModelV4GenerateResult {
  const unified =
    result.finishReason === 'tool-calls' ? 'tool-calls' : 'stop';
  return {
    content: result.content.map((entry) => mapStoredContent(entry)),
    finishReason: { unified, raw: undefined },
    usage: mapUsage(result.usage),
    warnings: [],
  };
}