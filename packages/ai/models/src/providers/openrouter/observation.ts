export const ISSUER_ATTRIBUTABLE = 'openrouter:production' as const;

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

export type MeteringParseResult =
  | { kind: 'complete'; usage: KnownUsage }
  | { kind: 'reasoning-unexpected'; usage: KnownUsage }
  | { kind: 'partial'; partial: MutablePartialFacts };

export const EMPTY_PARTIAL: MutablePartialFacts = {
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

export function emptyPartial(): MutablePartialFacts {
  return { ...EMPTY_PARTIAL };
}

export function freezePartial(partial: MutablePartialFacts): PartialFacts {
  return { ...partial };
}

export function partialFromMetering(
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

export function unknownObservation(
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

export function knownInvalidObservation(facts: KnownFacts): ProviderObservation {
  return { kind: 'known-invalid', facts, code: 'provider-invalid' };
}

export function buildKnownFacts(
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