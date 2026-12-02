/**
 * Strict portable D08 fixture response projection (WEB-CONSTRUCTION W2).
 * Pure and environment-neutral: no `server-only`, no logging, no retry. The caller owns the fetch
 * (redirect:'error', cache:'no-store'), the abort/deadline and owner retirement. Never import
 * credentials here and never throw response payloads.
 */

export type D08Route = 'alpha' | 'beta' | 'compute';
export type D08ReadRoute = 'alpha' | 'beta';

export type D08Dto =
  | { readonly fixtureId: 'alpha'; readonly label: 'Alpha fixture' }
  | { readonly fixtureId: 'beta'; readonly label: 'Beta fixture' }
  | { readonly sum: number };

export type D08RefusedStatus = 400 | 403 | 404 | 413 | 428 | 429;

export type D08Outcome =
  | { readonly kind: 'ok'; readonly dto: D08Dto }
  | {
      readonly kind: 'refused';
      readonly status: D08RefusedStatus;
      readonly code: string;
    }
  | { readonly kind: 'denied' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'protocol' };

const PROTOCOL = Object.freeze({ kind: 'protocol' } as const);
const PROTOCOL_HEADER = 'x-offscreen-web-protocol';
const OWNER_HEADER = 'x-offscreen-owner';
const CONTENT_TYPE = 'application/json; charset=utf-8';
const MAX_BYTES = 4096;
const PLAYER_TAG = /^v1\.player\.[0-9a-f]{64}$/;

/** Exact A2 status/code pairs for non-200 replies. */
const ERROR_PAIRS: Readonly<Record<string, number>> = {
  web_malformed: 400,
  unauthenticated: 401,
  invalid_origin: 403,
  web_forbidden: 403,
  web_not_found: 404,
  web_owner_changed: 409,
  web_body_too_large: 413,
  web_owner_required: 428,
  web_rate_limited: 429,
  web_unavailable: 503,
};

export function d08Path(route: D08Route): string {
  switch (route) {
    case 'alpha':
      return '/api/application/v1/fixtures/alpha';
    case 'beta':
      return '/api/application/v1/fixtures/beta';
    case 'compute':
      return '/api/application/v1/fixtures/compute';
    default:
      throw new TypeError('Invalid D08 route');
  }
}

/** Fixed compute body; never a caller-supplied body. */
export function encodeCompute(left: number, right: number): string {
  for (const n of [left, right]) {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 999) {
      throw new RangeError('Invalid D08 compute operand');
    }
  }
  return JSON.stringify({ left, right });
}

function abortError(signal: AbortSignal): unknown {
  const reason: unknown = signal.reason;
  return reason instanceof Error
    ? reason
    : new DOMException('Aborted', 'AbortError');
}

