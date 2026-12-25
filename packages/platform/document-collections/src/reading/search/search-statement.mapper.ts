import { and, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { collectionDocumentVersion } from '../../db/index.js';
import { maskedOut } from '../../masks/mask.mapper.js';
import { likeContains } from '../../operations/like-pattern.rules.js';
import { liveAt } from '../../versions/edition-scope.mapper.js';
import type { EditionRef } from '../../versions/edition.types.js';
import type { CursorKey, WorkingChunkRow } from './search.types.js';

/** What a keyset page of hits takes: the mask, the position and how many rows to fetch. */
export interface HitPage {
  readonly masked: ReadonlySet<string>;
  readonly after: CursorKey | undefined;
  readonly fetch: number;
}

/**
 * Indexed editions only: the live versions joined to their search chunks, excluded documents
 * left out before ranking, the best chunk of each document, and the next page in the order
 * (score descending, path, document id). The chunk's text and the newlines before it are read
 * for the returned page alone.
 */
export function buildContentStatement(
  ref: EditionRef,
  query: string,
  { masked, after, fetch }: HitPage,
): SQL {
  return sql`
    WITH
      search_query AS (
        SELECT
          websearch_to_tsquery('simple', ${query}) AS terms
      ),
      best_chunk AS (${selectBestChunks(ref, masked)}),
      page AS (
        SELECT
          *
        FROM
          best_chunk
        WHERE
          ${followsRankedHit(after)}
        ORDER BY
          best_chunk.score DESC,
          best_chunk.path COLLATE "C",
          best_chunk.document_id
        LIMIT
          ${fetch}
      )
    SELECT
      page.document_id,
      page.version_id,
      page.path,
      page.score::text AS score,
      substr(
        collection_search_text.text,
        page.start_cp + 1,
        page.end_cp - page.start_cp
      ) AS chunk_text,
      regexp_count (
        left(collection_search_text.text, page.start_cp),
        chr(10)
      ) AS lines_before,
      encode(
        sha256(convert_to(collection_search_text.text, 'UTF8')),
        'hex'
      ) = stored_text.digest AS verified
    FROM
      page
      INNER JOIN collection_search_text ON collection_search_text.collection_id = ${ref.collectionId}::uuid
      AND collection_search_text.text_id = page.body_text_id
      INNER JOIN stored_text ON stored_text.scope_id = ${ref.collectionId}::uuid
      AND stored_text.id = page.body_text_id
      AND stored_text.erased_at IS NULL
    ORDER BY
      page.score DESC,
      page.path COLLATE "C",
      page.document_id
  `;
}

/**
 * The first step of a ranking on demand: the live versions in path order with the stored size
 * of their bodies. The search text is never read.
 */
export function buildOnDemandSelection(
  ref: EditionRef,
  masked: ReadonlySet<string>,
  fetch: number,
): SQL {
  return sql`
    SELECT
      collection_document_version.document_id,
      collection_document_version.version_id,
      collection_document_version.path,
      collection_document_version.body_text_id AS text_id,
      stored_text.byte_length
    FROM
      collection_document_version
      INNER JOIN stored_text ON stored_text.scope_id = collection_document_version.collection_id
      AND stored_text.id = collection_document_version.body_text_id
    WHERE
      ${allOf([liveAt(ref), isNotMasked(masked)])}
    ORDER BY
      collection_document_version.path COLLATE "C",
      collection_document_version.document_id
    LIMIT
      ${fetch}
  `;
}

/** The live versions whose path, title or a label contains the query, in the same letter case. */
export function buildMetadataStatement(
  ref: EditionRef,
  query: string,
  { masked, after, fetch }: HitPage,
): SQL {
  return sql`
    SELECT
      collection_document_version.document_id,
      collection_document_version.version_id,
      collection_document_version.path
    FROM
      collection_document_version
    WHERE
      ${allOf([
        liveAt(ref),
        isNotMasked(masked),
        namesQuery(query),
        followsPath(after),
      ])}
    ORDER BY
      collection_document_version.path COLLATE "C",
      collection_document_version.document_id
    LIMIT
      ${fetch}
  `;
}

/** The ranking of an indexed search over chunks that are not in the index. */
export function buildWorkingStatement(
  rows: readonly WorkingChunkRow[],
  query: string,
): SQL {
  return sql`
    WITH
      search_query AS (
        SELECT
          websearch_to_tsquery('simple', ${query}) AS terms
      ),
      ranked_chunk AS (
        SELECT
          working.id,
          working.ord,
          to_tsvector('simple', working.chunk) AS words
        FROM
          jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS working (id text, ord int, chunk text)
      )
    SELECT DISTINCT
      ON (ranked_chunk.id) ranked_chunk.id,
      ts_rank(ranked_chunk.words, search_query.terms)::text AS score,
      ranked_chunk.ord AS best_chunk
    FROM
      ranked_chunk
      CROSS JOIN search_query
    WHERE
      ranked_chunk.words @@ search_query.terms
    ORDER BY
      ranked_chunk.id,
      ts_rank(ranked_chunk.words, search_query.terms) DESC,
      ranked_chunk.ord
  `;
}

/** The chunk that ranks best of each live document, from the statement's `search_query`. */
function selectBestChunks(ref: EditionRef, masked: ReadonlySet<string>): SQL {
  return sql`
    SELECT DISTINCT
      ON (collection_document_version.document_id) collection_document_version.document_id,
      collection_document_version.version_id,
      collection_document_version.path,
      collection_document_version.body_text_id,
      collection_search_chunk.start_cp,
      collection_search_chunk.end_cp,
      ts_rank(collection_search_chunk.tsv, search_query.terms) AS score
    FROM
      collection_document_version
      INNER JOIN collection_search_chunk ON collection_search_chunk.collection_id = collection_document_version.collection_id
      AND collection_search_chunk.text_id = collection_document_version.body_text_id
      CROSS JOIN search_query
    WHERE
      ${allOf([liveAt(ref), isNotMasked(masked)])}
      AND collection_search_chunk.tsv @@ search_query.terms
    ORDER BY
      collection_document_version.document_id,
      score DESC,
      collection_search_chunk.chunk_ordinal
  `;
}

function allOf(conditions: readonly (SQL | undefined)[]): SQL {
  return and(...conditions) ?? sql`true`;
}

function isNotMasked(masked: ReadonlySet<string>): SQL | undefined {
  return maskedOut(collectionDocumentVersion.documentId, masked);
}

/** A ranked hit after the last one of the page before; the first page has none. */
function followsRankedHit(after: CursorKey | undefined): SQL {
  return after?.score === undefined
    ? sql`true`
    : sql`(best_chunk.score < ${after.score}::float4 OR (best_chunk.score = ${after.score}::float4 AND (best_chunk.path COLLATE "C", best_chunk.document_id) > (${after.path} COLLATE "C", ${after.documentId}::uuid)))`;
}

function followsPath(after: CursorKey | undefined): SQL | undefined {
  return after === undefined
    ? undefined
    : sql`(collection_document_version.path COLLATE "C", collection_document_version.document_id) > (${after.path} COLLATE "C", ${after.documentId}::uuid)`;
}

function namesQuery(query: string): SQL {
  const pattern = likeContains(query);
  return sql`(collection_document_version.path LIKE ${pattern} ESCAPE '\\' OR collection_document_version.title LIKE ${pattern} ESCAPE '\\' OR EXISTS (SELECT 1 FROM unnest(collection_document_version.labels) AS label WHERE label LIKE ${pattern} ESCAPE '\\'))`;
}
