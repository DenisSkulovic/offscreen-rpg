import type { CommandV1 } from '@offscreen/campaign-contracts/narrative-campaign';
import {
  parseNarrativeCommand,
  parseNarrativeDomainRefusal,
  parseNarrativeSuccess,
  type NarrativeDomainRefusal,
  type NarrativeSuccess,
} from '@offscreen/campaign-contracts/narrative-dto';
import {
  buildNarrativeTarget,
  parseNarrativeTarget,
  type NarrativeRoute,
  type NarrativeRouteDescriptor,
} from '@offscreen/campaign-contracts/narrative-routes';
import { decodeCompactNarrativeJson } from '@offscreen/campaign-contracts/narrative-wire';
import {
  beginNarrativeResponseFrame,
  type NarrativeResponseCap,
} from './narrative-response-frame';

/**
 * Environment-neutral narrative exchange (D07-E1-07 T01): canonical request
 * preparation and marked response validation. It has no fetch, timer, owner
 * effect or storage; the caller owns all of those. A consumed response
 * resolves only after the actual body cleanup has finished.
 */

export type PreparedNarrativeRequest = Readonly<{
  method: 'GET' | 'PUT';
  target: string;
  body: string | null;
}>;

export type ValidatedNarrativeRequest = Readonly<{
  descriptor: NarrativeRouteDescriptor;
  command: CommandV1 | null;
  body: string | null;
}>;

export type NarrativeHostRefusal =
  | { readonly status: 400; readonly code: 'web_malformed' }
  | { readonly status: 403; readonly code: 'invalid_origin' | 'web_forbidden' }
  | { readonly status: 404; readonly code: 'web_not_found' }
  | { readonly status: 413; readonly code: 'web_body_too_large' }
  | { readonly status: 428; readonly code: 'web_owner_required' }
  | { readonly status: 429; readonly code: 'web_rate_limited' };

export type NarrativeExchangeOutcome =
  | { readonly kind: 'ok'; readonly success: NarrativeSuccess }
  | { readonly kind: 'domain'; readonly refusal: NarrativeDomainRefusal }
  | ({ readonly kind: 'host-refused' } & NarrativeHostRefusal)
  | { readonly kind: 'denied' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'protocol' }
  | { readonly kind: 'cancelled' };

export type NarrativeCleanup = 'settled' | 'cleanup-failed';

export type NarrativeConsumedResponse = Readonly<{
  outcome: NarrativeExchangeOutcome;
  cleanup: NarrativeCleanup;
}>;

const PLAYER_TAG = /^v1\.player\.[0-9a-f]{64}$(?![\s\S])/;
const CONTENT_TYPE = 'application/json; charset=utf-8';
const MARKER_HEADER = 'X-Offscreen-Web-Protocol';
const OWNER_HEADER = 'X-Offscreen-Owner';
const ERROR_CAP: NarrativeResponseCap = 1024;
const ACCEPTED_STATUS = new Set([
  200, 202, 400, 401, 403, 404, 409, 413, 428, 429, 503,
]);

const PROTOCOL: NarrativeExchangeOutcome = Object.freeze({ kind: 'protocol' });
const CANCELLED: NarrativeExchangeOutcome = Object.freeze({
  kind: 'cancelled',
});
const UNAVAILABLE: NarrativeExchangeOutcome = Object.freeze({
  kind: 'unavailable',
});
const DENIED: NarrativeExchangeOutcome = Object.freeze({ kind: 'denied' });
const CHANGED: NarrativeExchangeOutcome = Object.freeze({ kind: 'changed' });

// ---- request preparation -------------------------------------------------

/**
 * Builds the one canonical immutable request for a route. PUT input must be
 * the exact command for that route; nothing is regenerated or normalized.
 * Returns null for any invalid input, never an error.
 */
