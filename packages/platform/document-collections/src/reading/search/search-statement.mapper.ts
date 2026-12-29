import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { liveAt } from '../../versions/edition-scope.mapper.js';
import type { EditionRef } from '../../versions/edition.types.js';
import { listQueryTerms } from './query.rules.js';
import type { CursorKey, WorkingChunkRow } from './search.types.js';

/** What a keyset page of hits takes: the position and how many rows to fetch. */
export interface HitPage {
  readonly after: CursorKey | undefined;
  readonly fetch: number;
}

/**
 * Indexed editions only: the live versions joined to their search chunks, the best chunk of each
 * document, and the next page in the order (score descending, path, document id). The chunk's
 * text and the newlines before it are read for the returned page alone.
 */
export function buildContentStatement(
  ref: EditionRef,
  query: string,
  { after, fetch }: HitPage,
): SQL {
  return sql`
    WITH
      ${rankLiveDocuments(ref, query)},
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
        collection_search_chunk.start_cp + 1,
        collection_search_chunk.end_cp - collection_search_chunk.start_cp
      ) AS chunk_text,
      regexp_count (
        left(
          collection_search_text.text,
          collection_search_chunk.start_cp
        ),
        chr(10)
      ) AS lines_before,
      encode(
        sha256(convert_to(collection_search_text.text, 'UTF8')),
        'hex'
      ) = stored_text.digest AS verified
    FROM
      page
      INNER JOIN collection_search_chunk ON collection_search_chunk.collection_id = ${ref.collectionId}::uuid
      AND collection_search_chunk.text_id = page.body_text_id
      AND collection_search_chunk.chunk_ordinal = page.ord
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
export function buildOnDemandSelection(ref: EditionRef, fetch: number): SQL {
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
      ${liveAt(ref)}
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
      ${selectQueryWords(query)},
      working_chunk AS (
        SELECT
          working.id,
          working.ord,
          to_tsvector('simple', working.chunk) AS tsv
        FROM
          jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS working (id text, ord int, chunk text)
      ),
      matched_chunk AS (
        SELECT
          working_chunk.id,
          working_chunk.ord,
          working_chunk.tsv
        FROM
          working_chunk
          CROSS JOIN search_query
        WHERE
          working_chunk.tsv @@ search_query.terms
      ),
      ${rankMatchedChunks()}
    SELECT
      ranked.id,
      ranked.score::text AS score,
      ranked.ord AS best_chunk
    FROM
      ranked
    ORDER BY
      ranked.id
  `;
}

/** The CTEs `search_query`, any of the words, and `query_word`, each of them by itself. */
function selectQueryWords(query: string): SQL {
  const terms = listQueryTerms(query);
  return sql`
    search_query AS (
      SELECT
        to_tsquery('simple', ${terms.join(' | ')}) AS terms
    ),
    query_word AS (
      SELECT
        to_tsquery('simple', word.term) AS term,
        word.ordinal
      FROM
        unnest(${sql.param(terms)}::text[]) WITH ORDINALITY AS word (term, ordinal)
    )
  `;
}

/** The CTEs that end in `best_chunk`, the ranked documents of the edition. */
function rankLiveDocuments(ref: EditionRef, query: string): SQL {
  return sql`
    ${selectQueryWords(query)},
    matched_chunk AS (${selectMatchedChunks(ref)}),
    ${rankMatchedChunks()},
    best_chunk AS (${selectBestChunks(ref)})
  `;
}

/** Each ranked document beside its version at the edition. */
function selectBestChunks(ref: EditionRef): SQL {
  return sql`
    SELECT
      collection_document_version.document_id,
      collection_document_version.version_id,
      collection_document_version.path,
      collection_document_version.body_text_id,
      ranked.ord,
      ranked.score
    FROM
      ranked
      INNER JOIN collection_document_version ON collection_document_version.document_id = ranked.id
      AND ${liveAt(ref)}
  `;
}

/** The chunks of the live documents that hold any of the words. */
function selectMatchedChunks(ref: EditionRef): SQL {
  return sql`
    SELECT
      collection_document_version.document_id AS id,
      collection_search_chunk.chunk_ordinal AS ord,
      collection_search_chunk.tsv
    FROM
      collection_document_version
      INNER JOIN collection_search_chunk ON collection_search_chunk.collection_id = collection_document_version.collection_id
      AND collection_search_chunk.text_id = collection_document_version.body_text_id
      CROSS JOIN search_query
    WHERE
      ${liveAt(ref)}
      AND collection_search_chunk.tsv @@ search_query.terms
  `;
}

/**
 * The CTEs that end in `ranked`: each document of `matched_chunk` with its best chunk and its
 * score. The whole part of the score is how many words the document holds in any of its chunks,
 * the rest, below one, the rank of its best chunk (DC-50). One pass over the words found, and no
 * join of one CTE to another, whose sizes PostgreSQL cannot tell.
 */
function rankMatchedChunks(): SQL {
  return sql`
    -- Materialized, so that the sort for the count carries these four values and no vector.
    word_found AS MATERIALIZED (
      SELECT
        matched_chunk.id,
        matched_chunk.ord,
        query_word.ordinal,
        ts_rank(matched_chunk.tsv, search_query.terms, 32) AS rank
      FROM
        matched_chunk
        INNER JOIN query_word ON matched_chunk.tsv @@ query_word.term
        CROSS JOIN search_query
    ),
    word_hit AS (
      SELECT
        id,
        ord,
        ordinal,
        rank,
        count(*) OVER (
          PARTITION BY
            id,
            ord
        ) AS chunk_words
      FROM
        word_found
    ),
    ranked AS (
      SELECT
        id,
        (
          array_agg(
            ord
            ORDER BY
              chunk_words DESC,
              rank DESC,
              ord
          )
        ) [1] AS ord,
        (
          count(DISTINCT ordinal) + (
            array_agg(
              rank
              ORDER BY
                chunk_words DESC,
                rank DESC,
                ord
            )
          ) [1]
        )::float4 AS score
      FROM
        word_hit
      GROUP BY
        id
    )
  `;
}

/** A ranked hit after the last one of the page before; the first page has none. */
function followsRankedHit(after: CursorKey | undefined): SQL {
  return after?.score === undefined
    ? sql`true`
    : sql`(best_chunk.score < ${after.score}::float4 OR (best_chunk.score = ${after.score}::float4 AND (best_chunk.path COLLATE "C", best_chunk.document_id) > (${after.path} COLLATE "C", ${after.documentId}::uuid)))`;
}
