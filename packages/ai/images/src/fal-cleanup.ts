import { isRecord, parseJson, sendOnce } from './http.js';
import { checkRequestId } from './request.js';
import type { Wire } from './fal.js';
import type { CallOptions, CancelOutcome, DisposeOutcome } from './types.js';

// Stopping a job and deleting its data (PIX-25, PIX-26): one request each, over fal's queue API
// and Platform API.
const PLATFORM = 'https://api.fal.ai/v1/models/requests';

export async function requestCancel(
  wire: Wire,
  requestId: string,
  options: CallOptions,
): Promise<CancelOutcome> {
  checkRequestId(requestId);
  const sent = await sendOnce(wire.base, {
    method: 'PUT',
    url: `${wire.requests}/${requestId}/cancel`,
    headers: wire.authorization,
    maxBytes: wire.maxBytes,
    signal: options.signal,
  });
  if (sent.kind === 'failed') {
    return { kind: 'unavailable', reason: sent.reason };
  }
  const kinds: Partial<
    Record<number, 'cancelled' | 'cancel_requested' | 'not_found'>
  > = {
    200: 'cancelled',
    202: 'cancel_requested',
    404: 'not_found',
  };
  const kind = kinds[sent.status];
  if (kind !== undefined) {
    return { kind };
  }
  const body = parseJson(sent.bytes);
  return sent.status === 400 &&
    isRecord(body) &&
    body.status === 'ALREADY_COMPLETED'
    ? { kind: 'finished' }
    : { kind: 'unavailable', reason: 'http_status' };
}

/** Every deleted output file reported without an exception; a malformed answer is not a confirmation. */
function allDeleted(bytes: Uint8Array): boolean {
  const body = parseJson(bytes);
  const results = isRecord(body) ? body.cdn_delete_results : undefined;
  return (
    Array.isArray(results) &&
    results.every((entry) => isRecord(entry) && entry.exception == null)
  );
}

export async function requestDispose(
  wire: Wire,
  requestId: string,
  options: CallOptions,
): Promise<DisposeOutcome> {
  checkRequestId(requestId);
  const sent = await sendOnce(wire.base, {
    method: 'DELETE',
    url: `${PLATFORM}/${requestId}/payloads`,
    headers: wire.authorization,
    maxBytes: wire.maxBytes,
    signal: options.signal,
  });
  if (sent.kind === 'failed') {
    return { kind: 'unavailable', reason: sent.reason };
  }
  if (sent.status === 400) {
    return { kind: 'not_finished' };
  }
  if (sent.status === 404) {
    return { kind: 'not_found' };
  }
  return sent.status === 200 && allDeleted(sent.bytes)
    ? { kind: 'disposed' }
    : { kind: 'unavailable', reason: 'http_status' };
}
