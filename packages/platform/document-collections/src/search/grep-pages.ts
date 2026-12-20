// The PostgreSQL page queries of grep: candidate scope and keyset pages.
import { storedText } from '@offscreen/text-versioning/db';
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** What the page statements need of a transaction: only the select builder. */
type PageBuilder = Pick<Tx, 'select'>;
import {
  collectionDocumentVersion,
  collectionSearchText,
} from '../db/tables.js';
import { liveAt, type EditionRef } from '../editions/read.js';
import { maskedOut } from './mask.js';

/** PostgreSQL `query_canceled`, raised by `statement_timeout`. */
export const QUERY_CANCELED = '57014';

/**
 * Where-clause of the candidate query: edition scope, optional path scope, masking,
 * and (only when narrowable) the PostgreSQL regex over the whole body. Narrowing reads
 * `collection_search_text`, so it exists only for an indexed edition.
 */
export function buildCandidateWhere(
  ref: EditionRef,
  scope: string,
  maskedDocumentIds: ReadonlySet<string>,
  narrowing: { source: string; operator: '~' | '~*' } | undefined,
): SQL | undefined {
  const path = collectionDocumentVersion.path;
  return and(
    liveAt(ref),
    scope === ''
      ? undefined
      : sql`(${path} = ${scope} or starts_with(${path}, ${`${scope}/`}))`,
    maskedOut(collectionDocumentVersion.documentId, maskedDocumentIds),
    narrowing === undefined
      ? undefined
      : sql`${collectionSearchText.text} ${sql.raw(narrowing.operator)} ${narrowing.source}`,
  );
}

/** Where a page's text comes from: the search projection, or decoded from stored texts. */
export type PageSource = 'indexed' | 'on-demand';

export interface CandidateRow {
  readonly documentId: string;
  readonly versionId: string;
  readonly path: string;
  readonly text: string;
  readonly utf8Bytes: number;
  /** Set on a page's last row when the page byte cap (not the row limit) dropped later rows. */
  readonly byteCut?: boolean;
}

export interface PageCursor {
  readonly path: string;
  readonly documentId: string;
}

/**
 * Fetches the next page after `after`, ordered by path (`C`) then document id: at most
 * `size` rows whose running body-byte total stays within `maxBytes`, but always at least
 * the first row. When the byte cap stops a page, its last row has `byteCut`.
 */
export type PageFetcher = (
  after: PageCursor | undefined,
  size: number,
  maxBytes: number,
) => Promise<readonly CandidateRow[]>;

/** One page request: the candidate scope, the keyset position and the row and byte caps. */
export interface PageQuery {
  readonly where: SQL | undefined;
  readonly after: PageCursor | undefined;
  readonly size: number;
  readonly maxBytes: number;
}

/** The keyset-ordered `size` candidate rows: ids, path, body id and size, no text. */
function orderedRows(page: PageBuilder, q: PageQuery, source: PageSource) {
  const sized = source === 'indexed' ? collectionSearchText : storedText;
  const sizeColumn =
    source === 'indexed'
      ? collectionSearchText.utf8Bytes
      : storedText.byteLength;
  const sizedOn =
    source === 'indexed'
      ? and(
          eq(
            collectionSearchText.collectionId,
            collectionDocumentVersion.collectionId,
          ),
          eq(collectionSearchText.textId, collectionDocumentVersion.bodyTextId),
        )
      : and(
          eq(storedText.scopeId, collectionDocumentVersion.collectionId),
          eq(storedText.id, collectionDocumentVersion.bodyTextId),
        );
  const path = sql`${collectionDocumentVersion.path} collate "C"`;
  return page
    .select({
      collectionId: collectionDocumentVersion.collectionId,
      documentId: collectionDocumentVersion.documentId,
      versionId: collectionDocumentVersion.versionId,
      path: collectionDocumentVersion.path,
      bodyTextId: collectionDocumentVersion.bodyTextId,
      utf8Bytes: sizeColumn,
    })
    .from(collectionDocumentVersion)
    .innerJoin(sized, sizedOn)
    .where(
      and(
        q.where,
        q.after === undefined
          ? undefined
          : sql`(${path}, ${collectionDocumentVersion.documentId}) > (${q.after.path}, ${q.after.documentId}::uuid)`,
      ),
    )
    .orderBy(asc(path), asc(collectionDocumentVersion.documentId))
    .limit(q.size)
    .as('page_rows');
}

