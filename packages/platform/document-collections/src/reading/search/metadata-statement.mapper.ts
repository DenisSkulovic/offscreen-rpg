import { and, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { likeContains } from '../../operations/like-pattern.rules.js';
import { liveAt } from '../../versions/edition-scope.mapper.js';
import type { EditionRef } from '../../versions/edition.types.js';
import type { HitPage } from './search-statement.mapper.js';
import type { CursorKey } from './search.types.js';

/** The live versions whose path, title or a label contains the query, in the same letter case. */
export function buildMetadataStatement(
  ref: EditionRef,
  query: string,
  { after, fetch }: HitPage,
): SQL {
  return sql`
    SELECT
      collection_document_version.document_id,
      collection_document_version.version_id,
      collection_document_version.path
    FROM
      collection_document_version
    WHERE
      ${allOf([liveAt(ref), namesQuery(query), followsPath(after)])}
    ORDER BY
      collection_document_version.path COLLATE "C",
      collection_document_version.document_id
    LIMIT
      ${fetch}
  `;
}

function allOf(conditions: readonly (SQL | undefined)[]): SQL {
  return and(...conditions) ?? sql`true`;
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
