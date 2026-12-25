import { createHash } from 'node:crypto';
import { readCursorPayload } from '../../cursors/cursor-payload.rules.js';

/** An opaque document-path keyset cursor bound to one exact view. Never authority. */
export function encodePathCursor(
  view: readonly (string | number)[],
  path: string,
): string {
  return Buffer.from(
    JSON.stringify({ h: bindingOf(view), p: path }),
    'utf8',
  ).toString('base64url');
}

/** The path, or undefined for a malformed, oversized or foreign cursor. */
export function decodePathCursor(
  view: readonly (string | number)[],
  cursor: string,
): string | undefined {
  const payload = readCursorPayload(cursor);
  if (payload === undefined) {
    return undefined;
  }
  const { h, p } = payload;
  return h === bindingOf(view) && typeof p === 'string' && !p.includes('\0')
    ? p
    : undefined;
}

function bindingOf(parts: readonly (string | number)[]): string {
  return createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex')
    .slice(0, 16);
}
