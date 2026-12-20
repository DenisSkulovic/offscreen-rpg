import { callSignal, readBounded } from './bounded-body.js';
import type { CallFailure } from './types.js';

/** PIX-22 and PIX-21 policy. */
export const CALL_DEADLINE_MS = 30_000;
const RESPONSE_MAX_BYTES = 256 * 1024;

/**
 * Thrown into the fal client to end a call. Named `AbortError` because the client treats that
 * name as a cancellation: it neither retries it nor resends it to its backup host (PIX-7).
 */
class GuardStop extends Error {
  override readonly name = 'AbortError';
}

/** What one guarded call did: whether it sent, and what its one response said. */
export interface GuardRecord {
  sent: boolean;
  notSent?: 'permit_refused' | 'aborted' | 'refused';
  failure?: CallFailure;
  status?: number;
  requestId?: string;
  billableUnits?: string;
}

export interface GuardRules {
  /** The one method and URL (without its query) this call may send to. */
  readonly method: 'GET' | 'POST';
  readonly url: string;
  /** For a submission: the exact bytes the body must be, and the caller's permit. */
  readonly body?: string;
  readonly permit?: (body: string) => boolean;
  readonly signal?: AbortSignal;
}

const BILLABLE_UNITS = /^\d{1,20}(?:\.\d{1,12})?$/u;

/** The statuses the guard ends a call on, because the client would retry or follow them. */
function stopsHere(status: number): boolean {
  return status === 429 || status >= 500 || (status >= 300 && status < 400);
}

function bodyText(body: unknown): string | undefined {
  return typeof body === 'string' ? body : undefined;
}

/** Whether this request may be sent: its first, to its one target, with its exact bytes, permitted. */
function admit(
  rules: GuardRules,
  record: GuardRecord,
  request: { method: string; target: string; body: string | undefined },
): boolean {
  if (
    record.sent ||
    request.method !== rules.method ||
    request.target.split('?')[0] !== rules.url
  ) {
    // A second request, or one to any other place, is never sent.
    if (!record.sent) {
      record.notSent = 'refused';
      record.failure = 'refused';
    }
    return false;
  }
  if (rules.body !== undefined && request.body !== rules.body) {
    // The client changed the prepared bytes: what the permit would see is not what was prepared.
    record.notSent = 'refused';
    record.failure = 'refused';
    return false;
  }
  if (rules.signal?.aborted === true) {
    record.notSent = 'aborted';
    return false;
  }
  // Only `true` permits: the port's declared type is not trusted at run time (PIX-6).
  const allowed: unknown = rules.permit?.(request.body ?? '') ?? true;
  if (allowed !== true) {
    record.notSent = 'permit_refused';
    return false;
  }
  return true;
}

/** The response facts a caller acts on: its status, request id and billable units. */
function note(record: GuardRecord, response: Response): void {
  record.status = response.status;
  const requestId = response.headers.get('x-fal-request-id');
  if (requestId !== null) {
    record.requestId = requestId;
  }
  const units = response.headers.get('x-fal-billable-units');
  if (units !== null && BILLABLE_UNITS.test(units)) {
    record.billableUnits = units;
  }
}

/**
 * A fetch that lets one call make exactly one request, to exactly its target, after its permit,
 * within the call deadline and the response bound. Every end other than a usable response is a
 * `GuardStop`, so the client returns at once and the record says what happened (PIX-6, PIX-7).
 */
export function guardedFetch(
  base: typeof fetch,
  rules: GuardRules,
): { fetch: typeof fetch; record: GuardRecord } {
  const record: GuardRecord = { sent: false };
  const stop = (failure?: CallFailure): never => {
    if (failure !== undefined) {
      record.failure ??= failure;
    }
    throw new GuardStop(record.failure ?? 'stopped');
  };
  const guarded = async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const target = String(input instanceof Request ? input.url : input);
    const method = (init.method ?? 'GET').toUpperCase();
    const body = bodyText(init.body);
    if (!admit(rules, record, { method, target, body })) {
      return stop();
    }
    const call = callSignal(rules.signal, CALL_DEADLINE_MS);
    const ended = () => stop(call.signal.aborted ? call.why() : 'transport');
    record.sent = true;
    const response = await base(target, {
      method,
      ...(init.headers === undefined ? {} : { headers: init.headers }),
      ...(body === undefined ? {} : { body }),
      signal: call.signal,
      redirect: 'manual',
    }).catch(ended);
    note(record, response);
    if (stopsHere(response.status)) {
      await response.body?.cancel().catch(() => undefined);
      return stop('http_status');
    }
    const bytes = await readBounded(response, RESPONSE_MAX_BYTES).catch(ended);
    if (bytes === 'too_large') {
      return stop('malformed');
    }
    return new Response(bytes.byteLength === 0 ? null : bytes, {
      status: response.status,
      headers: response.headers,
    });
  };
  return { fetch: guarded, record };
}
