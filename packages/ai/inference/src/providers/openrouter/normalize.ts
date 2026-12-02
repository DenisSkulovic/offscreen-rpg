import { isPlainDataObject as isPlainObject } from '../../requests/data.js';
import {
  E1_RECIPE_REGISTRY,
} from '../../requests/recipe-contract.js';
import {
  boundResponseText,
  parseBoundedJson,
} from './decimal.js';
import { parseStoredContent } from './content.js';
import { resolveExternalGenerationId, routeMatches } from './identity.js';
import { parseCompletionMetering } from './metering.js';
import {
  ISSUER_ATTRIBUTABLE,
  buildKnownFacts,
  emptyPartial,
  freezePartial,
  knownInvalidObservation,
  partialFromMetering,
  unknownObservation,
  type ProviderObservation,
  type RecipeId,
  type StoredResult,
  type WirePhase,
} from './observation.js';

export { normalizeGenerationLookup } from './generation-lookup.js';

export type {
  GenerationLookupPriorEvidence,
  KnownFacts,
  KnownUsage,
  PartialFacts,
  ProviderObservation,
  RecipeId,
  StoredResult,
  StoredResultContent,
  WirePhase,
} from './observation.js';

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