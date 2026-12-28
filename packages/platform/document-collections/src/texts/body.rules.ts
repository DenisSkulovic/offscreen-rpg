import { calculateDigest } from '@offscreen/text-versioning';
import { DOCUMENT_LIMITS } from '../schemas/limits.types.js';

export interface PreparedBody {
  readonly sha256: string;
  readonly utf8Bytes: number;
  readonly text: string;
}

/** A body to store, with the stored text of the version it replaces (its delta base) when it has one. */
export interface PlannedBody {
  readonly body: PreparedBody;
  readonly baseTextId?: string;
}

export type BodyCheck =
  | { readonly kind: 'ok'; readonly body: PreparedBody }
  | {
      readonly kind: 'invalid';
      readonly reason: 'too_large' | 'ill_formed' | 'nul';
    };

export interface ChunkBound {
  readonly startCp: number;
  readonly endCp: number;
}

/** Maximum Unicode code points of one search chunk (PostgreSQL `substr` unit). */
export const CHUNK_MAX_CP = 4096;

const LF = 10;

/** The whitespace code points a chunk may end after. */
const WHITESPACE: ReadonlySet<number> = new Set([
  9, 10, 11, 12, 13, 32, 0xa0, 0x16_80, 0x20_00, 0x20_01, 0x20_02, 0x20_03,
  0x20_04, 0x20_05, 0x20_06, 0x20_07, 0x20_08, 0x20_09, 0x20_0a, 0x20_28,
  0x20_29, 0x20_2f, 0x20_5f, 0x30_00, 0xfe_ff,
]);

/**
 * Validates and hashes one body. Runs outside any transaction (hashing a body
 * must not hold a lock). A body is never truncated or refused for search reasons.
 */
export function prepareBody(text: string): BodyCheck {
  const utf8Bytes = Buffer.byteLength(text, 'utf8');
  if (utf8Bytes > DOCUMENT_LIMITS.bodyBytes) {
    return { kind: 'invalid', reason: 'too_large' };
  }
  if (!text.isWellFormed()) {
    return { kind: 'invalid', reason: 'ill_formed' };
  }
  if (text.includes('\0')) {
    return { kind: 'invalid', reason: 'nul' };
  }
  const sha256 = calculateDigest(text);
  return { kind: 'ok', body: { sha256, utf8Bytes, text } };
}

/**
 * Splits a body into half-open code-point ranges of at most CHUNK_MAX_CP, in order and
 * covering the whole text. Each chunk ends after the last paragraph break (`\n\n`) in its
 * window, else after the last line break, else after the last whitespace; with none of
 * these it splits at the limit. No token counting. A phrase crossing a chunk boundary is
 * not matched by ranked search (documented limit; `grep` still finds it). Pure and
 * deterministic.
 */
export function chunkBounds(text: string): ChunkBound[] {
  const codePoints: number[] = [];
  for (const char of text) {
    codePoints.push(char.codePointAt(0) ?? 0);
  }
  const total = codePoints.length;

  const bounds: ChunkBound[] = [];
  let start = 0;
  while (start < total) {
    const limit = Math.min(start + CHUNK_MAX_CP, total);
    const end = limit === total ? total : chunkEnd(codePoints, start, limit);
    bounds.push({ startCp: start, endCp: end });
    start = end;
  }
  return bounds;
}

/**
 * The text of each chunk, cut by the same code-point offsets as `substr(text, start + 1,
 * end - start)`. Cut in the application so the database never re-detoasts an 8 MiB body
 * once per chunk (measured to exceed the statement timeout).
 */
export function chunkTexts(
  text: string,
  bounds: readonly ChunkBound[],
): string[] {
  const chunks: string[] = [];
  let unit = 0;
  for (const bound of bounds) {
    const from = unit;
    for (
      let remaining = bound.endCp - bound.startCp;
      remaining > 0;
      remaining -= 1
    ) {
      unit += (text.codePointAt(unit) ?? 0) > 0xff_ff ? 2 : 1;
    }
    chunks.push(text.slice(from, unit));
  }
  return chunks;
}

/** Scans the window backwards once; the paragraph break outranks any later line break. */
function chunkEnd(
  codePoints: readonly number[],
  start: number,
  limit: number,
): number {
  let lineEnd: number | undefined;
  let spaceEnd: number | undefined;
  for (let index = limit - 1; index >= start; index -= 1) {
    const cp = codePoints[index] ?? 0;
    if (isParagraphBreak(codePoints, index, limit)) {
      return index + 2;
    }
    if (cp === LF) {
      lineEnd ??= index + 1;
    } else if (WHITESPACE.has(cp)) {
      spaceEnd ??= index + 1;
    }
  }
  return lineEnd ?? spaceEnd ?? limit;
}

function isParagraphBreak(
  codePoints: readonly number[],
  index: number,
  limit: number,
): boolean {
  return (
    codePoints[index] === LF &&
    index + 1 < limit &&
    codePoints[index + 1] === LF
  );
}
