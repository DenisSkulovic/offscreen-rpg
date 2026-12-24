import { storedText } from '@offscreen/text-versioning/db';
import { sql, type SQL } from 'drizzle-orm';
import {
  collectionDocumentVersion,
  collectionSearchChunk,
  collectionSearchText,
} from '../../db/index.js';
import { liveAt } from '../../versions/edition-scope.mapper.js';
import type { EditionRef } from '../../versions/edition.types.js';
import { maskedOut } from '../../masks/mask.mapper.js';
import { likeContains } from '../../operations/like-pattern.rules.js';
import type { CursorKey, WorkingChunkRow } from './search.types.js';

// Pure statement builders; tests render them with PgDialect.

/** What a keyset page of hits takes: the mask, the position and how many rows to fetch. */
export interface HitPage {
  readonly masked: ReadonlySet<string>;
  readonly after: CursorKey | undefined;
  readonly fetch: number;
}

const cdv = collectionDocumentVersion;

function maskPredicate(masked: ReadonlySet<string>): SQL | undefined {
  return maskedOut(cdv.documentId, masked);
}

function where(parts: (SQL | undefined)[]): SQL {
  return sql.join(
    parts.filter((p): p is SQL => p !== undefined),
    sql` and `,
  );
}

/**
 * Indexed editions only. One native statement: scope members joined to their chunks by
 * (collection, body id), matched with
 * PostgreSQL's own query parser per chunk, masked documents excluded before ranking,
 * best chunk per document (max `ts_rank`), keyset over (score desc, path C, document id),
 * and only for the returned page the best chunk text and the newlines before it.
 */
export function buildContentStatement(
  ref: EditionRef,
  query: string,
  { masked, after, fetch }: HitPage,
): SQL {
  const keyset =
    after?.score === undefined
      ? sql`true`
      : sql`(h.score < ${after.score}::float4 or (h.score = ${after.score}::float4 and (h.path collate "C", h.document_id) > (${after.path} collate "C", ${after.documentId}::uuid)))`;
  return sql`
    with q as (select websearch_to_tsquery('simple', ${query}) as tsq),
    h as (
      select distinct on (${cdv.documentId})
        ${cdv.documentId} as document_id, ${cdv.versionId} as version_id,
        ${cdv.path} as path, ${cdv.bodyTextId} as body_text_id,
        ${collectionSearchChunk.startCp} as start_cp, ${collectionSearchChunk.endCp} as end_cp,
        ts_rank(${collectionSearchChunk.tsv}, q.tsq) as score
      from ${cdv}
      join ${collectionSearchChunk} on ${collectionSearchChunk.collectionId} = ${cdv.collectionId} and ${collectionSearchChunk.textId} = ${cdv.bodyTextId}
      cross join q
      where ${where([liveAt(ref), maskPredicate(masked)])}
        and ${collectionSearchChunk.tsv} @@ q.tsq
      order by ${cdv.documentId}, score desc, ${collectionSearchChunk.chunkOrdinal}
    ),
    page as (
      select * from h where ${keyset}
      order by h.score desc, h.path collate "C", h.document_id
      limit ${fetch}
    )
    select page.document_id, page.version_id, page.path, page.score::text as score,
      substr(${collectionSearchText.text}, page.start_cp + 1, page.end_cp - page.start_cp) as chunk_text,
      length(pre.t) - length(replace(pre.t, E'\n', '')) as lines_before,
      encode(sha256(convert_to(${collectionSearchText.text}, 'UTF8')), 'hex') = ${storedText.digest} as verified
    from page
    join ${collectionSearchText}
      on ${collectionSearchText.collectionId} = ${ref.collectionId}::uuid
      and ${collectionSearchText.textId} = page.body_text_id
    join ${storedText}
      on ${storedText.scopeId} = ${ref.collectionId}::uuid
      and ${storedText.id} = page.body_text_id
      and ${storedText.erasedAt} is null
    cross join lateral (select left(${collectionSearchText.text}, page.start_cp) as t) pre
    order by page.score desc, page.path collate "C", page.document_id`;
}

/**
 * On-demand ranked search, step 1: the in-scope versions in the deterministic order
 * (path `C`, document id) with their stored body size. The projection is never read.
 */
export function buildOnDemandSelection(
  ref: EditionRef,
  masked: ReadonlySet<string>,
  fetch: number,
): SQL {
  return sql`
    select ${cdv.documentId} as document_id, ${cdv.versionId} as version_id,
      ${cdv.path} as path, ${cdv.bodyTextId} as text_id,
      ${storedText.byteLength} as byte_length
    from ${cdv}
    join ${storedText}
      on ${storedText.scopeId} = ${cdv.collectionId}
      and ${storedText.id} = ${cdv.bodyTextId}
    where ${where([liveAt(ref), maskPredicate(masked)])}
    order by ${cdv.path} collate "C", ${cdv.documentId}
    limit ${fetch}`;
}

/** Case-sensitive escaped LIKE over versioned path, title and any label. */
export function buildMetadataStatement(
  ref: EditionRef,
  query: string,
  { masked, after, fetch }: HitPage,
): SQL {
  const pattern = likeContains(query);
  const match = sql`(${cdv.path} like ${pattern} escape '\\' or ${cdv.title} like ${pattern} escape '\\' or exists (select 1 from unnest(${cdv.labels}) as label where label like ${pattern} escape '\\'))`;
  const keyset =
    after === undefined
      ? undefined
      : sql`(${cdv.path} collate "C", ${cdv.documentId}) > (${after.path} collate "C", ${after.documentId}::uuid)`;
  return sql`
    select ${cdv.documentId} as document_id, ${cdv.versionId} as version_id, ${cdv.path} as path
    from ${cdv}
    where ${where([liveAt(ref), maskPredicate(masked), match, keyset])}
    order by ${cdv.path} collate "C", ${cdv.documentId}
    limit ${fetch}`;
}

/** Same per-chunk expression as `searchDocuments`, over text not in the index. */
export function buildWorkingStatement(
  rows: readonly WorkingChunkRow[],
  query: string,
): SQL {
  return sql`
    with q as (select websearch_to_tsquery('simple', ${query}) as tsq)
    select distinct on (t.id) t.id, ts_rank(v.vec, q.tsq)::text as score, t.ord as best_chunk
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as t(id text, ord int, chunk text)
    cross join lateral (select to_tsvector('simple', t.chunk) as vec) v
    cross join q
    where v.vec @@ q.tsq
    order by t.id, ts_rank(v.vec, q.tsq) desc, t.ord`;
}
