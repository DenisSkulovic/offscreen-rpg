import { createHash } from 'node:crypto';
import { readCursorPayload } from '../../cursors/cursor-payload.rules.js';
import type { EditionRef } from '../../versions/edition.types.js';
import type { CursorKey, SearchMode } from './search.types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCORE_TEXT = /^\d+(\.\d+)?(e[+-]?\d+)?$/i;

/** Binds a cursor to its edition, mode and query so it cannot be replayed elsewhere. */
export function cursorBinding(
  ref: EditionRef,
  mode: SearchMode,
  query: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify([ref.collectionId, ref.edition, mode, query]))
    .digest('hex')
    .slice(0, 16);
}

export function encodeCursor(binding: string, key: CursorKey): string {
  const payload: Record<string, string> = {
    h: binding,
    p: key.path,
    d: key.documentId,
  };
  if (key.score !== undefined) {
    payload.s = key.score;
  }
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function readPosition(
  p: unknown,
  d: unknown,
): { readonly path: string; readonly documentId: string } | undefined {
  return typeof p === 'string' &&
    p.length > 0 &&
    p.length <= 320 &&
    typeof d === 'string' &&
    UUID.test(d)
    ? { path: p, documentId: d }
    : undefined;
}

/** Returns the key, or undefined for any malformed, foreign or oversized cursor. */
export function decodeCursor(
  cursor: string,
  binding: string,
  mode: SearchMode,
): CursorKey | undefined {
  const payload = readCursorPayload(cursor);
  if (payload === undefined) {
    return undefined;
  }
  const { h, p, d, s, ...rest } = payload;
  const position = readPosition(p, d);
  if (Object.keys(rest).length > 0 || h !== binding || position === undefined) {
    return undefined;
  }
  if (mode === 'content') {
    return typeof s === 'string' && SCORE_TEXT.test(s)
      ? { score: s, ...position }
      : undefined;
  }
  return s === undefined ? position : undefined;
}
