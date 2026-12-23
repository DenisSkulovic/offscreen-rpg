// The linear cap guard of one native streamed generation (MOD-29, MOD-30): a `wrapStream` middleware that calls its
// supplied `doStream` at most once and checks hard caps before each part is handed to the SDK. Type-only SDK import.
import type {
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from '@ai-sdk/provider';
import {
  StreamGuardError,
  type StreamGuardReason,
} from './stream-guard.errors.js';
import {
  chargePart,
  isAllowedPart,
  measureValue,
  requireStreamCaps,
} from './stream-guard.rules.js';
import type {
  StreamGuardCaps,
  StreamGuardState,
} from './stream-guard.types.js';

type Part = LanguageModelV4StreamPart;

export class StreamGuard {
  readonly middleware: LanguageModelV4Middleware = {
    specificationVersion: 'v4',
    wrapStream: ({ doStream }) => this.openSource(doStream),
  };

  private readonly limits: StreamGuardCaps;
  private stopReason: StreamGuardReason | undefined;
  private doStreamCalls = 0;
  private sourceCancels = 0;
  private events = 0;
  private textUnits = 0;
  private metadataBytes = 0;
  private rawBytes = 0;
  private textId: string | undefined;
  private reader: ReadableStreamDefaultReader<Part> | undefined;
  private cancellation: Promise<void> | undefined;

  constructor(
    caps: StreamGuardCaps,
    /** Called with each part before admission, so a refused part still reports its effect id. It must not throw or block. */
    private readonly onPart?: (part: Part) => void,
  ) {
    requireStreamCaps(caps);
    this.limits = { ...caps };
  }

  /** Cumulative raw body bytes seen by the transport before SDK decoding; over the cap stops the stream. */
  recordRawBytes(bytes: number): void {
    if (!Number.isSafeInteger(bytes) || bytes < 0) {
      this.halt('unmeasurable');
      return;
    }
    this.rawBytes += bytes;
    if (this.rawBytes > this.limits.rawBytes) {
      this.halt('raw-body-limit');
    }
  }

  /** Sticky stop from the owner (deadline, sink stall, abort); cancels the one source if open. */
  stop(reason: StreamGuardReason = 'stopped'): void {
    this.halt(reason);
  }

  /** The one tracked source cancellation, if any; resolves when the source acknowledged it. */
  sourceCancellation(): Promise<void> | undefined {
    return this.cancellation;
  }

  state(): StreamGuardState {
    return {
      stopReason: this.stopReason,
      doStreamCalls: this.doStreamCalls,
      sourceCancels: this.sourceCancels,
      events: this.events,
      textUnits: this.textUnits,
      metadataBytes: this.metadataBytes,
      rawBytes: this.rawBytes,
    };
  }

  private async openSource(
    doStream: () => PromiseLike<LanguageModelV4StreamResult>,
  ): Promise<LanguageModelV4StreamResult> {
    this.takeTheOneInvocation();
    const result = await doStream();
    this.reader = result.stream.getReader();
    await this.refuseLateStop();
    await this.admitHeaders(result.response?.headers);
    const stream = this.guardStream(this.reader);
    return result.response === undefined
      ? { stream }
      : { stream, response: result.response };
  }

  private takeTheOneInvocation(): void {
    if (this.doStreamCalls > 0) {
      throw new StreamGuardError('second-invocation');
    }
    if (this.stopReason !== undefined) {
      throw new StreamGuardError(this.stopReason);
    }
    this.doStreamCalls += 1;
  }

  /** A stop that arrived while setup was pending cancels the late source before any read. */
  private async refuseLateStop(): Promise<void> {
    const late = this.state().stopReason;
    if (late !== undefined) {
      const error = this.halt(late);
      await this.cancellation?.catch(() => undefined);
      throw error;
    }
  }

  private async admitHeaders(headers: unknown): Promise<void> {
    try {
      if (headers !== undefined) {
        this.addMetadata(measureValue(headers));
      }
    } catch (error) {
      const stopped =
        error instanceof StreamGuardError ? error : this.halt('unmeasurable');
      await this.cancellation?.catch(() => undefined);
      throw stopped;
    }
  }

  private guardStream(
    source: ReadableStreamDefaultReader<Part>,
  ): ReadableStream<Part> {
    return new ReadableStream<Part>(
      {
        pull: (controller) => this.pullPart(source, controller),
        cancel: () => {
          this.stopReason ??= 'cancelled';
          return this.cancelSource(new StreamGuardError('cancelled'));
        },
      },
      { highWaterMark: 0 },
    );
  }

  private async pullPart(
    source: ReadableStreamDefaultReader<Part>,
    controller: ReadableStreamDefaultController<Part>,
  ): Promise<void> {
    if (this.stopReason !== undefined) {
      controller.error(this.halt(this.stopReason));
      return;
    }
    const next = await source.read();
    if (next.done) {
      controller.close();
      return;
    }
    this.onPart?.(next.value);
    try {
      this.admit(next.value);
    } catch (error) {
      controller.error(error);
      return;
    }
    controller.enqueue(next.value);
  }

  /** Throws a StreamGuardError (after stopping) when the part may not reach the SDK. */
  private admit(part: Part): void {
    if (this.stopReason !== undefined) {
      throw this.halt(this.stopReason);
    }
    this.countEvent(part);
    const charge = chargePart(part, this.textId);
    if (charge === undefined) {
      throw this.halt('unsupported-part');
    }
    this.textId = charge.textId;
    this.textUnits += charge.textUnits;
    if (this.textUnits > this.limits.textUnits) {
      throw this.halt('text-limit');
    }
    if (part.type === 'text-delta') {
      this.addMetadata(measureValue(charge.measured));
      return;
    }
    this.addMeasured(charge.measured);
  }

  private countEvent(part: Part): void {
    if (!isAllowedPart(part)) {
      throw this.halt('unsupported-part');
    }
    this.events += 1;
    if (this.events > this.limits.events) {
      throw this.halt('event-limit');
    }
  }

  private addMeasured(value: unknown): void {
    try {
      this.addMetadata(measureValue(value));
    } catch (error) {
      throw error instanceof StreamGuardError && error.code === 'unmeasurable'
        ? this.halt('unmeasurable')
        : error;
    }
  }

  private addMetadata(bytes: number): void {
    this.metadataBytes += bytes;
    if (this.metadataBytes > this.limits.metadataBytes) {
      throw this.halt('metadata-limit');
    }
  }

  private halt(code: StreamGuardReason): StreamGuardError {
    this.stopReason ??= code;
    const error = new StreamGuardError(this.stopReason);
    const cancel = this.cancelSource(error);
    if (cancel !== undefined) {
      void cancel.catch(() => undefined);
    }
    return error;
  }

  private cancelSource(reason: StreamGuardError): Promise<void> | undefined {
    if (this.reader !== undefined && this.cancellation === undefined) {
      this.sourceCancels += 1;
      this.cancellation = this.reader.cancel(reason);
    }
    return this.cancellation;
  }
}
