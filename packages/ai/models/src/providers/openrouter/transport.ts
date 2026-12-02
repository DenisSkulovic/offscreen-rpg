import {
  boundResponseBody,
  MAX_RESPONSE_BODY_BYTES,
} from './decimal.js';
import {
  normalizeCompletion,
  type PartialFacts,
  type ProviderObservation,
  type RecipeId,
  type WirePhase,
} from './normalize.js';
import { inferenceRoute } from '../../routing/route.js';

const TRANSPORT_DEADLINE_MS = 20_000;
const ISSUER_ATTRIBUTABLE = 'openrouter:production' as const;

const EMPTY_PARTIAL: PartialFacts = {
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

export type CompletionTransportInput = Readonly<{
  body: string;
  expectedPhase: WirePhase;
  recipe: RecipeId;
  timeoutMs: number;
  signal?: AbortSignal;
}>;

export type BoundedTransportTiming = Readonly<{
  durationMs: number;
}>;

export type CompletionTransportResult = Readonly<{
  observation: ProviderObservation;
  httpStatus: number | null;
  timing: BoundedTransportTiming;
}>;

function emptyUnknownObservation(): ProviderObservation {
  return {
    kind: 'unknown',
    issuer: ISSUER_ATTRIBUTABLE,
    externalGenerationId: null,
    partial: { ...EMPTY_PARTIAL },
    code: 'provider-unknown',
  };
}

function hasCompleteKnownMetering(observation: ProviderObservation): boolean {
  return (
    observation.kind === 'known-valid' || observation.kind === 'known-invalid'
  );
}

function isValidTransportTimeoutMs(timeoutMs: number): boolean {
  return (
    Number.isSafeInteger(timeoutMs) &&
    timeoutMs > 0 &&
    timeoutMs <= TRANSPORT_DEADLINE_MS
  );
}

function boundedDurationMs(startedAtMs: number, endedAtMs: number): number {
  const raw = Math.round(endedAtMs - startedAtMs);
  if (!Number.isFinite(raw) || raw < 0) {
    return 0;
  }
  return Math.min(raw, TRANSPORT_DEADLINE_MS);
}

function readGenerationHeader(response: Response): string | null {
  const header = response.headers.get('x-generation-id');
  if (header === null || header === '') {
    return null;
  }
  return header;
}

async function readBoundedResponseBody(
  response: Response,
): Promise<string | null> {
  if (response.body === null) {
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      const value = chunk.value;
      if (value === undefined) {
        continue;
      }
      total += value.byteLength;
      if (total > MAX_RESPONSE_BODY_BYTES) {
        return null;
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return boundResponseBody(merged);
  } catch {
    return null;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // static outcome only
    }
    reader.releaseLock();
  }
}

function applyHttpStatusPolicy(
  observation: ProviderObservation,
  httpStatus: number,
): ProviderObservation {
  if (httpStatus >= 200 && httpStatus <= 299) {
    return observation;
  }
  if (hasCompleteKnownMetering(observation)) {
    return observation;
  }
  if (observation.kind === 'unknown') {
    return observation;
  }
  return emptyUnknownObservation();
}

export function createTransport(fetchFn: typeof fetch, credential: string) {
  return async function postCompletion(
    input: CompletionTransportInput,
  ): Promise<CompletionTransportResult> {
    const startedAtMs = performance.now();
    let httpStatus: number | null = null;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const onCallerAbort = (): void => {
      controller.abort();
    };

    if (input.signal !== undefined) {
      if (input.signal.aborted) {
        controller.abort();
      } else {
        input.signal.addEventListener('abort', onCallerAbort, { once: true });
      }
    }

    const finish = (
      observation: ProviderObservation,
      status: number | null,
    ): CompletionTransportResult => ({
      observation,
      httpStatus: status,
      timing: {
        durationMs: boundedDurationMs(startedAtMs, performance.now()),
      },
    });

    try {
      if (!isValidTransportTimeoutMs(input.timeoutMs)) {
        return finish(emptyUnknownObservation(), null);
      }
      if (controller.signal.aborted) {
        return finish(emptyUnknownObservation(), null);
      }

      timer = setTimeout(() => {
        controller.abort();
      }, input.timeoutMs);

      const response = await fetchFn(inferenceRoute.origin, {
        method: 'POST',
        redirect: 'error',
        credentials: 'omit',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${credential}`,
        },
        body: input.body,
      });

      httpStatus = response.status;
      const generationHeader = readGenerationHeader(response);

      const rawText = await readBoundedResponseBody(response);
      if (rawText === null) {
        return finish(emptyUnknownObservation(), httpStatus);
      }

      const observation = normalizeCompletion(
        rawText,
        generationHeader,
        input.expectedPhase,
        input.recipe,
      );
      return finish(applyHttpStatusPolicy(observation, httpStatus), httpStatus);
    } catch {
      return finish(emptyUnknownObservation(), httpStatus);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      if (input.signal !== undefined) {
        input.signal.removeEventListener('abort', onCallerAbort);
      }
    }
  };
}