export function prepareNarrativeRequest(
  route: NarrativeRoute,
  input?: unknown,
): PreparedNarrativeRequest | null {
  try {
    const built = buildNarrativeTarget(route);
    if (built === null) return null;
    // Re-parse so the descriptor, route and cursor are detached from the input.
    const descriptor = parseNarrativeTarget(built.method, built.target);
    if (descriptor === null) return null;
    let body: string | null = null;
    if (descriptor.method === 'GET') {
      if (input !== undefined) return null;
    } else {
      const command = parseNarrativeCommand(descriptor.route, input);
      if (command === null) return null;
      body = JSON.stringify(command);
    }
    const prepared: PreparedNarrativeRequest = Object.freeze({
      method: descriptor.method,
      target: descriptor.target,
      body,
    });
    return validateNarrativeRequest(prepared) === null ? null : prepared;
  } catch {
    return null;
  }
}

/**
 * Validation boundary for a prepared request: canonical target, exact method,
 * compact framed body within the route cap, and a command that correlates to
 * the URL. Returns the original body string. Not authorization or retry proof.
 */
export function validateNarrativeRequest(
  prepared: PreparedNarrativeRequest,
): ValidatedNarrativeRequest | null {
  try {
    const method: unknown = prepared.method;
    const target: unknown = prepared.target;
    const body: unknown = prepared.body;
    if (typeof method !== 'string' || typeof target !== 'string') return null;
    const descriptor = parseNarrativeTarget(method, target);
    if (descriptor === null) return null;
    if (descriptor.method === 'GET') {
      return body === null
        ? Object.freeze({ descriptor, command: null, body: null })
        : null;
    }
    const cap = descriptor.requestCap;
    if (typeof body !== 'string' || (cap !== 2048 && cap !== 196608))
      return null;
    // UTF-16 length never exceeds the encoded byte length of valid text.
    if (body.length > cap) return null;
    const framed = decodeCompactNarrativeJson(
      new TextEncoder().encode(body),
      cap,
    );
    if (!framed.ok) return null;
    const command = parseNarrativeCommand(descriptor.route, framed.value);
    if (command === null) return null;
    return Object.freeze({ descriptor, command, body });
  } catch {
    return null;
  }
}

// ---- response consumption ------------------------------------------------

/** Header envelope check; returns the accepted status or null. */
function acceptedStatus(
  response: Response,
  expectedTag: string,
): number | null {
  if (
    response.redirected ||
    response.type === 'opaque' ||
    response.type === 'opaqueredirect' ||
    response.type === 'error'
  )
    return null;
  const status = response.status;
  if (!ACCEPTED_STATUS.has(status)) return null;
  const headers = response.headers;
  if (headers.get(MARKER_HEADER) !== '1') return null;
  if (headers.get('Content-Type') !== CONTENT_TYPE) return null;
  const encoding = headers.get('Content-Encoding');
  if (encoding !== null && encoding !== 'identity') return null;
  const owner = headers.get(OWNER_HEADER);
  if (status === 200 || status === 202) {
    if (owner !== expectedTag) return null;
  } else if (owner !== null) {
    return null;
  }
  return status;
}

/** Exact static D08 host envelope; never a DTO or receipt validator. */
function hostOutcome(status: number, value: unknown): NarrativeExchangeOutcome {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return PROTOCOL;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return PROTOCOL;
  if (
    Object.getOwnPropertyNames(value).length !== 1 ||
    Object.getOwnPropertySymbols(value).length !== 0
  )
    return PROTOCOL;
  const desc = Object.getOwnPropertyDescriptor(value, 'code');
  if (desc === undefined || !desc.enumerable || !('value' in desc))
    return PROTOCOL;
  const code: unknown = desc.value;
  switch (code) {
    case 'unauthenticated':
      return status === 401 ? DENIED : PROTOCOL;
    case 'web_owner_changed':
      return status === 409 ? CHANGED : PROTOCOL;
    case 'web_unavailable':
      return status === 503 ? UNAVAILABLE : PROTOCOL;
    case 'web_malformed':
      return status === 400
        ? Object.freeze({ kind: 'host-refused', status, code })
        : PROTOCOL;
    case 'invalid_origin':
    case 'web_forbidden':
      return status === 403
        ? Object.freeze({ kind: 'host-refused', status, code })
        : PROTOCOL;
    case 'web_not_found':
      return status === 404
        ? Object.freeze({ kind: 'host-refused', status, code })
        : PROTOCOL;
    case 'web_body_too_large':
      return status === 413
        ? Object.freeze({ kind: 'host-refused', status, code })
        : PROTOCOL;
    case 'web_owner_required':
      return status === 428
        ? Object.freeze({ kind: 'host-refused', status, code })
        : PROTOCOL;
    case 'web_rate_limited':
      return status === 429
        ? Object.freeze({ kind: 'host-refused', status, code })
        : PROTOCOL;
    default:
      return PROTOCOL;
  }
}

