/**
 * One native Fetch execution for browser and server reads.
 * Features choose the path, schema and expected status. This module does not.
 */

import {
  headerValue,
  invalidInput,
  requireApiPath,
  resolveOrigin,
} from './input';

export interface JsonParser<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

/** The fields the transport needs from a problem document; the caller's schema may validate more. */
interface ProblemDocument {
  status: number;
  code: string;
}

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
const WRITE_DEADLINE_MS = 15_000;
const RESPONSE_LIMIT_BYTES = 4 * 1024 * 1024;

/**
 * A failed HTTP call: `status` is 0 when no response arrived. `problem` is the refusal's problem
 * document as the caller's schema validated it. The message never includes a body, token, cookie or URL.
 */
/**
 * Whether a failure ends the session scope: the session is gone (401) or it is no longer the one
 * the page was rendered for (409 `web_owner_changed`). Matches the `status` and `code` of whatever a
 * capability fetcher throws. `requestJson` itself does not interpret codes.
 */
export function isOwnerRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 401 || (status === 409 && code === 'web_owner_changed');
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  declare readonly problem?: Readonly<Record<string, unknown>>;

  constructor(
    status: number,
    code: string,
    problem?: Readonly<Record<string, unknown>>,
  ) {
    super('HTTP request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (problem !== undefined) {
      this.problem = problem;
    }
  }
}

interface ExecuteInput<T> {
  url: string;
  ownerTag: string;
  method: 'GET' | 'POST' | 'PUT';
  body?: unknown;
  signal?: AbortSignal;
  expectedStatus: number;
  schema: JsonParser<T>;
  problemSchema: JsonParser<ProblemDocument>;
  quoteToken?: string;
  cookie?: string;
  credentials: RequestCredentials;
}

export async function requestJson<T>(options: RequestOptions<T>): Promise<T> {
  return execute({
    url: requireApiPath(options.path),
    ownerTag: headerValue(options.ownerTag),
    method: options.method ?? 'GET',
    expectedStatus: options.expectedStatus ?? 200,
    schema: options.schema,
    problemSchema: options.problemSchema,
    credentials: 'same-origin',
    ...(options.body !== undefined ? { body: options.body } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.quoteToken !== undefined
      ? { quoteToken: headerValue(options.quoteToken) }
      : {}),
  });
}

/** Server entry calls this. Browser code does not. */
export async function requestJsonFromOrigin<T>(
  options: ServerRequestOptions<T>,
): Promise<T> {
  const path = requireApiPath(options.path);
  return execute({
    url: resolveOrigin(options.origin, path),
    ownerTag: headerValue(options.ownerTag),
    method: options.method ?? 'GET',
    expectedStatus: options.expectedStatus ?? 200,
    schema: options.schema,
    problemSchema: options.problemSchema,
    credentials: 'omit',
    ...(options.cookie !== '' ? { cookie: headerValue(options.cookie) } : {}),
    ...(options.body !== undefined ? { body: options.body } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.quoteToken !== undefined
      ? { quoteToken: headerValue(options.quoteToken) }
      : {}),
  });
}

async function execute<T>(input: ExecuteInput<T>): Promise<T> {
  if (input.signal?.aborted) {
    throw input.signal.reason;
  }
  const timeout = AbortSignal.timeout(
    input.method === 'GET' ? GET_DEADLINE_MS : WRITE_DEADLINE_MS,
  );
  const signal = input.signal
    ? AbortSignal.any([input.signal, timeout])
    : timeout;
  const headers = new Headers();
  headers.set('Accept', 'application/json');
  headers.set('X-Offscreen-Owner', input.ownerTag);
  if (input.quoteToken !== undefined) {
    headers.set('X-Offscreen-Quote', input.quoteToken);
  }
  if (input.cookie !== undefined) {
    headers.set('cookie', input.cookie);
  }
  let body: string | undefined;
  if (input.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    try {
      body = JSON.stringify(input.body);
    } catch {
      throw invalidInput();
    }
  }

  let response: Response;
  try {
    response = await fetch(input.url, {
      method: input.method,
      headers,
      cache: 'no-store',
      redirect: 'error',
      credentials: input.credentials,
      signal,
      ...(body !== undefined ? { body } : {}),
    });
  } catch (error) {
    throw failure(0, input.signal, timeout, error);
  }

  const text = await readText(response, signal, input.signal, timeout);
  return interpret(
    response.status,
    text,
    input.expectedStatus,
    input.schema,
    input.problemSchema,
  );
}

function interpret<T>(
  status: number,
  text: string,
  expectedStatus: number,
  schema: JsonParser<T>,
  problemSchema: JsonParser<ProblemDocument>,
): T {
  let payload: unknown;
  try {
    payload = text === '' ? undefined : JSON.parse(text);
  } catch {
    if (status === expectedStatus) {
      throw new ApiError(status, 'malformed_response');
    }
    throw new ApiError(status, 'invalid_problem');
  }
  if (status === expectedStatus) {
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError(status, 'malformed_response');
    }
    return parsed.data;
  }
  if (status >= 200 && status < 300) {
    throw new ApiError(status, 'unexpected_status');
  }
  const problem = problemSchema.safeParse(payload);
  if (!problem.success || problem.data.status !== status) {
    throw new ApiError(status, 'invalid_problem');
  }
  throw new ApiError(status, problem.data.code, { ...problem.data });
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
