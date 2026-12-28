/**
 * One native Fetch execution for browser and server reads.
 * Features choose the path, schema and expected status. This module does not.
 */

import { readAnswer, type JsonParser, type ProblemDocument } from './answer';
import { ApiError } from './api-error';
import {
  headerValue,
  invalidInput,
  requireApiPath,
  resolveRequestUrl,
} from './input';

export interface RequestOptions<T> {
  /** Same-origin `/api/...` path. Absolute and network-path URLs are rejected. */
  path: string;
  ownerTag: string;
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  signal?: AbortSignal;
  /** Exact acknowledgement status. A different 2xx is not success. */
  expectedStatus?: number;
  schema: JsonParser<T>;
  problemSchema: JsonParser<ProblemDocument>;
  /** Sent as `X-Offscreen-Quote` only when supplied. */
  quoteToken?: string;
}

export type ServerRequestOptions<T> = RequestOptions<T> & {
  /** Already validated internal API origin. This module does not read the environment. */
  origin: string;
  /** Incoming request cookie. Not read from ambient state. */
  cookie: string;
};

const GET_DEADLINE_MS = 10_000;
/** The deadline of a command, also for one that another client sends. */
export const WRITE_DEADLINE_MS = 15_000;
const RESPONSE_LIMIT_BYTES = 4 * 1024 * 1024;

/** Where a call goes, with its validated header values. */
interface Call {
  url: string;
  headers: Record<string, string>;
  credentials: RequestCredentials;
}

export async function requestJson<T>(options: RequestOptions<T>): Promise<T> {
  return execute(
    {
      url: requireApiPath(options.path),
      headers: callHeaders(options),
      credentials: 'same-origin',
    },
    options,
  );
}

/** Server entry calls this. Browser code does not. */
export async function requestJsonFromOrigin<T>(
  options: ServerRequestOptions<T>,
): Promise<T> {
  const path = requireApiPath(options.path);
  return execute(
    {
      url: resolveRequestUrl(options.origin, path),
      headers: {
        ...callHeaders(options),
        ...(options.cookie !== ''
          ? { cookie: headerValue(options.cookie) }
          : {}),
      },
      credentials: 'omit',
    },
    options,
  );
}

function callHeaders(options: RequestOptions<unknown>): Record<string, string> {
  return {
    Accept: 'application/json',
    'X-Offscreen-Owner': headerValue(options.ownerTag),
    ...(options.quoteToken !== undefined
      ? { 'X-Offscreen-Quote': headerValue(options.quoteToken) }
      : {}),
  };
}

async function execute<T>(call: Call, options: RequestOptions<T>): Promise<T> {
  const caller = options.signal;
  if (caller?.aborted) {
    throw caller.reason;
  }
  const method = options.method ?? 'GET';
  const timeout = AbortSignal.timeout(
    method === 'GET' ? GET_DEADLINE_MS : WRITE_DEADLINE_MS,
  );
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
  const headers = new Headers(call.headers);
  const body = encodeBody(options.body, headers);
  const expected = {
    status: options.expectedStatus ?? 200,
    schema: options.schema,
    problemSchema: options.problemSchema,
  };

  let response: Response;
  try {
    response = await fetch(call.url, {
      method,
      headers,
      cache: 'no-store',
      redirect: 'error',
      credentials: call.credentials,
      signal,
      ...(body !== undefined ? { body } : {}),
    });
  } catch (error) {
    throw failure(0, caller, timeout, error);
  }

  const text = await readText(response, signal, caller, timeout);
  return readAnswer(response.status, text, expected);
}

/** A body is sent as JSON with its content type; one that cannot be serialized is invalid input. */
function encodeBody(body: unknown, headers: Headers): string | undefined {
  if (body === undefined) {
    return undefined;
  }
  headers.set('Content-Type', 'application/json');
  try {
    return JSON.stringify(body);
  } catch {
    throw invalidInput();
  }
}

/** Reads the body as UTF-8 text within the deadline and the size limit, keeping the response status on failure. */
async function readText(
  response: Response,
  signal: AbortSignal,
  caller: AbortSignal | undefined,
  timeout: AbortSignal,
): Promise<string> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return '';
  }
  const stop = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener('abort', stop, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > RESPONSE_LIMIT_BYTES) {
        stop();
        throw new ApiError(response.status, 'response_too_large');
      }
      chunks.push(value);
    }
  } catch (error) {
    stop();
    throw error instanceof ApiError
      ? error
      : failure(response.status, caller, timeout, error);
  } finally {
    signal.removeEventListener('abort', stop);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** A call that stopped: the caller's reason when it aborted, otherwise `timeout` or `transport` with the status so far. */
function failure(
  status: number,
  caller: AbortSignal | undefined,
  timeout: AbortSignal,
  error: unknown,
): unknown {
  if (caller?.aborted) {
    return caller.reason;
  }
  if (timeout.aborted || isTimeout(error)) {
    return new ApiError(status, 'timeout');
  }
  return new ApiError(status, 'transport');
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}
