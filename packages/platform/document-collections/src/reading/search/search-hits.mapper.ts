import { localizeLine } from './query.rules.js';
import type { orderHits } from './ranked-hits.rules.js';
import type {
  ContentRow,
  MetadataRow,
  OnDemandRow,
} from './search.repository.js';
import type { FoundHits } from './search.types.js';

/** The rows of the content statement as hits, each with the key a cursor resumes after. */
export function contentHits(
  rows: readonly ContentRow[],
  query: string,
): FoundHits {
  return {
    items: rows.map((row) => ({
      documentId: row.document_id,
      versionId: row.version_id,
      path: row.path,
      line: localizeLine(query, row.chunk_text, Number(row.lines_before ?? 0)),
      score: Number(row.score),
    })),
    keys: rows.map((row) => ({
      score: row.score,
      path: row.path,
      documentId: row.document_id,
    })),
    incomplete: false,
  };
}

export function metadataHits(rows: readonly MetadataRow[]): FoundHits {
  return {
    items: rows.map((row) => ({
      documentId: row.document_id,
      versionId: row.version_id,
      path: row.path,
      line: null,
    })),
    keys: rows.map((row) => ({
      path: row.path,
      documentId: row.document_id,
    })),
    incomplete: false,
  };
}

/** Working text ranked in the application, as the hits of its rows. */
export function onDemandHits(
  ordered: ReturnType<typeof orderHits<OnDemandRow & { byteLength: number }>>,
): Pick<FoundHits, 'items' | 'keys'> {
  return {
    items: ordered.map(({ hit, row }) => ({
      documentId: row.document_id,
      versionId: row.version_id,
      path: row.path,
      line: hit.line,
      score: hit.score,
    })),
    keys: ordered.map(({ hit, row }) => ({
      score: String(hit.score),
      path: row.path,
      documentId: row.document_id,
    })),
  };
}