/** Read at most 4096 bytes; null on overflow. Cancels best effort on any early exit. */
async function readBounded(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  onCheckpoint: (() => void) | undefined,
): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let cancelled = false;
  const cancel = async (): Promise<void> => {
    if (cancelled) return;
    cancelled = true;
    try {
      await reader.cancel();
    } catch {
      /* best effort */
    }
  };
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(abortError(signal));
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  aborted.catch(() => undefined);
  try {
    for (;;) {
      if (signal.aborted) throw abortError(signal);
      const step = await Promise.race([reader.read(), aborted]);
      if (signal.aborted) throw abortError(signal);
      onCheckpoint?.();
      if (step.done) break;
      const chunk = step.value;
      if (!(chunk instanceof Uint8Array)) {
        await cancel();
        return null;
      }
      if (total + chunk.byteLength > MAX_BYTES) {
        await cancel();
        return null;
      }
      chunks.push(chunk);
      total += chunk.byteLength;
    }
  } catch (error) {
    await cancel();
    if (signal.aborted) throw abortError(signal);
    if (error instanceof Error && error.name === 'AbortError') throw error;
    // Checkpoint failures (owner retired) propagate; stream faults are protocol failures.
    if (error instanceof TypeError) return null;
    throw error;
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
    try {
      reader.releaseLock();
    } catch {
      /* already released */
    }
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

function expectedSuccess(
  route: D08Route,
  parsed: unknown,
): { dto: D08Dto; text: string } | null {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return null;
  const rec = parsed as Record<string, unknown>;
  if (
    route === 'alpha' &&
    rec.fixtureId === 'alpha' &&
    rec.label === 'Alpha fixture'
  ) {
    const dto = { fixtureId: 'alpha', label: 'Alpha fixture' } as const;
    return { dto, text: JSON.stringify(dto) };
  }
  if (
    route === 'beta' &&
    rec.fixtureId === 'beta' &&
    rec.label === 'Beta fixture'
  ) {
    const dto = { fixtureId: 'beta', label: 'Beta fixture' } as const;
    return { dto, text: JSON.stringify(dto) };
  }
  if (route === 'compute') {
    const sum = rec.sum;
    if (
      typeof sum === 'number' &&
      Number.isSafeInteger(sum) &&
      sum >= 0 &&
      sum <= 1998
    ) {
      const dto = { sum } as const;
      return { dto, text: JSON.stringify(dto) };
    }
  }
  return null;
}

/**
 * Decode one fixture response. Never trusts declared length, redirects, unmarked or HTML bodies.
 * Throws only for caller abort or a throwing `onCheckpoint`; every wire fault is `protocol`.
 */
export async function decodeD08Response(
  response: Response,
  route: D08Route,
  expectedTag: string,
  signal: AbortSignal,
  onCheckpoint?: () => void,
): Promise<D08Outcome> {
  const fail = async (): Promise<D08Outcome> => {
    try {
      await response.body?.cancel();
    } catch {
      /* best effort */
    }
    return PROTOCOL;
  };
  try {
    d08Path(route);
  } catch {
    return fail();
  }
  if (typeof expectedTag !== 'string' || !PLAYER_TAG.test(expectedTag))
    return fail();
  if (signal.aborted) {
    await fail();
    throw abortError(signal);
  }
  onCheckpoint?.();

  if (
    response.redirected ||
    response.type === 'opaque' ||
    response.type === 'opaqueredirect' ||
    response.type === 'error'
  ) {
    return fail();
  }
  const status = response.status;
  if (status >= 300 && status < 400) return fail();
  if (status !== 200 && !Object.values(ERROR_PAIRS).includes(status))
    return fail();
  if (response.headers.get(PROTOCOL_HEADER) !== '1') return fail();
  if (response.headers.get('content-type') !== CONTENT_TYPE) return fail();
  const ownerHeader = response.headers.get(OWNER_HEADER);
  if (status === 200) {
    if (
      ownerHeader === null ||
      !PLAYER_TAG.test(ownerHeader) ||
      ownerHeader !== expectedTag
    )
      return fail();
  } else if (ownerHeader !== null) {
    return fail();
  }
  if (response.body === null) return PROTOCOL;

  const bytes = await readBounded(response.body, signal, onCheckpoint);
  if (bytes === null) return PROTOCOL;

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return PROTOCOL;
  }
  if (text.charCodeAt(0) === 0xfeff) return PROTOCOL;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return PROTOCOL;
  }
  onCheckpoint?.();

  if (status === 200) {
    const ok = expectedSuccess(route, parsed);
    if (ok === null || ok.text !== text) return PROTOCOL;
    return { kind: 'ok', dto: ok.dto };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return PROTOCOL;
  const code = (parsed as Record<string, unknown>).code;
  if (
    typeof code !== 'string' ||
    !Object.prototype.hasOwnProperty.call(ERROR_PAIRS, code)
  )
    return PROTOCOL;
  if (JSON.stringify({ code }) !== text) return PROTOCOL;
  if (ERROR_PAIRS[code] !== status) return PROTOCOL;
  if (status === 401) return { kind: 'denied' };
  if (status === 409) return { kind: 'changed' };
  if (status === 503) return { kind: 'unavailable' };
  return { kind: 'refused', status: status as D08RefusedStatus, code };
}
