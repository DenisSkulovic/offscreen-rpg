import { createHash } from 'node:crypto';
import type {
  ModelCallInput,
  ModelCallResult,
  Row,
} from './model-call.types.js';

const WORK_LIMIT = new Set(['attempts_exhausted', 'envelope_exceeded']);

export const toReservationKey = (callId: string, attempt: number): string =>
  `model-call/${callId}/${String(attempt)}`;

export const readAttemptNumber = (reservationKey: string): number =>
  Number(reservationKey.slice(reservationKey.lastIndexOf('/') + 1));

export const digestBytes = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');

/** A call in these states may still be sent; any other is resolved from its record. */
export const isSendable = (row: Row) =>
  row.state === 'recorded' || row.state === 'reserved';

/** Nothing of the call has been sent: it may be sent now, or again after its release (MEX-62). */
export const isUnsent = (row: Row) =>
  isSendable(row) || row.state === 'released';

/** The line of a run refused for its input (MEX-206): which of the two it was, and no content. */
export const toInputRefusalLog = (
  { operationId, ordinal }: Pick<ModelCallInput, 'operationId' | 'ordinal'>,
  recorded: string | undefined,
): string =>
  `model call: operation ${operationId} call ${String(ordinal)} ${
    recorded === undefined
      ? 'has a recorded input that is missing or damaged'
      : 'was run with another input than it recorded'
  }`;

/** The cutoff is fixed with the record; reaching it is past it (MEX-9). */
export const isPastCutoff = (row: Row, now: Date): boolean =>
  now.getTime() >= Date.parse(row.deadline);

/** How a final refusal ends the call (MEX-101, MEX-102). */
export function toFinalRefusal(reason: string): ModelCallResult {
  if (reason === 'frozen') {
    return { kind: 'failed', reason: 'paused' };
  }
  const other = reason === 'operation_expired' ? 'deadline' : 'model_failure';
  return {
    kind: 'failed',
    reason: WORK_LIMIT.has(reason) ? 'work_limit' : other,
  };
}

/** A refused authorization ends the call only for a final reason; otherwise a later run may send. */
export const toAuthorizationRefusal = (reason: string): ModelCallResult =>
  ['attempts_exhausted', 'envelope_exceeded', 'frozen'].includes(reason)
    ? toFinalRefusal(reason)
    : { kind: 'released' };
