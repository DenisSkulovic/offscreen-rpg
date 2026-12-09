/** Logical-path envelope (LIB E1 §3): case-sensitive NFC, bounded, no ancestor/file collision. */
export const MAX_PATH_UTF16 = 320;
export const MAX_PATH_BYTES = 1024;
export const MAX_PATH_SEGMENTS = 16;

export type PathReason =
  | 'not-string'
  | 'not-nfc'
  | 'ill-formed'
  | 'too-long'
  | 'too-many-segments'
  | 'empty-segment'
  | 'dot-segment'
  | 'forbidden-character';

// C0, DEL, C1 controls, backslash and colon.
// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\\:]/u;

/** Returns the first violated rule, or `undefined` for a valid path. Never normalizes. */
export function pathViolation(path: string): PathReason | undefined {
  if (typeof path !== 'string') {
    return 'not-string';
  }
  if (!path.isWellFormed()) {
    return 'ill-formed';
  }
  if (path.normalize('NFC') !== path) {
    return 'not-nfc';
  }
  if (path.length === 0 || path.length > MAX_PATH_UTF16) {
    return path.length === 0 ? 'empty-segment' : 'too-long';
  }
  if (Buffer.byteLength(path, 'utf8') > MAX_PATH_BYTES) {
    return 'too-long';
  }
  if (FORBIDDEN.test(path)) {
    return 'forbidden-character';
  }
  const segments = path.split('/');
  if (segments.length > MAX_PATH_SEGMENTS) {
    return 'too-many-segments';
  }
  // An empty segment covers leading, trailing and doubled slashes.
  if (segments.some((segment) => segment === '')) {
    return 'empty-segment';
  }
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    return 'dot-segment';
  }
  return undefined;
}

export interface PathCollision {
  readonly path: string;
  readonly kind: 'duplicate' | 'file-under-file';
  readonly other: string;
}

/**
 * Validates a complete final set of open paths: no duplicates, and no path that is a
 * proper ancestor of another (a file cannot also be a folder). Evaluated on the whole
 * set, so rename swaps are judged by their result, not their order.
 */
export function pathSetCollision(
  paths: readonly string[],
): PathCollision | undefined {
  const seen = new Set<string>();
  for (const path of paths) {
    if (seen.has(path)) {
      return { path, kind: 'duplicate', other: path };
    }
    seen.add(path);
  }
  for (const path of paths) {
    for (
      let slash = path.indexOf('/');
      slash !== -1;
      slash = path.indexOf('/', slash + 1)
    ) {
      const ancestor = path.slice(0, slash);
      if (seen.has(ancestor)) {
        return { path, kind: 'file-under-file', other: ancestor };
      }
    }
  }
  return undefined;
}
