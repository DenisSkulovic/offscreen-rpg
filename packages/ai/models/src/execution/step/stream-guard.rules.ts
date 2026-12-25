import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { StreamGuardError } from './stream-guard.errors.js';
import type { StreamGuardCaps } from './stream-guard.types.js';

/** What one admitted part adds to the tallies. */
export interface PartCharge {
  readonly textId: string | undefined;
  readonly textUnits: number;
  /** The part's metadata, or all of it for a part that is no text. */
  readonly measured: unknown;
}

type Part = LanguageModelV4StreamPart;

const ALLOWED_PARTS: ReadonlySet<string> = new Set([
  'stream-start',
  'response-metadata',
  'text-start',
  'text-delta',
  'text-end',
  // Admitted only so the step can settle with its measured usage; validation then refuses the continuation state.
  'reasoning-start',
  'reasoning-delta',
  'reasoning-end',
  'tool-input-start',
  'tool-input-delta',
  'tool-input-end',
  'tool-call',
  'finish',
  'ping',
  'error',
]);

const encoder = new TextEncoder();

/** Each event, text unit and metadata byte needs at least one raw byte, so the raw cap must cover them (MOD-93). */
export function requireStreamCaps(caps: StreamGuardCaps): void {
  const { events, textUnits, metadataBytes, rawBytes } = caps;
  for (const [name, value] of Object.entries({
    events,
    textUnits,
    metadataBytes,
    rawBytes,
  })) {
    if (!isCap(value)) {
      throw new TypeError(`${name} must be a positive safe integer`);
    }
  }
  if (events > rawBytes || textUnits > rawBytes || metadataBytes > rawBytes) {
    throw new TypeError(
      'rawBytes must cover events, textUnits and metadataBytes',
    );
  }
}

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

export function isAllowedPart(part: Part): boolean {
  return ALLOWED_PARTS.has(part.type);
}

/** One text only, under one id: what an allowed part adds, or undefined when it is not supported (MOD-169). */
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

function isCap(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isOtherText(textId: string | undefined, id: string): boolean {
  return textId !== undefined && id !== textId;
}
