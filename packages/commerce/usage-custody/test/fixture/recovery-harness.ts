import type { TerminalEvidence, TrustedAuthority } from '../../src/contracts.js';
import {
  ATTEMPT_ID,
  dispatchTrustedAuthority,
  emptyPartialFields,
  openAiRouteAuthority,
  settlementStore,
} from './settlement-harness.js';

export function operatorAuthority(
  terminal: TerminalEvidence | null = null,
): TrustedAuthority {
  return {
    ...dispatchTrustedAuthority(),
    role: 'operator',
    verifyTerminal: async () => terminal,
  };
}

export function operatorClaimedStore() {
  const store = settlementStore();
  store.attempt = {
    ...store.attempt,
    state: 'uncertain',
    partialEvidence: {
      ...emptyPartialFields(),
      issuer: 'openai',
      externalGenerationId: 'fixture-generation-id',
      reportedModel: 'fixture-model-v1',
      reportedProvider: 'fixture-provider',
      inputTokens: null,
      generatedTokens: null,
      totalTokens: null,
    },
  };
  store.operation = {
    ...store.operation,
    state: 'uncertain',
    pendingRequests: 0n,
    pendingInputTokens: store.attempt.reservationInputTokens as bigint,
    pendingGeneratedTokens: store.attempt.reservationGeneratedTokens as bigint,
    pendingMicrousd: store.attempt.reservationMicrousd as bigint,
    pendingBackgroundJobs: 0n,
  };
  store.allocations = store.allocations.map((row) => ({
    ...row,
    state: 'uncertain',
  }));
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'e'.repeat(64),
  });
  return store;
}

export const OR_GEN = 'gen-if-e1-15-recovery-01';
export const OR_MODEL = 'openai/gpt-4o-mini';
export const OR_ISSUER = 'openrouter:production';

export function openAiOperator(): TrustedAuthority {
  return { ...operatorAuthority(), route: openAiRouteAuthority() };
}

export function orPartial(overrides: Record<string, unknown> = {}) {
  return {
    ...emptyPartialFields(),
    issuer: OR_ISSUER,
    externalGenerationId: OR_GEN,
    reportedModel: OR_MODEL,
    reportedProvider: 'OpenAI',
    ...overrides,
  };
}

export function orClaimedStore(
  options: {
    attemptPartial?: unknown;
    provenance?: unknown;
    claimIssuer?: string;
    attemptState?: string;
    dispatchHash?: string;
  } = {},
) {
  const store = operatorClaimedStore();
  store.attempt = {
    ...store.attempt,
    state: options.attemptState ?? 'uncertain',
    partialEvidence:
      'attemptPartial' in options ? options.attemptPartial : orPartial(),
    ...(options.dispatchHash === undefined
      ? {}
      : { dispatchHash: options.dispatchHash }),
  };
  store.claims = [
    {
      issuerNamespace: options.claimIssuer ?? OR_ISSUER,
      externalGenerationId: Buffer.from(OR_GEN, 'utf8'),
      legacyAttemptId: null,
      attemptId: ATTEMPT_ID,
      correlationHash: 'e'.repeat(64),
      provenance: options.provenance ?? null,
    },
  ];
  return store;
}
