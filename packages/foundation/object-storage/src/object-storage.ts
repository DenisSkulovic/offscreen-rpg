/**
 * Physical object bytes only. Callers own canonical content, identity, hashing,
 * equality, and domain publication. This layer stores opaque keys and raw bytes.
 */

/** Hard ceiling for a single put or for one bounded get (32 MiB). */
export const maximumObjectBytes = 32 * 1024 * 1024;

export type ObjectStorageErrorCode =
  | 'missing'
  | 'unavailable'
  | 'too-large'
  | 'invalid-key'
  | 'conflict';

export class ObjectStorageError extends Error {
  constructor(
    readonly code: ObjectStorageErrorCode,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'ObjectStorageError';
  }
}

/** `written` means this call created the object; `already-exists` means a final object was already present (not proof of matching bytes). */
export type PutIfAbsentResult = 'written' | 'already-exists';

export interface ObjectStorage {
  putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<PutIfAbsentResult>;
  /** Caller supplies a read ceiling at or below {@link maximumObjectBytes}. */
  get(key: string, maxBytes: number): Promise<Uint8Array>;
  /** Presence only; not proof of read authorization or successful bounded read. */
  exists(key: string): Promise<boolean>;
}

const segment = /^[\x21-\x7E]+$/;

/**
 * Reject empty, absolute, traversal, or non-ASCII path segments before any disk or network key is used.
 * Lexical validation does not confine filesystem symlinks under parent directories.
 */
export function assertObjectKey(key: string) {
  if (
    key.length === 0 ||
    key.length > 1024 ||
    key.includes('\\') ||
    key.startsWith('/')
  ) {
    throw new ObjectStorageError('invalid-key');
  }
  const parts = key.split('/');
  for (const part of parts) {
    if (
      part.length === 0 ||
      part === '.' ||
      part === '..' ||
      !segment.test(part)
    ) {
      throw new ObjectStorageError('invalid-key');
    }
  }
}

export function assertByteCeiling(maxBytes: number) {
  if (
    !Number.isInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > maximumObjectBytes
  ) {
    throw new ObjectStorageError('too-large');
  }
}

/** Concatenate counted chunk payloads into one allocation (internal; not part of the public package surface). */
export function assembleByteChunks(chunks: Uint8Array[], totalBytes: number) {
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function asBytes(chunk: Uint8Array | string) {
  return typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
}

/**
 * Read an object body without buffering the entire object when the representation is stream-shaped.
 *
 * Supported shapes: null check, string/Uint8Array, Web ReadableStream (`getReader`), or async iterable chunks.
 * SDK helpers `transformToString` / `transformToByteArray` are intentionally avoided because they materialize the whole body.
 */
export async function readBoundedBody(
  body: unknown,
  maxBytes: number,
): Promise<Uint8Array> {
  assertByteCeiling(maxBytes);
  if (body == null) {
    throw new ObjectStorageError('unavailable', {
      cause: new Error('empty-object-body'),
    });
  }
  if (typeof body === 'string' || body instanceof Uint8Array) {
    const bytes = asBytes(body);
    if (bytes.byteLength > maxBytes) throw new ObjectStorageError('too-large');
    return bytes;
  }
  if (typeof body !== 'object') {
    throw new ObjectStorageError('unavailable', {
      cause: new Error('unreadable-object-body'),
    });
  }
  const web = body as {
    getReader?: () => ReadableStreamDefaultReader<Uint8Array>;
  };
  if (typeof web.getReader === 'function') {
    return readWebStream(web.getReader(), maxBytes);
  }
  const iterable = body as AsyncIterable<Uint8Array | string>;
  if (typeof iterable[Symbol.asyncIterator] === 'function') {
    return readAsyncChunks(iterable, maxBytes);
  }
  throw new ObjectStorageError('unavailable', {
    cause: new Error('unreadable-object-body'),
  });
}

/**
 * Pull Web Stream chunks until done or cumulative size exceeds `maxBytes`.
 * Cancels the reader in `finally` when stopping early or after completion (provider may still buffer internally).
 */
async function readWebStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
) {
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      total += step.value.byteLength;
      if (total > maxBytes) throw new ObjectStorageError('too-large');
      chunks.push(step.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return assembleByteChunks(chunks, Math.min(total, maxBytes));
}

/**
 * Walk async-iterable body chunks with running byte accounting; call `return` in `finally` when the iterator supports it.
 */
async function readAsyncChunks(
  body: AsyncIterable<Uint8Array | string>,
  maxBytes: number,
) {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const iterator = body[Symbol.asyncIterator]();
  try {
    for (;;) {
      const step = await iterator.next();
      if (step.done) break;
      const bytes = asBytes(step.value);
      total += bytes.byteLength;
      if (total > maxBytes) throw new ObjectStorageError('too-large');
      chunks.push(bytes);
    }
  } finally {
    await iterator.return?.().catch(() => undefined);
  }
  return assembleByteChunks(chunks, total > maxBytes ? maxBytes : total);
}