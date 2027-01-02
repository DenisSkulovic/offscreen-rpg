import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { PreparedWire } from '@offscreen/models/execution';
import type {
  CallSummary,
  ModelCallInput,
  ModelCallResult,
  RecordedInputs,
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

/** What a call came to, from its row alone (MEX-224). */
export function summarizeCall({
  ordinal,
  state,
  reservationKey,
  createdAt,
  usageAttemptId,
  evidence,
  inputs,
}: Row): CallSummary {
  const stopReason = evidence?.finishReason;
  return {
    ordinal,
    state,
    try: readAttemptNumber(reservationKey),
    recordedAt: createdAt,
    usageAttemptId,
    tokens: evidence?.usage ?? {},
    ...(stopReason !== undefined && { stopReason }),
    settledFromRecord: state === 'settled' && evidence === null,
    ...(inputs !== null && { inputs }),
  };
}

/** What a call is recorded with beside its text (MEX-221, MEX-222); unnamed instructions are refused (MEX-223). */
export function toRecordedInputs(
  {
    instructionIds,
    turnWording,
  }: Pick<ModelCallInput, 'instructionIds' | 'turnWording'>,
  { inputs }: Pick<PreparedWire, 'inputs'>,
): RecordedInputs {
  const named = Object.values(instructionIds);
  if (named.length === 0 || named.includes('')) {
    throw new Error('a model call names no identity of its instructions');
  }
  return {
    instructions: {
      ...instructionIds,
      ...(turnWording !== undefined && { turn: turnWording }),
    },
    ...inputs,
  };
}

/** What a call recorded, or what it would now be sent with. */
interface ComparedInput {
  readonly text: string | undefined;
  readonly inputs: unknown;
}

/**
 * Why a call may not be sent as `offered` (MEX-206): the message of the refusal, without content, or
 * none where the two are the same. The development Collector lists the messages
 * (`telemetry/call-log.client.ts`).
 */
export function findInputRefusal(
  recorded: ComparedInput,
  offered: ComparedInput,
): string | undefined {
  if (recorded.text === undefined || recorded.inputs === null) {
    return 'model call recorded input is missing or damaged';
  }
  if (recorded.text !== offered.text) {
    return 'model call run with another input than it recorded';
  }
  return isDeepStrictEqual(recorded.inputs, offered.inputs)
    ? undefined
    : 'model call run with another wording, tool, model or setting than it recorded';
}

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
