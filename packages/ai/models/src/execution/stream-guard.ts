// Private linear cap guard for native streamed generation (LLM-D01-01 T02, LLM-PF-H01).
// A `wrapStream` middleware that calls its supplied `doStream` at most once and checks hard
// caps before each part is handed to the SDK. No admission formula, slot, quarantine or memory
// gate. Exported through `src/execution/index.ts`. Type-only SDK import: no runtime dependency on `ai`.

import type {
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from '@ai-sdk/provider';

export interface StreamGuardCaps {
  /** N: native events of every kind. */
  readonly events: number;
  /** T: cumulative text UTF-16 code units. */
  readonly textUnits: number;
  /** M: non-text metadata and response-header bytes (UTF-8 JSON). */
  readonly metadataBytes: number;
  /** B: raw transport body bytes, reported by the transport through `recordRawBytes`. */
  readonly rawBytes: number;
}

export type StreamGuardReason =
  | 'invalid-caps'
  | 'second-invocation'
  | 'stopped'
  | 'event-limit'
  | 'text-limit'
  | 'metadata-limit'
  | 'raw-body-limit'
  | 'unsupported-part'
  | 'unmeasurable'
  | 'cancelled';

export class StreamGuardError extends Error {
  readonly code: StreamGuardReason;
  constructor(code: StreamGuardReason, detail?: string) {
    super(detail === undefined ? code : `${code}: ${detail}`);
    this.name = 'StreamGuardError';
    this.code = code;
  }
}

export interface StreamGuardState {
  readonly stopReason: StreamGuardReason | undefined;
  readonly doStreamCalls: number;
  readonly sourceCancels: number;
  readonly events: number;
  readonly textUnits: number;
  readonly metadataBytes: number;
  readonly rawBytes: number;
}

export interface StreamGuard {
  readonly middleware: LanguageModelV4Middleware;
  /** Cumulative raw body bytes seen by the transport before SDK decoding; over B stops the stream. */
  recordRawBytes(bytes: number): void;
  /** Sticky stop from the owner (deadline, sink stall, abort); cancels the one source if open. */
  stop(reason?: StreamGuardReason): void;
  /** The one tracked source cancellation, if any; resolves when the source acknowledged it. */
  sourceCancellation(): Promise<void> | undefined;
  state(): StreamGuardState;
}

const ALLOWED_PARTS: ReadonlySet<string> = new Set([
  'stream-start',
  'response-metadata',
  'text-start',
  'text-delta',
  'text-end',
  // Reasoning parts are admitted only so the step can settle with its measured usage; validation then refuses the
  // continuation state. They count against the metadata cap and are never offered to a preview sink.
  'reasoning-start',
  'reasoning-delta',
  'reasoning-end',
  // Tool-call steps (W6-05 T05): counted against the metadata cap like every non-text part.
  'tool-input-start',
  'tool-input-delta',
  'tool-input-end',
  'tool-call',
  'finish',
  'ping',
  'error',
]);

const isCap = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Each event, text unit and metadata byte needs at least one raw byte, so the raw cap must cover them. */
function validateCaps(caps: StreamGuardCaps): void {
  const { events, textUnits, metadataBytes, rawBytes } = caps;
  for (const [name, value] of Object.entries({
    events,
    textUnits,
    metadataBytes,
    rawBytes,
  })) {
    if (!isCap(value)) {
      throw new StreamGuardError(
        'invalid-caps',
        `${name} must be a positive safe integer`,
      );
    }
  }
  if (events > rawBytes || textUnits > rawBytes || metadataBytes > rawBytes) {
    throw new StreamGuardError(
      'invalid-caps',
      'rawBytes must cover events, textUnits and metadataBytes',
    );
  }
}

const encoder = new TextEncoder();

function measure(value: unknown): number {
  try {
    // `JSON.stringify` returns undefined for undefined, functions and symbols.
    const json = JSON.stringify(value, (_key, item: unknown) =>
      item instanceof Error ? { name: item.name, message: item.message } : item,
    ) as string | undefined;
    return encoder.encode(json ?? '').byteLength;
  } catch {
    throw new StreamGuardError('unmeasurable');
  }
}

export function createStreamGuard(
  caps: StreamGuardCaps,
  /** Called with each part before admission, so a refused part still reports its effect id. It must not throw or block. */
  onPart?: (part: LanguageModelV4StreamPart) => void,
): StreamGuard {
  validateCaps(caps);
  const limits = { ...caps };

  let stopReason: StreamGuardReason | undefined;
  // Read after an await, where a stop may have been set that narrowing cannot see.
  const currentStop = (): StreamGuardReason | undefined => stopReason;
  let doStreamCalls = 0;
  let sourceCancels = 0;
  let events = 0;
  let textUnits = 0;
  let metadataBytes = 0;
  let rawBytes = 0;
  let textId: string | undefined;
  let reader:
    ReadableStreamDefaultReader<LanguageModelV4StreamPart> | undefined;
  let cancellation: Promise<void> | undefined;

  const cancelSource = (
    reason: StreamGuardError,
  ): Promise<void> | undefined => {
    if (reader === undefined) {
      return cancellation;
    }
    if (cancellation === undefined) {
      sourceCancels += 1;
      cancellation = reader.cancel(reason);
    }
    return cancellation;
  };

  const halt = (code: StreamGuardReason): StreamGuardError => {
    stopReason ??= code;
    const error = new StreamGuardError(stopReason);
    const cancel = cancelSource(error);
    if (cancel !== undefined) {
      void cancel.catch(() => undefined);
    }
    return error;
  };

  const addMetadata = (bytes: number): void => {
    metadataBytes += bytes;
    if (metadataBytes > limits.metadataBytes) {
      throw halt('metadata-limit');
    }
  };

  /** Throws a StreamGuardError (after stopping) when the part may not reach the SDK. */
  const admit = (part: LanguageModelV4StreamPart): void => {
    if (stopReason !== undefined) {
      throw halt(stopReason);
    }
    if (!ALLOWED_PARTS.has(part.type)) {
      throw halt('unsupported-part');
    }
    events += 1;
    if (events > limits.events) {
      throw halt('event-limit');
    }
    if (part.type === 'text-delta') {
      const { delta, ...rest } = part;
      if (typeof delta !== 'string') {
        throw halt('unsupported-part');
      }
      if (textId !== undefined && part.id !== textId) {
        throw halt('unsupported-part');
      }
      textId ??= part.id;
      textUnits += delta.length;
      if (textUnits > limits.textUnits) {
        throw halt('text-limit');
      }
      addMetadata(measure(rest));
      return;
    }
    if (part.type === 'text-start' || part.type === 'text-end') {
      if (textId !== undefined && part.id !== textId) {
        throw halt('unsupported-part');
      }
      if (part.type === 'text-start' && textId !== undefined) {
        throw halt('unsupported-part');
      }
      textId ??= part.id;
    }
    try {
      addMetadata(measure(part));
    } catch (error) {
      throw error instanceof StreamGuardError && error.code === 'unmeasurable'
        ? halt('unmeasurable')
        : error;
    }
  };

  const middleware: LanguageModelV4Middleware = {
    specificationVersion: 'v4',
    async wrapStream({ doStream }): Promise<LanguageModelV4StreamResult> {
      if (doStreamCalls > 0) {
        throw new StreamGuardError('second-invocation');
      }
      if (stopReason !== undefined) {
        throw new StreamGuardError(stopReason);
      }
      doStreamCalls += 1;
      const result = await doStream();
      reader = result.stream.getReader();
      const lateStop = currentStop();
      if (lateStop !== undefined) {
        // A stop arrived while setup was pending: cancel the late source before any read.
        const error = halt(lateStop);
        await cancellation?.catch(() => undefined);
        throw error;
      }
      try {
        if (result.response?.headers !== undefined) {
          addMetadata(measure(result.response.headers));
        }
      } catch (error) {
        const stopped =
          error instanceof StreamGuardError ? error : halt('unmeasurable');
        await cancellation?.catch(() => undefined);
        throw stopped;
      }
      const source = reader;
      const stream = new ReadableStream<LanguageModelV4StreamPart>(
        {
          async pull(controller) {
            if (stopReason !== undefined) {
              controller.error(halt(stopReason));
              return;
            }
            const next = await source.read();
            if (next.done) {
              controller.close();
              return;
            }
            onPart?.(next.value);
            try {
              admit(next.value);
            } catch (error) {
              controller.error(error);
              return;
            }
            controller.enqueue(next.value);
          },
          cancel() {
            stopReason ??= 'cancelled';
            return cancelSource(new StreamGuardError('cancelled'));
          },
        },
        { highWaterMark: 0 },
      );
      return result.response === undefined
        ? { stream }
        : { stream, response: result.response };
    },
  };

  return {
    middleware,
    recordRawBytes(bytes) {
      if (!Number.isSafeInteger(bytes) || bytes < 0) {
        halt('unmeasurable');
        return;
      }
      rawBytes += bytes;
      if (rawBytes > limits.rawBytes) {
        halt('raw-body-limit');
      }
    },
    stop(reason = 'stopped') {
      halt(reason);
    },
    sourceCancellation: () => cancellation,
    state: () => ({
      stopReason,
      doStreamCalls,
      sourceCancels,
      events,
      textUnits,
      metadataBytes,
      rawBytes,
    }),
  };
}
