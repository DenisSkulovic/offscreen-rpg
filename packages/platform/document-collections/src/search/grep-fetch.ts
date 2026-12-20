// The page fetcher of grep: the time budget, bounded on-demand decoding and verified text.
import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { digestOf } from '@offscreen/text-versioning';
import { readBodies } from '../read-bodies.js';
import {
  QUERY_CANCELED,
  buildOnDemandPageQuery,
  buildPageQuery,
  type CandidateRow,
  type PageFetcher,
  type PageQuery,
  type PageSource,
} from './grep-pages.js';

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
    for (const [textId, text] of await readBodies(
      page,
      scope.collectionId,
      batch,
    )) {
      texts.set(textId, text);
    }
  }
  return rows.map(({ textId, ...row }): CandidateRow => {
    const text = texts.get(textId);
    if (text === undefined) {
      throw new Error('document text is missing');
    }
    return { ...row, text };
  });
}

/**
 * Indexed text is derived, never the authority for returned text (DC-67): a text that does
 * not hash to its digest is replaced by its committed body, decoded and verified by
 * `readBodies` (DC-76), and counted at its own size against the scan budget (DC-90).
 */
async function verifiedPage(
  page: Tx,
  scope: PageScope,
  rows: readonly (CandidateRow & {
    readonly textId: string;
    readonly digest: string;
  })[],
): Promise<CandidateRow[]> {
  const stale = rows
    .filter((row) => digestOf(row.text) !== row.digest)
    .map((row) => row.textId);
  if (stale.length === 0) {
    return [...rows];
  }
  if (outOfTime(scope)) {
    throw new DecodeDeadlineError();
  }
  const committed = await readBodies(page, scope.collectionId, stale);
  return rows.map((row) => {
    const text = committed.get(row.textId);
    return text === undefined
      ? row
      : { ...row, text, utf8Bytes: Buffer.byteLength(text) };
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
        ? verifiedPage(page, scope, await buildPageQuery(page, q))
        : decodedPage(page, scope, q);
    });
}

/** Page body ids in path order, grouped into batches of at most `DECODE_BATCH_BYTES` (at least one each). */
export function decodeBatches(
  rows: readonly { textId: string; utf8Bytes: number }[],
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
    current.push(row.textId);
    bytes += row.utf8Bytes;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}
