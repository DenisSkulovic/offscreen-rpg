// What the stream guard refuses: caps that cannot hold, and parts that may not reach the SDK (MOD-29).
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { StreamGuardError } from './stream-guard.errors.js';
import type { StreamGuardCaps } from './stream-guard.types.js';

const ALLOWED_PARTS: ReadonlySet<string> = new Set([
  'stream-start',
  'response-metadata',
  'text-start',
  'text-delta',
  'text-end',
  // Reasoning parts are admitted only so the step can settle with its measured usage; validation then refuses the
  // continuation state. They count against the metadata cap and are never offered to a preview sink.
  'reasoning-start',
  'reasoning-delta',
  'reasoning-end',
  // Tool-call steps (W6-05 T05): counted against the metadata cap like every non-text part.
  'tool-input-start',
  'tool-input-delta',
  'tool-input-end',
  'tool-call',
  'finish',
  'ping',
  'error',
]);

const isCap = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Each event, text unit and metadata byte needs at least one raw byte, so the raw cap must cover them. */
export function requireStreamCaps(caps: StreamGuardCaps): void {
  const { events, textUnits, metadataBytes, rawBytes } = caps;
  for (const [name, value] of Object.entries({
    events,
    textUnits,
    metadataBytes,
    rawBytes,
  })) {
    if (!isCap(value)) {
      throw new StreamGuardError(
        'invalid-caps',
        `${name} must be a positive safe integer`,
      );
    }
  }
  if (events > rawBytes || textUnits > rawBytes || metadataBytes > rawBytes) {
    throw new StreamGuardError(
      'invalid-caps',
      'rawBytes must cover events, textUnits and metadataBytes',
    );
  }
}

const encoder = new TextEncoder();

export function measureValue(value: unknown): number {
  try {
    // `JSON.stringify` returns undefined for undefined, functions and symbols.
    const json = JSON.stringify(value, (_key, item: unknown) =>
      item instanceof Error ? { name: item.name, message: item.message } : item,
    ) as string | undefined;
    return encoder.encode(json ?? '').byteLength;
  } catch {
    throw new StreamGuardError('unmeasurable');
  }
}

type Part = LanguageModelV4StreamPart;

/** What one admitted part adds to the tallies. */
export interface PartCharge {
  readonly textId: string | undefined;
  readonly textUnits: number;
  /** The part's metadata, or all of it for a part that is no text. */
  readonly measured: unknown;
}

const isOtherText = (textId: string | undefined, id: string): boolean =>
  textId !== undefined && id !== textId;

export const isAllowedPart = (part: Part): boolean =>
  ALLOWED_PARTS.has(part.type);

/** One text only, under one id: what an allowed part adds, or undefined when it is not supported. */
export function chargePart(
  part: Part,
  textId: string | undefined,
): PartCharge | undefined {
  if (part.type === 'text-delta') {
    const { delta, ...rest } = part;
    return typeof delta !== 'string' || isOtherText(textId, part.id)
      ? undefined
      : { textId: part.id, textUnits: delta.length, measured: rest };
  }
  if (part.type === 'text-start' || part.type === 'text-end') {
    const again = part.type === 'text-start' && textId !== undefined;
    return again || isOtherText(textId, part.id)
      ? undefined
      : { textId: part.id, textUnits: 0, measured: part };
  }
  return { textId, textUnits: 0, measured: part };
}
