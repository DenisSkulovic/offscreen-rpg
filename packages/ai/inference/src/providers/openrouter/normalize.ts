import { canonicalJson } from '../../requests/canonical-json.js';
import {
  E1_RECIPE_REGISTRY,
  isToolCallId,
  validateReadArguments,
} from '../../requests/recipe-contract.js';
import {
  boundResponseText,
  numericLexemeAt,
  parseBoundedJson,
  parseNonnegativeCostLexeme,
} from './decimal.js';

const textEncoder = new TextEncoder();

const ISSUER_ATTRIBUTABLE = 'openrouter:production' as const;
const EXPECTED_MODEL = 'openai/gpt-4o-mini';
const EXPECTED_PROVIDER = 'OpenAI';
const MAX_GENERATION_ID_UTF8_BYTES = 256;
const MAX_TOOL_ARGS_UTF8_BYTES = 1024;
const MAX_TERMINAL_UTF8_BYTES = 8192;

const PROMPT_RATE_MICROUSD_PER_MILLION = 150_000n;
const OUTPUT_RATE_MICROUSD_PER_MILLION = 600_000n;
const CACHE_READ_RATE_MICROUSD_PER_MILLION = 75_000n;
const TOKENS_PER_MILLION = 1_000_000n;

export type WirePhase = 'tool' | 'terminal';
export type RecipeId = 'direct.v1' | 'read-then-result.v1';

export type KnownUsage = Readonly<{
  inputTokens: number;
  generatedTokens: number;
  totalTokens: number;
  reasoningTokens: number | null;
  cachedRead: number | null;
  cachedWrite: number | null;
  costLexeme: string;
  chargedMicrousd: string;
  calculatedMicrousd: string | null;
}>;

export type KnownFacts = KnownUsage &
  Readonly<{
    issuer: string;
    externalGenerationId: string;
    reportedModel: string;
    reportedProvider: string;
  }>;

export type PartialFacts = Readonly<{
  issuer: string | null;
  externalGenerationId: string | null;
  reportedModel: string | null;
  reportedProvider: string | null;
  inputTokens: number | null;
  generatedTokens: number | null;
  totalTokens: number | null;
  reasoningTokens: number | null;
  cachedRead: number | null;
  cachedWrite: number | null;
  costLexeme: string | null;
  chargedMicrousd: string | null;
  calculatedMicrousd: string | null;
}>;

export type StoredResultContent =
  | Readonly<{
      type: 'text';
      text: string;
    }>
  | Readonly<{
      type: 'tool-call';
      toolCallId: string;
      toolName: 'read_source';
      input: string;
    }>;

export type StoredResult = Readonly<{
  phase: WirePhase;
  content: readonly [StoredResultContent];
  finishReason: 'stop' | 'tool-calls';
  usage: KnownUsage;
}>;

export type ProviderObservation =
  | Readonly<{ kind: 'known-valid'; facts: KnownFacts; result: StoredResult }>
  | Readonly<{ kind: 'known-invalid'; facts: KnownFacts; code: 'provider-invalid' }>
  | Readonly<{
      kind: 'unknown';
      issuer: typeof ISSUER_ATTRIBUTABLE;
      externalGenerationId: string | null;
      partial: PartialFacts;
      code: 'provider-unknown';
    }>;

export type GenerationLookupPriorEvidence = Readonly<{
  externalGenerationId: string;
  reportedModel: string;
  reportedProvider: string;
  prior: PartialFacts;
}>;

type MutablePartialFacts = {
  issuer: string | null;
  externalGenerationId: string | null;
  reportedModel: string | null;
  reportedProvider: string | null;
  inputTokens: number | null;
  generatedTokens: number | null;
  totalTokens: number | null;
  reasoningTokens: number | null;
  cachedRead: number | null;
  cachedWrite: number | null;
  costLexeme: string | null;
  chargedMicrousd: string | null;
  calculatedMicrousd: string | null;
};

const EMPTY_PARTIAL: MutablePartialFacts = {
  issuer: null,
  externalGenerationId: null,
  reportedModel: null,
  reportedProvider: null,
  inputTokens: null,
  generatedTokens: null,
  totalTokens: null,
  reasoningTokens: null,
  cachedRead: null,
  cachedWrite: null,
  costLexeme: null,
  chargedMicrousd: null,
  calculatedMicrousd: null,
};

