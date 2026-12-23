import type {
  CancelOutcome,
  DisposeOutcome,
} from '../image-job/image-generator.types.js';
import { isRecord, parseJson } from './http-body.mapper.js';
import type { Sent } from './http.types.js';

/** PIX-25. */
export function readCancelResponse(sent: Sent): CancelOutcome {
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

/** PIX-26. */
export function readDisposeResponse(sent: Sent): DisposeOutcome {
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
