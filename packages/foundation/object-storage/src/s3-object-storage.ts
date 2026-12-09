import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import {
  assertByteCeiling,
  assertObjectKey,
  maximumObjectBytes,
  ObjectStorageError,
  type ObjectStorage,
  type PutIfAbsentResult,
} from './object-storage.js';

/** The caller owns the SDK client: credentials, endpoint, TLS, retry policy and lifecycle. */
export type S3ObjectStorageConfig = Readonly<{
  client: S3Client;
  bucket: string;
  prefix?: string;
}>;

const requestDeadlineMs = 30_000;
const maximumStoredKeyBytes = 1024;

/**
 * Immutable bytes in one S3-compatible bucket. Two operations only: conditional create and bounded read.
 * A successful conditional PUT is the only claim made about the remote object; a lost or aborted
 * response is `unavailable`, never proof of non-commit. Callers reconcile by reading the stable key.
 */
export class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly prefix: string;

  constructor(config: S3ObjectStorageConfig) {
    if (typeof config?.client?.send !== 'function') {
      throw new TypeError('S3 object storage requires an SDK client');
    }
    if (typeof config.bucket !== 'string' || !config.bucket.trim()) {
      throw new TypeError('S3 object storage bucket is required');
    }
    this.client = config.client;
    this.bucket = config.bucket.trim();
    this.prefix = normalizePrefix(config.prefix);
  }

  async putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<PutIfAbsentResult> {
    if (!(bytes instanceof Uint8Array)) {
      throw new TypeError('Object bytes must be a Uint8Array');
    }
    if (typeof contentType !== 'string' || !contentType.trim()) {
      throw new TypeError('Object content type is required');
    }
    if (bytes.byteLength > maximumObjectBytes) {
      throw new ObjectStorageError('too-large');
    }
    const storedKey = this.storageKey(key);
    assertNotAborted(signal);
    const deadline = startDeadline(signal);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: storedKey,
          Body: bytes,
          ContentType: contentType,
          IfNoneMatch: '*',
        }),
        { abortSignal: deadline.signal },
      );
      assertNotAborted(deadline.signal);
      return 'written';
    } catch (error) {
      if (error instanceof ObjectStorageError) {
        throw error;
      }
      if (!deadline.signal.aborted && httpStatus(error) === 412) {
        return 'already-exists';
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    } finally {
      deadline.clear();
    }
  }

  async get(
    key: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    assertByteCeiling(maxBytes);
    const storedKey = this.storageKey(key);
    assertNotAborted(signal);
    const deadline = startDeadline(signal);
    try {
      let response;
      try {
        response = await this.client.send(
          new GetObjectCommand({ Bucket: this.bucket, Key: storedKey }),
          { abortSignal: deadline.signal },
        );
      } catch (error) {
        if (!deadline.signal.aborted && isNoSuchKey(error)) {
          throw new ObjectStorageError('missing', { cause: error });
        }
        throw new ObjectStorageError('unavailable', { cause: error });
      }
      return await readBody(response, maxBytes, deadline.signal);
    } catch (error) {
      if (error instanceof ObjectStorageError) {
        throw error;
      }
      throw new ObjectStorageError('unavailable', { cause: error });
    } finally {
      deadline.clear();
    }
  }

  private storageKey(key: string) {
    assertObjectKey(key);
    const stored = this.prefix ? `${this.prefix}/${key}` : key;
    if (Buffer.byteLength(stored, 'utf8') > maximumStoredKeyBytes) {
      throw new ObjectStorageError('invalid-key');
    }
    return stored;
  }
}

function normalizePrefix(prefix: string | undefined) {
  if (prefix === undefined) {
    return '';
  }
  if (typeof prefix !== 'string') {
    throw new TypeError('S3 object storage prefix must be a string');
  }
  const trimmed = prefix.trim();
  if (!trimmed) {
    return '';
  }
  const normalized = trimmed.replace(/\/+$/, '');
  try {
    assertObjectKey(normalized);
  } catch {
    throw new TypeError('S3 object storage prefix is invalid');
  }
  return normalized;
}

function assertNotAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) {
    throw new ObjectStorageError('unavailable', { cause: signal.reason });
  }
}

/** Per-call 30 s deadline combined with the caller's signal. The timer is always cleared. */
function startDeadline(caller: AbortSignal | undefined) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error('object-storage-deadline'));
  }, requestDeadlineMs);
  return {
    signal: caller
      ? AbortSignal.any([caller, controller.signal])
      : controller.signal,
    clear: () => {
      clearTimeout(timer);
    },
  };
}

/**
 * Read a native Node body into one zero-initialized destination. Chunks are copied immediately;
 * no fragment list is retained. The stream is always destroyed and settled before this returns or throws.
 */
async function readBody(
  response: { Body?: unknown; ContentLength?: unknown },
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const body = response.Body;
  if (!(body instanceof Readable)) {
    throw new ObjectStorageError('unavailable', {
      cause: new Error('unsupported-object-body'),
    });
  }
  const settlement = finished(body, { cleanup: true }).then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  const onAbort = () => body.destroy();
  signal.addEventListener('abort', onAbort, { once: true });
  if (signal.aborted) {
    onAbort();
  }
  try {
    const declared = response.ContentLength;
    if (
      declared !== undefined &&
      !(Number.isSafeInteger(declared) && (declared as number) >= 0)
    ) {
      throw new ObjectStorageError('unavailable', {
        cause: new Error('invalid-content-length'),
      });
    }
    if (declared !== undefined && (declared as number) > maxBytes) {
      throw new ObjectStorageError('too-large');
    }
    const known = declared as number | undefined;
    const destination = new Uint8Array(known ?? maxBytes);
    let offset = 0;
    for await (const chunk of body as AsyncIterable<unknown>) {
      if (!(chunk instanceof Uint8Array)) {
        throw new ObjectStorageError('unavailable', {
          cause: new Error('invalid-body-chunk'),
        });
      }
      if (offset + chunk.byteLength > maxBytes) {
        throw new ObjectStorageError('too-large');
      }
      if (known !== undefined && offset + chunk.byteLength > known) {
        throw new ObjectStorageError('unavailable', {
          cause: new Error('body-exceeds-content-length'),
        });
      }
      destination.set(chunk, offset);
      offset += chunk.byteLength;
    }
    assertNotAborted(signal);
    const outcome = await settlement;
    if (!outcome.ok) {
      throw new ObjectStorageError('unavailable', { cause: outcome.error });
    }
    if (known !== undefined && offset !== known) {
      throw new ObjectStorageError('unavailable', {
        cause: new Error('body-shorter-than-content-length'),
      });
    }
    return offset === destination.byteLength
      ? destination
      : destination.slice(0, offset);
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

function readField(value: unknown, name: string): unknown {
  try {
    return typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)[name]
      : undefined;
  } catch {
    return undefined;
  }
}

function httpStatus(error: unknown): number | undefined {
  const status = readField(readField(error, '$metadata'), 'httpStatusCode');
  return typeof status === 'number' ? status : undefined;
}

/** Only an explicit NoSuchKey answered with HTTP 404 is absence; everything else is unavailable. */
function isNoSuchKey(error: unknown) {
  return readField(error, 'name') === 'NoSuchKey' && httpStatus(error) === 404;
}
