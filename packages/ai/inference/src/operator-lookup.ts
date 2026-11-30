import type { PartialFacts, ProviderObservation } from './providers/openrouter/normalize.js';
import { normalizeGenerationLookup } from './providers/openrouter/normalize.js';

const MAX_LOOKUP_RESPONSE_BYTES = 65_536;
const LOOKUP_DEADLINE_MS = 20_000;
const REGISTERED_ISSUER = 'openrouter:production';
const MAX_GENERATION_ID_BYTES = 256;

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
    // Registered issuer and claimed identity are checked before any transport.
    if (
      request.issuer !== REGISTERED_ISSUER ||
      typeof request.externalGenerationId !== 'string' ||
      request.externalGenerationId.length === 0 ||
      Buffer.byteLength(request.externalGenerationId, 'utf8') >
        MAX_GENERATION_ID_BYTES ||
      (request.partial.issuer !== null &&
        request.partial.issuer !== request.issuer) ||
      (request.partial.externalGenerationId !== null &&
        request.partial.externalGenerationId !== request.externalGenerationId)
    ) {
      throw new Error('lookup-refused');
    }
    const url =
      `https://openrouter.ai/api/v1/generation?id=${encodeURIComponent(request.externalGenerationId)}`;
    const { status, text } = await transport({
      url,
      signal: AbortSignal.timeout(LOOKUP_DEADLINE_MS),
    });
    if (
      status !== 200 ||
      typeof text !== 'string' ||
      Buffer.byteLength(text, 'utf8') > MAX_LOOKUP_RESPONSE_BYTES
    ) {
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