function utf8ByteLength(value: string): number {
  return textEncoder.encode(value).length;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasForbiddenGenerationControl(value: string): boolean {
  for (let index = 0; index < value.length; ) {
    const code = value.charCodeAt(index);
    let codePoint = code;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      codePoint = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      index += 2;
    } else {
      index += 1;
    }
    if (
      (codePoint >= 0x0 && codePoint <= 0x1f) ||
      codePoint === 0x7f ||
      (codePoint >= 0x80 && codePoint <= 0x9f)
    ) {
      return true;
    }
  }
  return false;
}

function isValidGenerationId(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) {
    return false;
  }
  if (hasForbiddenGenerationControl(value)) {
    return false;
  }
  return utf8ByteLength(value) <= MAX_GENERATION_ID_UTF8_BYTES;
}

function isSafeNonnegativeInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= Number.MAX_SAFE_INTEGER
  );
}

function ceilingDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function calculatedMicrousdFromUsage(usage: KnownUsage): string | null {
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

function emptyPartial(): MutablePartialFacts {
  return { ...EMPTY_PARTIAL };
}

function freezePartial(partial: MutablePartialFacts): PartialFacts {
  return { ...partial };
}

function partialFromMetering(
  root: Record<string, unknown>,
  metering: MeteringParseResult,
  identity: Readonly<{
    externalGenerationId: string | null;
  }>,
): PartialFacts {
  const issuer = ISSUER_ATTRIBUTABLE;
  if (metering.kind === 'partial') {
  const merged = { ...metering.partial };
    merged.issuer = issuer;
    merged.externalGenerationId = identity.externalGenerationId;
    return freezePartial(merged);
  }
  const usage = metering.usage;
  return freezePartial({
    issuer,
    externalGenerationId: identity.externalGenerationId,
    reportedModel: typeof root.model === 'string' ? root.model : null,
    reportedProvider: typeof root.provider === 'string' ? root.provider : null,
    inputTokens: usage.inputTokens,
    generatedTokens: usage.generatedTokens,
    totalTokens: usage.totalTokens,
    reasoningTokens: usage.reasoningTokens,
    cachedRead: usage.cachedRead,
    cachedWrite: usage.cachedWrite,
    costLexeme: usage.costLexeme,
    chargedMicrousd: usage.chargedMicrousd,
    calculatedMicrousd: usage.calculatedMicrousd,
  });
}

function unknownObservation(
  externalGenerationId: string | null,
  partial: PartialFacts,
): ProviderObservation {
  const boundPartial = freezePartial({
    ...partial,
    issuer: ISSUER_ATTRIBUTABLE,
    externalGenerationId,
  });
  return {
    kind: 'unknown',
    issuer: ISSUER_ATTRIBUTABLE,
    externalGenerationId,
    partial: boundPartial,
    code: 'provider-unknown',
  };
}

function knownInvalidObservation(facts: KnownFacts): ProviderObservation {
  return { kind: 'known-invalid', facts, code: 'provider-invalid' };
}

type MeteringParseResult =
  | { kind: 'complete'; usage: KnownUsage }
  | { kind: 'reasoning-unexpected'; usage: KnownUsage }
  | { kind: 'partial'; partial: MutablePartialFacts };

function resolveExternalGenerationId(
  bodyId: unknown,
  observedGenerationHeader: string | null,
): { id: string | null; conflict: boolean } {
  const headerValid =
    observedGenerationHeader !== null &&
    isValidGenerationId(observedGenerationHeader)
      ? observedGenerationHeader
      : null;
  const bodyValid = isValidGenerationId(bodyId) ? bodyId : null;

  if (headerValid !== null && bodyValid !== null && headerValid !== bodyValid) {
    return { id: null, conflict: true };
  }
  if (headerValid !== null) {
    return { id: headerValid, conflict: false };
  }
  if (bodyValid !== null) {
    return { id: bodyValid, conflict: false };
  }
  return { id: null, conflict: false };
}

function readOptionalCount(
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

function parseCompletionMetering(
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

function buildKnownFacts(
  externalGenerationId: string,
  usage: KnownUsage,
  reportedModel: string,
  reportedProvider: string,
): KnownFacts {
  return {
    issuer: ISSUER_ATTRIBUTABLE,
    externalGenerationId,
    reportedModel,
    reportedProvider,
    ...usage,
  };
}

function validateTerminalSchema(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  const keys = Object.keys(value);
  if (keys.length !== 1 || !Object.hasOwn(value, 'answer')) {
    return false;
  }
  return typeof value.answer === 'string';
}

type ContentParseResult =
  | {
      kind: 'valid';
      phase: WirePhase;
      content: StoredResultContent;
      finishReason: 'stop' | 'tool-calls';
    }
  | { kind: 'invalid' };

function parseStoredContent(
  root: Record<string, unknown>,
  expectedPhase: WirePhase,
): ContentParseResult {
  if (!Array.isArray(root.choices) || root.choices.length !== 1) {
    return { kind: 'invalid' };
  }
  const choice = root.choices[0];
  if (!isPlainObject(choice)) {
    return { kind: 'invalid' };
  }

  const finishReason = choice.finish_reason;
  if (typeof finishReason !== 'string') {
    return { kind: 'invalid' };
  }

  if (!isPlainObject(choice.message)) {
    return { kind: 'invalid' };
  }
  const message = choice.message;

  if (
    Object.hasOwn(message, 'refusal') &&
    message.refusal !== null &&
    message.refusal !== undefined &&
    message.refusal !== ''
  ) {
    return { kind: 'invalid' };
  }

  if (expectedPhase === 'tool') {
    if (finishReason !== 'tool_calls') {
      return { kind: 'invalid' };
    }
    if (
      Object.hasOwn(message, 'content') &&
      message.content !== null &&
      message.content !== undefined &&
      message.content !== ''
    ) {
      return { kind: 'invalid' };
    }
    if (!Array.isArray(message.tool_calls) || message.tool_calls.length !== 1) {
      return { kind: 'invalid' };
    }
    const toolCall = message.tool_calls[0];
    if (!isPlainObject(toolCall)) {
      return { kind: 'invalid' };
    }
    if (toolCall.type !== 'function' || !isPlainObject(toolCall.function)) {
      return { kind: 'invalid' };
    }
    if (!isToolCallId(toolCall.id) || typeof toolCall.id !== 'string') {
      return { kind: 'invalid' };
    }
    const toolCallId = toolCall.id;
    if (toolCall.function.name !== 'read_source') {
      return { kind: 'invalid' };
    }
    if (typeof toolCall.function.arguments !== 'string') {
      return { kind: 'invalid' };
    }
    if (utf8ByteLength(toolCall.function.arguments) > MAX_TOOL_ARGS_UTF8_BYTES) {
      return { kind: 'invalid' };
    }
    let parsedArgs: unknown;
    try {
      parsedArgs = parseBoundedJson(toolCall.function.arguments).value;
    } catch {
      return { kind: 'invalid' };
    }
    if (!validateReadArguments(parsedArgs)) {
      return { kind: 'invalid' };
    }
    let canonicalArgs: string;
    try {
      canonicalArgs = canonicalJson(parsedArgs);
    } catch {
      return { kind: 'invalid' };
    }
    if (utf8ByteLength(canonicalArgs) > MAX_TOOL_ARGS_UTF8_BYTES) {
      return { kind: 'invalid' };
    }
    return {
      kind: 'valid',
      phase: 'tool',
      content: {
        type: 'tool-call',
        toolCallId,
        toolName: 'read_source',
        input: canonicalArgs,
      },
      finishReason: 'tool-calls',
    };
  }

  if (expectedPhase === 'terminal') {
    if (finishReason !== 'stop') {
      return { kind: 'invalid' };
    }
    if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
      return { kind: 'invalid' };
    }
    if (typeof message.content !== 'string') {
      return { kind: 'invalid' };
    }
    if (utf8ByteLength(message.content) > MAX_TERMINAL_UTF8_BYTES) {
      return { kind: 'invalid' };
    }
    let parsedContent: unknown;
    try {
      parsedContent = parseBoundedJson(message.content).value;
    } catch {
      return { kind: 'invalid' };
    }
    if (!validateTerminalSchema(parsedContent)) {
      return { kind: 'invalid' };
    }
    let canonicalText: string;
    try {
      canonicalText = canonicalJson(parsedContent);
    } catch {
      return { kind: 'invalid' };
    }
    if (utf8ByteLength(canonicalText) > MAX_TERMINAL_UTF8_BYTES) {
      return { kind: 'invalid' };
    }
    return {
      kind: 'valid',
      content: { type: 'text', text: canonicalText },
      phase: 'terminal',
      finishReason: 'stop',
    };
  }

  return { kind: 'invalid' };
}

function routeMatches(reportedModel: string, reportedProvider: string): boolean {
  return reportedModel === EXPECTED_MODEL && reportedProvider === EXPECTED_PROVIDER;
}

export function normalizeCompletion(
  rawText: string,
  observedGenerationHeader: string | null,
  expectedPhase: WirePhase,
  recipe: RecipeId,
): ProviderObservation {
  if (
    recipe !== 'direct.v1' &&
    recipe !== 'read-then-result.v1' &&
    !E1_RECIPE_REGISTRY.recipes.some((entry) => entry.id === recipe)
  ) {
    return unknownObservation(null, emptyPartial());
  }

  if (expectedPhase === 'tool' && recipe === 'direct.v1') {
    return unknownObservation(null, emptyPartial());
  }

  let parsedRoot: Record<string, unknown>;
  let numericLexemes: ReadonlyMap<string, string>;
  try {
    boundResponseText(rawText);
    const parsed = parseBoundedJson(rawText);
    if (!isPlainObject(parsed.value)) {
      return unknownObservation(null, emptyPartial());
    }
    parsedRoot = parsed.value;
    numericLexemes = parsed.numericLexemes;
  } catch {
    return unknownObservation(null, emptyPartial());
  }

  const identity = resolveExternalGenerationId(
    parsedRoot.id,
    observedGenerationHeader,
  );
  if (identity.conflict || identity.id === null) {
    const metering = parseCompletionMetering(parsedRoot, numericLexemes);
    return unknownObservation(
      null,
      partialFromMetering(parsedRoot, metering, { externalGenerationId: null }),
    );
  }

  const metering = parseCompletionMetering(parsedRoot, numericLexemes);
  if (metering.kind === 'partial') {
    const merged = { ...metering.partial };
    merged.issuer = ISSUER_ATTRIBUTABLE;
    merged.externalGenerationId = identity.id;
    return unknownObservation(identity.id, freezePartial(merged));
  }

  const reportedModel = parsedRoot.model;
  const reportedProvider = parsedRoot.provider;
  if (
    typeof reportedModel !== 'string' ||
    typeof reportedProvider !== 'string'
  ) {
    return unknownObservation(
      identity.id,
      partialFromMetering(parsedRoot, metering, {
        externalGenerationId: identity.id,
      }),
    );
  }

  const facts = buildKnownFacts(
    identity.id,
    metering.usage,
    reportedModel,
    reportedProvider,
  );

  if (metering.kind === 'reasoning-unexpected') {
    return knownInvalidObservation(facts);
  }

  if (metering.kind !== 'complete') {
    return unknownObservation(identity.id, freezePartial(emptyPartial()));
  }

  const routeOk = routeMatches(reportedModel, reportedProvider);
  const content = parseStoredContent(parsedRoot, expectedPhase);

  if (!routeOk || content.kind === 'invalid') {
    return knownInvalidObservation(facts);
  }

  const result: StoredResult = {
    phase: expectedPhase,
    content: [content.content],
    finishReason: content.finishReason,
    usage: metering.usage,
  };

  return { kind: 'known-valid', facts, result };
}

function lookupPayloadRoot(value: unknown): Record<string, unknown> | null {
  if (!isPlainObject(value)) {
    return null;
  }
  if (isPlainObject(value.data)) {
    return value.data;
  }
  return value;
}

function readLookupCount(
  record: Record<string, unknown>,
  keys: readonly string[],
): number | null {
  for (const key of keys) {
    if (!Object.hasOwn(record, key)) {
      continue;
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
  return null;
}

function parseLookupMetering(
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

  const promptTokens = readLookupCount(root, [
    'native_tokens_prompt',
    'native_tokens_in',
  ]);
  const completionTokens = readLookupCount(root, [
    'native_tokens_completion',
    'native_tokens_out',
  ]);
  const totalTokens = readLookupCount(root, ['total_tokens', 'native_tokens_total']);

  if (promptTokens !== null) {
    partial.inputTokens = promptTokens;
  }
  if (completionTokens !== null) {
    partial.generatedTokens = completionTokens;
  }
  if (totalTokens !== null) {
    partial.totalTokens = totalTokens;
  }

  if (promptTokens !== null && completionTokens !== null && totalTokens !== null) {
    if (promptTokens + completionTokens !== totalTokens) {
      partial.inputTokens = null;
      partial.generatedTokens = null;
      partial.totalTokens = null;
      return { kind: 'partial', partial };
    }
  }

  if (promptTokens === null || completionTokens === null) {
    return { kind: 'partial', partial };
  }

  const resolvedPrompt = promptTokens;
  const resolvedCompletion = completionTokens;
  const resolvedTotal = totalTokens ?? promptTokens + completionTokens;
  if (totalTokens === null) {
    partial.totalTokens = resolvedTotal;
  }

  const reasoningTokens = readOptionalCount(root, 'native_tokens_reasoning');
  partial.reasoningTokens = reasoningTokens;
  if (reasoningTokens !== null && reasoningTokens > resolvedCompletion) {
    return { kind: 'partial', partial };
  }

  const cachedRead = readOptionalCount(root, 'native_tokens_cached');
  partial.cachedRead = cachedRead;
  partial.cachedWrite = null;

  const costLexeme =
    numericLexemeAt(numericLexemes, 'total_cost') ??
    numericLexemeAt(numericLexemes, 'data.total_cost');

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
    cachedWrite: null,
    costLexeme,
    chargedMicrousd: costResult.chargedMicrousd.toString(10),
    calculatedMicrousd: calculatedMicrousdFromUsage({
      inputTokens: resolvedPrompt,
      generatedTokens: resolvedCompletion,
      totalTokens: resolvedTotal,
      reasoningTokens,
      cachedRead,
      cachedWrite: null,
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

const PARTIAL_COMPARE_KEYS = [
  'issuer',
  'externalGenerationId',
  'reportedModel',
  'reportedProvider',
  'inputTokens',
  'generatedTokens',
  'totalTokens',
  'reasoningTokens',
  'cachedRead',
  'cachedWrite',
  'costLexeme',
  'chargedMicrousd',
  'calculatedMicrousd',
] as const satisfies ReadonlyArray<keyof PartialFacts>;

function priorFieldsCompatible(
  prior: PartialFacts,
  returned: PartialFacts,
): boolean {
  for (const key of PARTIAL_COMPARE_KEYS) {
    const expected = prior[key];
    if (expected === null) {
      continue;
    }
    if (returned[key] !== expected) {
      return false;
    }
  }
  return true;
}

export function normalizeGenerationLookup(
  rawText: string,
  priorEvidence: GenerationLookupPriorEvidence,
): ProviderObservation {
  if (!isValidGenerationId(priorEvidence.externalGenerationId)) {
    return unknownObservation(null, emptyPartial());
  }

  let parsedRoot: Record<string, unknown>;
  let numericLexemes: ReadonlyMap<string, string>;
  try {
    boundResponseText(rawText);
    const parsed = parseBoundedJson(rawText);
    const root = lookupPayloadRoot(parsed.value);
    if (root === null) {
      return unknownObservation(null, emptyPartial());
    }
    parsedRoot = root;
    numericLexemes = parsed.numericLexemes;
  } catch {
    return unknownObservation(null, emptyPartial());
  }

  const identity = resolveExternalGenerationId(parsedRoot.id, null);
  const metering = parseLookupMetering(parsedRoot, numericLexemes);
  if (
    identity.id === null ||
    identity.id !== priorEvidence.externalGenerationId
  ) {
    return unknownObservation(
      null,
      partialFromMetering(parsedRoot, metering, { externalGenerationId: null }),
    );
  }

  const returnedPartial = partialFromMetering(parsedRoot, metering, {
    externalGenerationId: identity.id,
  });

  if (metering.kind === 'partial') {
    return unknownObservation(identity.id, returnedPartial);
  }

  const reportedModel = parsedRoot.model;
  const reportedProvider = parsedRoot.provider;
  if (
    typeof reportedModel !== 'string' ||
    typeof reportedProvider !== 'string' ||
    reportedModel !== priorEvidence.reportedModel ||
    reportedProvider !== priorEvidence.reportedProvider
  ) {
    return unknownObservation(identity.id, returnedPartial);
  }

  if (metering.kind !== 'complete' && metering.kind !== 'reasoning-unexpected') {
    return unknownObservation(identity.id, returnedPartial);
  }

  if (!priorFieldsCompatible(priorEvidence.prior, returnedPartial)) {
    return unknownObservation(identity.id, returnedPartial);
  }

  if (metering.kind === 'reasoning-unexpected') {
    const facts = buildKnownFacts(
      identity.id,
      metering.usage,
      reportedModel,
      reportedProvider,
    );
    return knownInvalidObservation(facts);
  }

  if (metering.kind !== 'complete') {
    return unknownObservation(identity.id, returnedPartial);
  }

  const facts = buildKnownFacts(
    identity.id,
    metering.usage,
    reportedModel,
    reportedProvider,
  );

  return knownInvalidObservation(facts);
}
