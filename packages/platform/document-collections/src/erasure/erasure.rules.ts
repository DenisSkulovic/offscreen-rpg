import { readDatabaseFailure } from '@offscreen/db';

/** A delete refused because rows still refer to it; PostgreSQL 18 gives RESTRICT its own code. */
const REFERRED_TO = new Set(['23503', '23001']);

/** A key between these tables that refuses is a mistake here, not somebody's use. */
const OWN_TABLES = new Set([
  'document_collection',
  'collection_edition',
  'collection_document',
  'collection_document_version',
  'collection_grant',
  'collection_operation',
  'collection_indexed_edition',
  'collection_adoption',
  'collection_search_text',
  'collection_search_chunk',
]);

/** Whether a foreign key of another package's table refused the statement (DC-182). */
export function isStillReferredTo(error: unknown): boolean {
  const sqlstate = readDatabaseFailure(error)?.sqlstate;
  if (sqlstate === undefined || !REFERRED_TO.has(sqlstate)) {
    return false;
  }
  // The server names the referring table on its own error, which the query error wraps.
  const table: unknown = Reflect.get(
    Object(Reflect.get(Object(error), 'cause') ?? error),
    'table',
  );
  return typeof table === 'string' && !OWN_TABLES.has(table);
}
