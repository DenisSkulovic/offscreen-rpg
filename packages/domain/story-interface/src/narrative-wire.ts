/**
 * Portable compact narrative wire frame guard (D07-E1-01).
 *
 * Accepts only already-received, complete, HTTP-decoded bytes that hold one
 * compact JSON text (exactly `JSON.stringify` output). It decides *framing*
 * only: size, UTF-8, bounded structure and compact canonical spelling. It is
 * not authority: decoded values still need the domain codec, and the caller
 * owns routes, identity, authorization and settlement.
 *
 * No Node, DOM, network or dependency imports; runs in browsers and Node.
 */

/** Trusted descriptor caps: 1 KiB, 2 KiB, 128 KiB and 192 KiB. */
export type NarrativeFrameCap = 1024 | 2048 | 131072 | 196608;

export type NarrativeFrameDecode =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly reason: 'size' | 'framing' };

const SUPPORTED_CAPS: ReadonlySet<number> = new Set<number>([
  1024, 2048, 131072, 196608,
]);
const MAX_CONTAINER_DEPTH = 16;
const MAX_NODES = 10_000;
const MAX_PUNCTUATION = 20_000;

const SIZE: NarrativeFrameDecode = { ok: false, reason: 'size' };
const FRAMING: NarrativeFrameDecode = { ok: false, reason: 'framing' };

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;
const COLON = 0x3a;
const OPEN_ARRAY = 0x5b;
const CLOSE_ARRAY = 0x5d;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;

/**
 * Quote-aware structural preflight. Bounds nesting and punctuation before the
 * native parser allocates anything proportional to the input structure.
 */
function structureWithinBounds(text: string): boolean {
  const expectedClose: number[] = [];
  let budget = 1;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (inString) {
      if (escaped) escaped = false;
      else if (unit === BACKSLASH) escaped = true;
      else if (unit === QUOTE) inString = false;
      continue;
    }
    switch (unit) {
      case QUOTE:
        inString = true;
        break;
      case OPEN_ARRAY:
      case OPEN_OBJECT:
        if (expectedClose.length >= MAX_CONTAINER_DEPTH) return false;
        expectedClose.push(unit === OPEN_ARRAY ? CLOSE_ARRAY : CLOSE_OBJECT);
        budget += 1;
        break;
      case CLOSE_ARRAY:
      case CLOSE_OBJECT:
        if (expectedClose.pop() !== unit) return false;
        break;
      case COMMA:
      case COLON:
        budget += 1;
        break;
      default:
        break;
    }
    if (budget > MAX_PUNCTUATION) return false;
  }
  return !inString && expectedClose.length === 0;
}

/** Iterative post-parse bound: total nodes (root included) and container depth. */
function parsedShapeWithinBounds(root: unknown): boolean {
  let nodes = 1;
  const pending: Array<{ value: object; depth: number }> = [];
  if (typeof root === 'object' && root !== null)
    pending.push({ value: root, depth: 1 });

  for (let next = pending.pop(); next; next = pending.pop()) {
    if (next.depth > MAX_CONTAINER_DEPTH) return false;
    const children: unknown[] = Array.isArray(next.value)
      ? next.value
      : Object.values(next.value);
    for (const child of children) {
      nodes += 1;
      if (nodes > MAX_NODES) return false;
      if (typeof child === 'object' && child !== null)
        pending.push({ value: child, depth: next.depth + 1 });
    }
  }
  return true;
}

export function decodeCompactNarrativeJson(
  bytes: Uint8Array,
  cap: NarrativeFrameCap,
): NarrativeFrameDecode {
  // Runtime guard: the cap is a trusted descriptor value, never caller HTTP input.
  if (!SUPPORTED_CAPS.has(cap)) return FRAMING;
  if (bytes.byteLength > cap) return SIZE;
  if (bytes.byteLength === 0) return FRAMING;
  // TextDecoder silently strips a BOM, so refuse it on the raw bytes first.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return FRAMING;

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return FRAMING;
  }

  if (!structureWithinBounds(text)) return FRAMING;

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return FRAMING;
  }

  if (!parsedShapeWithinBounds(value)) return FRAMING;

  // Exact compact equality rejects duplicate keys (last-key-wins loss, including
  // escaped aliases), whitespace, alternate escapes, number rewriting, -0,
  // non-finite overflow and integer-key reordering.
  try {
    if (JSON.stringify(value) !== text) return FRAMING;
  } catch {
    return FRAMING;
  }
  return { ok: true, value };
}
