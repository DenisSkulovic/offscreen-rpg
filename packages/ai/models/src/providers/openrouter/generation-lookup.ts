import { isPlainDataObject as isPlainObject } from '../../requests/data.js';
import {
  boundResponseText,
  numericLexemeAt,
  parseBoundedJson,
  parseNonnegativeCostLexeme,
} from './decimal.js';
import { isValidGenerationId, resolveExternalGenerationId } from './identity.js';
import {
  calculatedMicrousdFromUsage,
  isSafeNonnegativeInteger,
  readOptionalCount,
} from './metering.js';
import type {
  GenerationLookupPriorEvidence,
  KnownUsage,
  PartialFacts,
  ProviderObservation,
} from './observation.js';
import {
  buildKnownFacts,
  emptyPartial,
  knownInvalidObservation,
  partialFromMetering,
  type MeteringParseResult,
  unknownObservation,
} from './observation.js';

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