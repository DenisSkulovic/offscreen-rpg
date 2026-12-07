/**
 * One native Fetch execution for browser and server reads.
 * Features choose the path, schema and expected status. This module does not.
 */

export type JsonParser<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

type ProblemDocument = {
  status: number;
  code: string;
  certainAfter?: string | undefined;
};

export type RequestOptions<T> = {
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
};

export type ServerRequestOptions<T> = RequestOptions<T> & {
  /** Already validated internal API origin. This module does not read the environment. */
  origin: string;
  /** Incoming request cookie. Not read from ambient state. */
  cookie: string;
};

const GET_DEADLINE_MS = 10_000;
const WRITE_DEADLINE_MS = 15_000;

/** A failed HTTP call. The message never includes a body, token, cookie or URL. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  declare readonly certainAfter?: string;

  constructor(status: number, code: string, certainAfter?: string) {
    super('HTTP request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (certainAfter !== undefined) {
      this.certainAfter = certainAfter;
    }
  }
}

type ExecuteInput<T> = {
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
};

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
      throw new ApiError(0, 'transport');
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
    throw transportFailure(input.signal, timeout, error);
  }

  const text = await readText(response, input.signal, timeout);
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
  const certainAfter =
    status === 404 &&
    problem.data.code === 'launch_unknown' &&
    problem.data.certainAfter !== undefined
      ? problem.data.certainAfter
      : undefined;
  throw new ApiError(status, problem.data.code, certainAfter);
}

async function readText(
  response: Response,
  caller: AbortSignal | undefined,
  timeout: AbortSignal,
): Promise<string> {
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
  if (signal.aborted) {
    throw stopped(response, caller, timeout, signal.reason);
  }
  let remove = () => {};
  try {
    return await new Promise<string>((resolve, reject) => {
      const onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      remove = () => signal.removeEventListener('abort', onAbort);
      response.text().then(
        (value) => {
          remove();
          resolve(value);
        },
        (error: unknown) => {
          remove();
          reject(error);
        },
      );
    });
  } catch (error) {
    await response.body?.cancel().catch(() => undefined);
    throw stopped(response, caller, timeout, error);
  }
}

function stopped(
  response: Response,
  caller: AbortSignal | undefined,
  timeout: AbortSignal,
  error: unknown,
): unknown {
  if (caller?.aborted) {
    return caller.reason;
  }
  if (response.status === 401 || response.status === 404) {
    return new ApiError(response.status, 'invalid_problem');
  }
  if (timeout.aborted || isTimeout(error)) {
    return new ApiError(0, 'timeout');
  }
  return new ApiError(0, 'transport');
}

function transportFailure(
  caller: AbortSignal | undefined,
  timeout: AbortSignal,
  error: unknown,
): unknown {
  if (caller?.aborted) {
    return caller.reason;
  }
  if (timeout.aborted || isTimeout(error)) {
    return new ApiError(0, 'timeout');
  }
  return new ApiError(0, 'transport');
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}

function headerValue(value: string): string {
  if (typeof value !== 'string' || value.length === 0 || hasControl(value)) {
    throw new ApiError(0, 'transport');
  }
  return value;
}

function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** The path Fetch will request, unchanged, once it is inside `/api/`. */
function requireApiPath(path: string): string {
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//')
  ) {
    throw new ApiError(0, 'transport');
  }
  if (path.includes('\\') || path.includes('#') || hasControl(path)) {
    throw new ApiError(0, 'transport');
  }
  const queryAt = path.indexOf('?');
  const pathname = queryAt === -1 ? path : path.slice(0, queryAt);
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new ApiError(0, 'transport');
  }
  // Both readings must stay inside: decoding first would turn `%2F` into a segment that
  // Fetch does not see, letting a later `..` climb out.
  if (
    decoded.includes('\\') ||
    hasControl(decoded) ||
    !underApi(decoded) ||
    !new URL(path, 'http://api.invalid').pathname.startsWith('/api/')
  ) {
    throw new ApiError(0, 'transport');
  }
  return path;
}

function underApi(pathname: string): boolean {
  const stack: string[] = [];
  for (const segment of pathname.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (stack.length === 0) {
        return false;
      }
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack[0] === 'api' && stack.length >= 2;
}

function resolveOrigin(origin: string, path: string): string {
  let base: URL;
  try {
    base = new URL(origin);
  } catch {
    throw new ApiError(0, 'transport');
  }
  if (
    base.username !== '' ||
    base.password !== '' ||
    (base.protocol !== 'http:' && base.protocol !== 'https:') ||
    base.pathname !== '/' ||
    base.search !== '' ||
    base.hash !== ''
  ) {
    throw new ApiError(0, 'transport');
  }
  const url = new URL(path, base);
  if (url.origin !== base.origin) {
    throw new ApiError(0, 'transport');
  }
  return url.href;
}
