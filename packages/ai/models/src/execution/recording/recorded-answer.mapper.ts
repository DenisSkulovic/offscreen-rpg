import { createHash } from 'node:crypto';
import { findEffectId } from '../transport/transport.rules.js';
import type { ProviderEndpoint } from '../transport/transport.types.js';
import type { RecordedAnswer } from './recorded-answer.schema.js';
import { findRecordableText } from './recording.rules.js';

/** What of one exchange a recorded answer is made of, beside the body. */
export interface AnsweredExchange {
  readonly requestSha256: string;
  readonly supplier: ProviderEndpoint['supplier'];
  readonly headers: Headers;
}

/** The key of a recorded answer: the SHA-256 of the exact request bytes (MOD-201). */
export function toRequestDigest(wire: Uint8Array): string {
  return createHash('sha256').update(wire).digest('hex');
}

/** The answer of a body that ended whole, if it may be recorded; of the headers only the effect id is kept (MOD-202). */
export function toRecordedAnswer(
  exchange: AnsweredExchange,
  body: Uint8Array,
): RecordedAnswer | undefined {
  const text = findRecordableText(body);
  if (text === undefined) {
    return undefined;
  }
  const effectId = findEffectId(exchange.headers);
  return {
    format: 1,
    requestSha256: exchange.requestSha256,
    supplier: exchange.supplier,
    ...(effectId !== undefined && { effectId }),
    body: text,
  };
}

/** A recorded answer as the supplier's response once more (MOD-205). */
export function toReplayedResponse({
  body,
  effectId,
}: RecordedAnswer): Response {
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream',
      ...(effectId !== undefined && { 'x-generation-id': effectId }),
    },
  });
}
