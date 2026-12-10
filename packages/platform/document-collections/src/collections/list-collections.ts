import { createHash } from 'node:crypto';
import { and, asc, eq, gt, max, or, sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import {
  adoptableRootWhere,
  catalogueScopeGrantWhere,
  type CatalogueScope,
} from '../adoption/eligibility.js';
import {
  collectionEdition,
  collectionGrant,
  documentCollection,
} from '../db/tables.js';
import type { Actor, NotAvailable } from '../operations.js';
import { NOT_AVAILABLE } from '../operations.js';
import { likeContains } from '../search/search.js';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;
export const MAX_NAME_QUERY_LENGTH = 200;
export const MAX_CURSOR_LENGTH = 4096;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ListCollectionsScope = CatalogueScope | 'public';

export interface ListCollectionItem {
  readonly collectionId: string;
  readonly edition: number;
  readonly title: string;
  readonly summary?: string;
}

export type ListCollectionsResult =
  | {
      readonly kind: 'ok';
      readonly items: readonly ListCollectionItem[];
      readonly nextCursor?: string;
    }
  | NotAvailable
  | { readonly kind: 'invalid-cursor' }
  | { readonly kind: 'invalid-query'; readonly reason: 'too-long' | 'nul' };

export interface ListCollectionsOptions {
  readonly scope: ListCollectionsScope;
  readonly q?: string | undefined;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
}

interface CursorKey {
  readonly title: string;
  readonly collectionId: string;
}

/** UTF-16 code unit count (JavaScript string length). */
export function utf16UnitLength(value: string): number {
  return value.length;
}

export type NameQueryValidation =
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
export function listCursorBinding(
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
  if (
    typeof cursor !== 'string' ||
    cursor.length === 0 ||
    cursor.length > MAX_CURSOR_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(cursor)
  ) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const { h, t, c, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0) {
    return undefined;
  }
  if (h !== binding) {
    return undefined;
  }
  if (typeof t !== 'string' || t.length === 0 || t.length > 200) {
    return undefined;
  }
  if (typeof c !== 'string' || !UUID.test(c)) {
    return undefined;
  }
  return { title: t, collectionId: c };
}

function keysetAfter(key: CursorKey) {
  return or(
    gt(collectionEdition.title, key.title),
    and(
      eq(collectionEdition.title, key.title),
      gt(documentCollection.id, key.collectionId),
    ),
  );
}

/**
 * Observational catalogue of adoptable collections at their current edition. Read-only:
 * no root lock, no edition pin and no adoption side effects.
 */
export async function listCollections(
  db: Db,
  actor: Actor,
  options: ListCollectionsOptions,
): Promise<ListCollectionsResult> {
  const { scope } = options;
  if (scope === 'public') {
    return NOT_AVAILABLE;
  }

  const validated = validateNameQuery(options.q);
  if (!validated.ok) {
    return validated.result;
  }
  const q = validated.q;

  const binding = listCursorBinding(actor, scope, q);
  let after: CursorKey | undefined;
  if (options.cursor !== undefined) {
    after = decodeListCursor(options.cursor, binding);
    if (after === undefined) {
      return { kind: 'invalid-cursor' };
    }
  }

  const limit = Math.min(
    Math.max(Math.floor(options.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );

  const head = db
    .select({
      collectionId: collectionEdition.collectionId,
      edition: max(collectionEdition.edition).as('head_edition'),
    })
    .from(collectionEdition)
    .groupBy(collectionEdition.collectionId)
    .as('head');

  const rows = await db
    .select({
      collectionId: documentCollection.id,
      edition: collectionEdition.edition,
      title: collectionEdition.title,
    })
    .from(collectionGrant)
    .innerJoin(
      documentCollection,
      eq(collectionGrant.collectionId, documentCollection.id),
    )
    .innerJoin(head, eq(head.collectionId, documentCollection.id))
    .innerJoin(
      collectionEdition,
      and(
        eq(collectionEdition.collectionId, head.collectionId),
        eq(collectionEdition.edition, head.edition),
      ),
    )
    .where(
      and(
        eq(collectionGrant.userId, actor.userId),
        adoptableRootWhere(),
        catalogueScopeGrantWhere(scope),
        q === ''
          ? undefined
          : sql`${collectionEdition.title} like ${likeContains(q)} escape '\\'`,
        after === undefined ? undefined : keysetAfter(after),
      ),
    )
    .orderBy(asc(collectionEdition.title), asc(documentCollection.id))
    .limit(limit + 1);

  const items = rows.slice(0, limit).map((row: (typeof rows)[number]) => ({
    collectionId: row.collectionId,
    edition: row.edition,
    title: row.title,
  }));
  const last = items[items.length - 1];
  return rows.length > limit && last !== undefined
    ? {
        kind: 'ok',
        items,
        nextCursor: encodeListCursor(binding, {
          title: last.title,
          collectionId: last.collectionId,
        }),
      }
    : { kind: 'ok', items };
}