function correlate(
  request: ValidatedNarrativeRequest,
  status: number,
  value: unknown,
): NarrativeExchangeOutcome {
  const route = request.descriptor.route;
  if (status === 200 || status === 202) {
    const success = parseNarrativeSuccess(
      route,
      status,
      value,
      request.command,
    );
    return success === null ? PROTOCOL : { kind: 'ok', success };
  }
  const refusal = parseNarrativeDomainRefusal(route, status, value);
  if (refusal !== null) return { kind: 'domain', refusal };
  return hostOutcome(status, value);
}

function bodyOf(response: Response): ReadableStream<Uint8Array> | null {
  try {
    return response.body;
  } catch {
    return null;
  }
}

/** Cancels an unread body and awaits the actual cancellation. */
async function cancelUnread(
  body: ReadableStream<Uint8Array> | null,
): Promise<NarrativeCleanup> {
  if (body === null) return 'settled';
  try {
    await body.cancel();
    return 'settled';
  } catch {
    return 'cleanup-failed';
  }
}

/**
 * Validates a marked response and reads at most the route cap through the
 * actual 03 reader. Resolves only after the body cleanup finished. No owner
 * effect, no raw error, no payload after abort or cleanup failure.
 */
export async function consumeNarrativeResponse(
  response: Response,
  request: ValidatedNarrativeRequest,
  expectedTag: string,
  signal: AbortSignal,
  checkpoint?: () => void,
): Promise<NarrativeConsumedResponse> {
  const body = bodyOf(response);
  const stale = (): boolean => {
    if (signal.aborted) return true;
    try {
      checkpoint?.();
    } catch {
      return true;
    }
    return signal.aborted;
  };

  let status: number | null = null;
  try {
    if (PLAYER_TAG.test(expectedTag) && !stale())
      status = acceptedStatus(response, expectedTag);
  } catch {
    status = null;
  }
  if (status === null) {
    // Invalid envelope: the payload is never read, only cancelled.
    const cleanup = await cancelUnread(body);
    return { outcome: stale() ? CANCELLED : PROTOCOL, cleanup };
  }

  const cap: NarrativeResponseCap =
    status === 200 || status === 202
      ? request.descriptor.responseCap
      : ERROR_CAP;
  let outcome: NarrativeExchangeOutcome = PROTOCOL;
  let cleanup: NarrativeCleanup;
  try {
    const frame = beginNarrativeResponseFrame(body, cap, signal, checkpoint);
    let decoded: Awaited<typeof frame.result> | null = null;
    try {
      decoded = await frame.result;
    } catch {
      decoded = null;
    }
    // The actual reader cleanup is always awaited before anything is published.
    cleanup = await frame.settled;
    if (cleanup === 'settled' && decoded !== null && decoded.ok) {
      outcome = correlate(request, status, decoded.value);
    }
  } catch {
    return { outcome: PROTOCOL, cleanup: await cancelUnread(body) };
  }
  if (stale()) outcome = CANCELLED;
  else if (cleanup === 'cleanup-failed') outcome = PROTOCOL;
  return { outcome, cleanup };
}
