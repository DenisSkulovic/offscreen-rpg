import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { ObjectStorageError } from './object-storage.errors.js';
import { assertNotAborted, declaredLength } from './object-storage.rules.js';

type Settlement =
  Readonly<{ ok: true }> | Readonly<{ ok: false; error: unknown }>;

/**
 * One native Node response body being read into one zero-initialized destination. Chunks are
 * copied immediately; no fragment list is retained. The stream is always destroyed and settled
 * before `read` returns or throws.
 */
export class ObjectBody {
  private offset = 0;

  private constructor(
    private readonly body: Readable,
    private readonly maxBytes: number,
    private readonly signal: AbortSignal,
  ) {}

  static async read(
    response: { Body?: unknown; ContentLength?: unknown },
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    const body = response.Body;
    if (!(body instanceof Readable)) {
      throw unavailable('unsupported-object-body');
    }
    return new ObjectBody(body, maxBytes, signal).collect(
      response.ContentLength,
    );
  }

  private async collect(declared: unknown): Promise<Uint8Array> {
    const { body, signal } = this;
    const settlement = finished(body, { cleanup: true }).then(
      (): Settlement => ({ ok: true }),
      (error: unknown): Settlement => ({ ok: false, error }),
    );
    const onAbort = () => body.destroy();
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) {
      onAbort();
    }
    try {
      const known = declaredLength(declared, this.maxBytes);
      const destination = await this.copyChunks(known);
      assertNotAborted(signal);
      this.assertSettled(await settlement, known);
      return this.offset === destination.byteLength
        ? destination
        : destination.slice(0, this.offset);
    } catch (error) {
      body.destroy();
      await settlement;
      if (error instanceof ObjectStorageError) {
        throw error;
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  private async copyChunks(known: number | undefined): Promise<Uint8Array> {
    const destination = new Uint8Array(known ?? this.maxBytes);
    for await (const chunk of this.body as AsyncIterable<unknown>) {
      this.copyChunk(chunk, destination, known);
    }
    return destination;
  }

  private copyChunk(
    chunk: unknown,
    destination: Uint8Array,
    known: number | undefined,
  ): void {
    if (!(chunk instanceof Uint8Array)) {
      throw unavailable('invalid-body-chunk');
    }
    if (this.offset + chunk.byteLength > this.maxBytes) {
      throw new ObjectStorageError('too-large');
    }
    if (known !== undefined && this.offset + chunk.byteLength > known) {
      throw unavailable('body-exceeds-content-length');
    }
    destination.set(chunk, this.offset);
    this.offset += chunk.byteLength;
  }

  private assertSettled(outcome: Settlement, known: number | undefined): void {
    if (!outcome.ok) {
      throw new ObjectStorageError('unavailable', { cause: outcome.error });
    }
    if (known !== undefined && this.offset !== known) {
      throw unavailable('body-shorter-than-content-length');
    }
  }
}

function unavailable(reason: string): ObjectStorageError {
  return new ObjectStorageError('unavailable', { cause: new Error(reason) });
}
