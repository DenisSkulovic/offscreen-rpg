import type { PartialFacts, ProviderObservation } from './providers/openrouter/normalize.js';
import { normalizeGenerationLookup } from './providers/openrouter/normalize.js';

const MAX_LOOKUP_RESPONSE_BYTES = 65_536;

export type StoredClaimLookupTransport = (
  request: Readonly<{ url: string; signal: AbortSignal }>,
) => Promise<Readonly<{ status: number; text: string }>>;

export type StoredClaimLookupRequest = Readonly<{
  operationId: string;
  attemptId: string;
  issuer: string;
  externalGenerationId: string;
  expectedModel: string;
  expectedProvider: string;
  wireHash: string;
  partial: PartialFacts;
}>;

export function createStoredClaimLookup(
  transport: StoredClaimLookupTransport,
): (request: StoredClaimLookupRequest) => Promise<ProviderObservation> {
  return async (request) => {
    const url =
      `https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(request.externalGenerationId)}`;
    const { status, text } = await transport({
      url,
      signal: AbortSignal.timeout(20_000),
    });
    if (status !== 200 || text.length > MAX_LOOKUP_RESPONSE_BYTES) {
      throw new Error('lookup-refused');
    }
    const observation = normalizeGenerationLookup(text, {
      externalGenerationId: request.externalGenerationId,
      reportedModel: request.expectedModel,
      reportedProvider: request.expectedProvider,
      prior: request.partial,
    });
    if (observation.kind !== 'known-invalid') {
      throw new Error('lookup-refused');
    }
    return observation;
  };
}