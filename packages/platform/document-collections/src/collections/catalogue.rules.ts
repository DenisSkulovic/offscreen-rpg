import { createHash } from 'node:crypto';
import type { CatalogueScope } from './adoption/eligibility-filter.mapper.js';
import { readCursorPayload } from '../reading/search/cursor.rules.js';
import type { Actor } from '../operations/operation.types.js';
import type { CursorKey, ListCollectionsResult } from './catalogue.types.js';
import { isTitleWithinBounds } from './title.rules.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MAX_NAME_QUERY_LENGTH = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function clampPageLimit(limit: number | undefined): number {
  return Math.min(
    Math.max(Math.floor(limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );
}

/** UTF-16 code unit count (JavaScript string length). */
function utf16UnitLength(value: string): number {
  return value.length;
}

type NameQueryValidation =
  | { readonly ok: true; readonly q: string }
  | {
      readonly ok: false;
      readonly result: Exclude<ListCollectionsResult, { readonly kind: 'ok' }>;
    };

export function validateNameQuery(q: string | undefined): NameQueryValidation {
  if (q === undefined || q === '') {
    return { ok: true, q: '' };
  }
  if (q.includes('\0') || !q.isWellFormed()) {
    return { ok: false, result: { kind: 'invalid-query', reason: 'nul' } };
  }
  if (utf16UnitLength(q) > MAX_NAME_QUERY_LENGTH) {
    return { ok: false, result: { kind: 'invalid-query', reason: 'too-long' } };
  }
  return { ok: true, q };
}

/** Binds a cursor to the actor, scope and name filter so it cannot be replayed elsewhere. */
export function bindListCursor(
  actor: Actor,
  scope: CatalogueScope,
  q: string,
): string {
  return createHash('sha256')
    .update(JSON.stringify([actor.userId, scope, q]))
    .digest('hex')
    .slice(0, 16);
}

export function encodeListCursor(binding: string, key: CursorKey): string {
  return Buffer.from(
    JSON.stringify({ h: binding, t: key.title, c: key.collectionId }),
    'utf8',
  ).toString('base64url');
}

/** Returns the key, or undefined for any malformed, foreign or oversized cursor. */
export function decodeListCursor(
  cursor: string,
  binding: string,
): CursorKey | undefined {
  const fields = readCursorPayload(cursor);
  if (fields === undefined) {
    return undefined;
  }
  const { h, t, c, ...rest } = fields;
  if (Object.keys(rest).length > 0 || h !== binding) {
    return undefined;
  }
  return toCursorKey(t, c);
}

function toCursorKey(title: unknown, id: unknown): CursorKey | undefined {
  if (typeof title !== 'string' || !isTitleWithinBounds(title)) {
    return undefined;
  }
  if (typeof id !== 'string' || !UUID.test(id)) {
    return undefined;
  }
  return { title, collectionId: id };
}
