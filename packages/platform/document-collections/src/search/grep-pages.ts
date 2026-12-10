// The PostgreSQL page source of grep: candidate scope, keyset pages, bounded on-demand decoding.
import { and, asc, eq, sql, type SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { readTexts } from '../content/content.js';
import {
  collectionContent,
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

/** Where a page's text comes from: the search projection, or decoded from content rows. */
export type PageSource = 'indexed' | 'on-demand';

export interface CandidateRow {
  readonly documentId: string;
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

/** The keyset-ordered `size` candidate rows: ids, path, body hash and size, no text. */
function orderedRows(page: Tx, q: PageQuery, source: PageSource) {
  const sized = source === 'indexed' ? collectionSearchText : collectionContent;
  const sizeColumn =
    source === 'indexed'
      ? collectionSearchText.utf8Bytes
      : collectionContent.byteLength;
  const path = sql`${collectionDocumentVersion.path} collate "C"`;
  return page
    .select({
      collectionId: collectionDocumentVersion.collectionId,
      documentId: collectionDocumentVersion.documentId,
      path: collectionDocumentVersion.path,
      bodySha256: collectionDocumentVersion.bodySha256,
      utf8Bytes: sizeColumn,
    })
    .from(collectionDocumentVersion)
    .innerJoin(
      sized,
      and(
        eq(sized.collectionId, collectionDocumentVersion.collectionId),
        eq(sized.digest, collectionDocumentVersion.bodySha256),
      ),
    )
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
 * within the budget, plus always the first. Only ids, path, size and the body hash travel
 * through the limit and the window; the body text is joined for the kept rows alone, so
 * a page never sorts or windows megabytes of text. The cap is applied to the
 * already-limited prefix, so the window never runs over the whole candidate set.
 * An `indexed` page reads sizes and text from `collection_search_text`; an `on-demand`
 * page reads `byte_length` from `collection_content` and selects the body digest, no text
 * (the fetcher decodes it with `readTexts`).
 */
function pageWindow(page: Tx, q: PageQuery, source: PageSource) {
  const ordered = orderedRows(page, q, source);
  const win = sql`order by ${ordered.path} collate "C", ${ordered.documentId} rows between unbounded preceding and current row`;
  return page
    .select({
      collectionId: ordered.collectionId,
      documentId: ordered.documentId,
      path: ordered.path,
      bodySha256: ordered.bodySha256,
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

/** Indexed page: ids, path, text and size, all from `collection_search_text`. */
export function buildPageQuery(page: Tx, q: PageQuery) {
  const counted = pageWindow(page, q, 'indexed');
  return page
    .select({
      documentId: counted.documentId,
      path: counted.path,
      text: collectionSearchText.text,
      utf8Bytes: counted.utf8Bytes,
      byteCut: byteCutOf(counted, q.maxBytes),
    })
    .from(counted)
    .innerJoin(
      collectionSearchText,
      and(
        eq(collectionSearchText.collectionId, counted.collectionId),
        eq(collectionSearchText.digest, counted.bodySha256),
      ),
    )
    .where(keptRows(counted, q.maxBytes))
    .orderBy(...pageOrder(counted));
}

/** On-demand page: sizes from `collection_content.byte_length`, the body digest, no text. */
export function buildOnDemandPageQuery(page: Tx, q: PageQuery) {
  const counted = pageWindow(page, q, 'on-demand');
  return page
    .select({
      documentId: counted.documentId,
      path: counted.path,
      digest: counted.bodySha256,
      utf8Bytes: counted.utf8Bytes,
      byteCut: byteCutOf(counted, q.maxBytes),
    })
    .from(counted)
    .where(keptRows(counted, q.maxBytes))
    .orderBy(...pageOrder(counted));
}

/** Decoded text per batch on the on-demand path, so the deadline is checked between batches. */
const DECODE_BATCH_BYTES = 8 * 1024 * 1024;

/**
 * The time budget ran out while decoding on demand. It carries the statement-timeout code so
 * the page loop reports it on the existing `statement-timeout` channel: `statement_timeout`
 * bounds SQL only, and chain decoding runs in this process.
 */
class DecodeDeadlineError extends Error {
  readonly code = QUERY_CANCELED;
  constructor() {
    super('on-demand decode stopped by the grep time budget or an abort');
    this.name = 'DecodeDeadlineError';
  }
}

/** What a page fetcher reads: the candidate scope of one edition and the operation budget. */
export interface PageScope {
  readonly where: SQL | undefined;
  readonly source: PageSource;
  readonly collectionId: string;
  readonly deadlineAt: number;
  readonly signal: AbortSignal | undefined;
}

const outOfTime = (scope: PageScope): boolean =>
  scope.signal?.aborted === true || performance.now() >= scope.deadlineAt;

/** Bounds the page's statements by the time that remains; none remaining stops before the query. */
async function budget(page: Tx, scope: PageScope): Promise<void> {
  if (outOfTime(scope)) {
    throw new DecodeDeadlineError();
  }
  const remaining = Math.max(
    1,
    Math.floor(scope.deadlineAt - performance.now()),
  );
  await page.execute(
    sql`select set_config('statement_timeout', ${String(remaining)}, true)`,
  );
}

/** The on-demand page's bodies, decoded in bounded batches; missing text is a failure. */
async function decodedPage(
  page: Tx,
  scope: PageScope,
  q: PageQuery,
): Promise<CandidateRow[]> {
  const rows = await buildOnDemandPageQuery(page, q);
  const texts = new Map<string, string>();
  for (const batch of decodeBatches(rows)) {
    if (outOfTime(scope)) {
      throw new DecodeDeadlineError();
    }
    for (const [digest, text] of await readTexts(
      page,
      scope.collectionId,
      batch,
    )) {
      texts.set(digest, text);
    }
  }
  return rows.map(({ digest, ...row }): CandidateRow => {
    const text = texts.get(digest);
    if (text === undefined) {
      throw new Error('document text is missing');
    }
    return { ...row, text };
  });
}

/**
 * The fetcher of one edition's pages. A savepoint per page: a statement timeout aborts only
 * the page, so the enclosing transaction stays usable and commits.
 */
export function pgFetcher(tx: Tx, scope: PageScope): PageFetcher {
  return async (after, size, maxBytes) =>
    tx.transaction(async (page) => {
      await budget(page, scope);
      const q = { where: scope.where, after, size, maxBytes };
      return scope.source === 'indexed'
        ? buildPageQuery(page, q)
        : decodedPage(page, scope, q);
    });
}

/** Page digests in path order, grouped into batches of at most `DECODE_BATCH_BYTES` (at least one each). */
export function decodeBatches(
  rows: readonly { digest: string; utf8Bytes: number }[],
): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  let bytes = 0;
  for (const row of rows) {
    if (current.length > 0 && bytes + row.utf8Bytes > DECODE_BATCH_BYTES) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(row.digest);
    bytes += row.utf8Bytes;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}
