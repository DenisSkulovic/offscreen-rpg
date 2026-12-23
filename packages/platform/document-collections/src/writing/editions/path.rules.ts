/** Logical-path envelope (LIB E1 §3): case-sensitive NFC, bounded, no ancestor/file collision. */
import { DOCUMENT_LIMITS } from '../../schemas/limits.types.js';

export type PathReason =
  | 'not-string'
  | 'not-nfc'
  | 'ill-formed'
  | 'too-long'
  | 'too-many-segments'
  | 'empty-segment'
  | 'dot-segment'
  | 'forbidden-character';

/** C0, DEL and C1 controls, backslash and colon are refused. */
function hasForbiddenCharacter(path: string): boolean {
  for (const character of path) {
    const code = character.codePointAt(0) ?? 0;
    if (
      code <= 0x1f ||
      (code >= 0x7f && code <= 0x9f) ||
      character === '\\' ||
      character === ':'
    ) {
      return true;
    }
  }
  return false;
}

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
  return lengthViolation(path) ?? contentViolation(path);
}

function lengthViolation(path: string): PathReason | undefined {
  if (path.length === 0) {
    return 'empty-segment';
  }
  if (
    path.length > DOCUMENT_LIMITS.pathUnits ||
    Buffer.byteLength(path, 'utf8') > DOCUMENT_LIMITS.pathBytes
  ) {
    return 'too-long';
  }
  return undefined;
}

function contentViolation(path: string): PathReason | undefined {
  if (hasForbiddenCharacter(path)) {
    return 'forbidden-character';
  }
  const segments = path.split('/');
  if (segments.length > DOCUMENT_LIMITS.pathSegments) {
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
