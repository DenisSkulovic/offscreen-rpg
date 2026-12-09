import { createHash } from 'node:crypto';

const MAX_CURSOR_LENGTH = 4096;

const bindingOf = (parts: readonly (string | number)[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);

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
  if (cursor.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const { h, p } = value as { h?: unknown; p?: unknown };
  return h === bindingOf(view) && typeof p === 'string' && !p.includes('\0')
    ? p
    : undefined;
}
