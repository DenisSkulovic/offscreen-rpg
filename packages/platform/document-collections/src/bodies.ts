import { createHash } from 'node:crypto';
import { MAX_BODY_BYTES } from './db/tables.js';

/** The lowercase hex SHA-256 of a text's UTF-8 bytes: a body's identity. */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Maximum Unicode code points of one search chunk (PostgreSQL `substr` unit). */
export const CHUNK_MAX_CP = 4096;

export interface PreparedBody {
  readonly sha256: string;
  readonly utf8Bytes: number;
  readonly text: string;
}

export type BodyCheck =
  | { readonly kind: 'ok'; readonly body: PreparedBody }
  | {
      readonly kind: 'invalid';
      readonly reason: 'too-large' | 'ill-formed' | 'nul';
    };

/**
 * Validates and hashes one body. Runs outside any transaction (hashing an 8 MiB body
 * must not hold a lock). A body is never truncated or refused for search reasons.
 */
export function prepareBody(text: string): BodyCheck {
  const utf8Bytes = Buffer.byteLength(text, 'utf8');
  if (utf8Bytes > MAX_BODY_BYTES) {
    return { kind: 'invalid', reason: 'too-large' };
  }
  if (!text.isWellFormed()) {
    return { kind: 'invalid', reason: 'ill-formed' };
  }
  if (text.includes('\0')) {
    return { kind: 'invalid', reason: 'nul' };
  }
  const sha256 = sha256Hex(text);
  return { kind: 'ok', body: { sha256, utf8Bytes, text } };
}

export interface ChunkBound {
  readonly startCp: number;
  readonly endCp: number;
}

const LF = 10;

function isWhitespaceCodePoint(cp: number): boolean {
  return (
    cp === 32 ||
    (cp >= 9 && cp <= 13) ||
    cp === 0xa0 ||
    cp === 0x1680 ||
    (cp >= 0x2000 && cp <= 0x200a) ||
    cp === 0x2028 ||
    cp === 0x2029 ||
    cp === 0x202f ||
    cp === 0x205f ||
    cp === 0x3000 ||
    cp === 0xfeff
  );
}

/**
 * Splits a body into half-open code-point ranges of at most CHUNK_MAX_CP, in order and
 * covering the whole text. Each chunk ends after the last paragraph break (`\n\n`) in its
 * window, else after the last line break, else after the last whitespace; with none of
 * these it splits at the limit. No token counting. A phrase crossing a chunk boundary is
 * not matched by ranked search (documented limit; `grep` still finds it). Pure and
 * deterministic; shared with Story Play for working documents.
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

/** Scans the window backwards once; the paragraph break outranks any later line break. */
function chunkEnd(
  codePoints: readonly number[],
  start: number,
  limit: number,
): number {
  let lineEnd = 0;
  let spaceEnd = 0;
  for (let index = limit - 1; index >= start; index -= 1) {
    const cp = codePoints[index];
    if (cp === LF) {
      if (index + 1 < limit && codePoints[index + 1] === LF) {
        return index + 2;
      }
      if (lineEnd === 0) {
        lineEnd = index + 1;
      }
    } else if (
      spaceEnd === 0 &&
      cp !== undefined &&
      isWhitespaceCodePoint(cp)
    ) {
      spaceEnd = index + 1;
    }
  }
  return lineEnd || spaceEnd || limit;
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
      unit += (text.codePointAt(unit) ?? 0) > 0xffff ? 2 : 1;
    }
    chunks.push(text.slice(from, unit));
  }
  return chunks;
}
