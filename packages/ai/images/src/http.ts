import type { CallFailure } from './types.js';

/** PIX-22 policy. */
const CALL_DEADLINE_MS = 30_000;

/** What one physical request gave: a response read within its bound, or why not. */
export type Sent =
  | {
      readonly kind: 'response';
      readonly status: number;
      readonly headers: Headers;
      readonly bytes: Uint8Array;
    }
  | {
      readonly kind: 'failed';
      readonly reason: CallFailure;
    };

export interface SendRequest {
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body?: string;
  readonly signal: AbortSignal | undefined;
  /** The most of the response body that is read; past it the call fails as `malformed`. */
  readonly maxBytes: number;
}

/** Reads a body up to `maxBytes`; past it, cancels the body and returns `too_large`. */
async function readBounded(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | 'too_large'> {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN);
  if (declared > maxBytes) {
    await response.body?.cancel();
    return 'too_large';
  }
  if (response.body === null) {
    return new Uint8Array();
  }
  const reader: ReadableStreamDefaultReader<Uint8Array> =
    response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return 'too_large';
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Exactly one physical request: no retry, no redirect followed, ended by the caller's signal or
 * the call deadline, its body read within its bound (PIX-7, PIX-21, PIX-22). A redirect is
 * returned as its status, never followed.
 */
export async function sendOnce(
  base: typeof fetch,
  request: SendRequest,
): Promise<Sent> {
  const deadline = AbortSignal.timeout(CALL_DEADLINE_MS);
  const signal =
    request.signal === undefined
      ? deadline
      : AbortSignal.any([request.signal, deadline]);
  const ended = (): Sent => {
    if (!signal.aborted) {
      return { kind: 'failed', reason: 'transport' };
    }
    return {
      kind: 'failed',
      reason: request.signal?.aborted === true ? 'aborted' : 'deadline',
    };
  };
  let response: Response;
  try {
    response = await base(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body === undefined ? {} : { body: request.body }),
      signal,
      redirect: 'manual',
    });
  } catch {
    return ended();
  }
  try {
    const bytes = await readBounded(response, request.maxBytes);
    return bytes === 'too_large'
      ? { kind: 'failed', reason: 'malformed' }
      : {
          kind: 'response',
          status: response.status,
          headers: response.headers,
          bytes,
        };
  } catch {
    return ended();
  }
}

/** A response body parsed as JSON, or undefined. */
export function parseJson(bytes: Uint8Array): unknown {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return value;
  } catch {
    return undefined;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