/**
 * The page statement: the keyset-ordered `size` rows (masking and scope already in
 * `where`) with a running byte total over that order; rows are kept while the total is
 * within the budget, plus always the first. Only ids, path, size and the body id travel
 * through the limit and the window; the body text is joined for the kept rows alone, so
 * a page never sorts or windows megabytes of text. The cap is applied to the
 * already-limited prefix, so the window never runs over the whole candidate set.
 * An `indexed` page reads sizes and text from `collection_search_text`; an `on-demand`
 * page reads `byte_length` from `stored_text` and selects the body id, no text
 * (the fetcher decodes it with `readBodies`).
 */
function pageWindow(page: PageBuilder, q: PageQuery, source: PageSource) {
  const ordered = orderedRows(page, q, source);
  const win = sql`order by ${ordered.path} collate "C", ${ordered.documentId} rows between unbounded preceding and current row`;
  return page
    .select({
      collectionId: ordered.collectionId,
      documentId: ordered.documentId,
      versionId: ordered.versionId,
      path: ordered.path,
      bodyTextId: ordered.bodyTextId,
      utf8Bytes: ordered.utf8Bytes,
      running: sql<number>`sum(${ordered.utf8Bytes}) over (${win})`.as(
        'running',
      ),
      ordinal: sql<number>`row_number() over (${win})`.as('ordinal'),
      nextBytes: sql<
        number | null
      >`lead(${ordered.utf8Bytes}) over (${win})`.as('next_bytes'),
    })
    .from(ordered)
    .as('page_running');
}

type Counted = ReturnType<typeof pageWindow>;
const keptRows = (counted: Counted, maxBytes: number) =>
  sql`(${counted.running} <= ${maxBytes}::bigint or ${counted.ordinal} = 1)`;
const pageOrder = (counted: Counted) =>
  [asc(sql`${counted.path} collate "C"`), asc(counted.documentId)] as const;
const byteCutOf = (counted: Counted, maxBytes: number) =>
  sql<boolean>`coalesce(${counted.running} + ${counted.nextBytes} > ${maxBytes}::bigint, false)`;

/**
 * Indexed page: ids, path, the body's digest, text and size, from `collection_search_text`
 * joined to the body's live stored text.
 */
export function buildPageQuery(page: PageBuilder, q: PageQuery) {
  const counted = pageWindow(page, q, 'indexed');
  return page
    .select({
      documentId: counted.documentId,
      versionId: counted.versionId,
      path: counted.path,
      textId: counted.bodyTextId,
      digest: storedText.digest,
      text: collectionSearchText.text,
      utf8Bytes: counted.utf8Bytes,
      byteCut: byteCutOf(counted, q.maxBytes),
    })
    .from(counted)
    .innerJoin(
      collectionSearchText,
      and(
        eq(collectionSearchText.collectionId, counted.collectionId),
        eq(collectionSearchText.textId, counted.bodyTextId),
      ),
    )
    .innerJoin(
      storedText,
      and(
        eq(storedText.scopeId, counted.collectionId),
        eq(storedText.id, counted.bodyTextId),
        isNull(storedText.erasedAt),
      ),
    )
    .where(keptRows(counted, q.maxBytes))
    .orderBy(...pageOrder(counted));
}

/** On-demand page: sizes from `stored_text.byte_length`, the body id, no text. */
export function buildOnDemandPageQuery(page: PageBuilder, q: PageQuery) {
  const counted = pageWindow(page, q, 'on-demand');
  return page
    .select({
      documentId: counted.documentId,
      versionId: counted.versionId,
      path: counted.path,
      textId: counted.bodyTextId,
      utf8Bytes: counted.utf8Bytes,
      byteCut: byteCutOf(counted, q.maxBytes),
    })
    .from(counted)
    .where(keptRows(counted, q.maxBytes))
    .orderBy(...pageOrder(counted));
}
