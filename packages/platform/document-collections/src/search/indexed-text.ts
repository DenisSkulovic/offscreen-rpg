import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { chunkBounds, chunkTexts } from '../bodies.js';
import { readBodies } from '../read-bodies.js';

/**
 * Derived search text (STOR-INV-1 §7.1 "Search"). A row of `collection_search_text` exists for a
 * body (stored-text id) while an open version has it or a version with it covers an `eager` indexed edition;
 * its chunk rows are removed with it by CASCADE. Callers hold the collection root FOR UPDATE.
 */

/** Chunk rows are written in bounded statements so each stays inside the statement timeout. */
const CHUNK_INSERT_BATCH = 128;

const uuidArray = (values: readonly string[]) =>
  sql`${sql.param([...values])}::uuid[]`;

/**
 * Indexes each body (stored-text id) that is not indexed yet. A `text` of `undefined` is read
 * through `readBodies` (the stored text must already exist).
 */
export async function ensureIndexed(
  tx: Tx,
  collectionId: string,
  texts: ReadonlyMap<string, string | undefined>,
): Promise<void> {
  if (texts.size === 0) {
    return;
  }
  const ids = [...texts.keys()];
  const { rows } = await tx.execute<{ text_id: string }>(sql`
    select text_id from collection_search_text
    where collection_id = ${collectionId} and text_id = any(${uuidArray(ids)})`);
  const present = new Set(rows.map((row) => row.text_id));
  const missing = ids.filter((id) => !present.has(id)).sort();
  if (missing.length === 0) {
    return;
  }
  const unread = missing.filter((id) => texts.get(id) === undefined);
  const read = await readBodies(tx, collectionId, unread);
  for (const id of missing) {
    const text = texts.get(id) ?? read.get(id);
    if (text === undefined) {
      throw new Error('Indexed text is unavailable');
    }
    await insertIndexed(tx, collectionId, id, text);
  }
}

async function insertIndexed(
  tx: Tx,
  collectionId: string,
  textId: string,
  text: string,
): Promise<void> {
  await tx.execute(sql`
    insert into collection_search_text (collection_id, text_id, text, utf8_bytes)
    values (${collectionId}, ${textId}, ${text}, ${Buffer.byteLength(text, 'utf8')})`);
  const bounds = chunkBounds(text);
  const chunks = chunkTexts(text, bounds);
  for (let from = 0; from < bounds.length; from += CHUNK_INSERT_BATCH) {
    const rows = bounds
      .slice(from, from + CHUNK_INSERT_BATCH)
      .map((bound, offset) => ({
        ordinal: from + offset,
        startCp: bound.startCp,
        endCp: bound.endCp,
        text: chunks[from + offset] ?? '',
      }));
    await tx.execute(sql`
      insert into collection_search_chunk (collection_id, text_id, chunk_ordinal, start_cp, end_cp, tsv)
      select ${collectionId}, ${textId}, c.ordinal, c.start_cp, c.end_cp, to_tsvector('simple', c.chunk)
      from unnest(
        array[${sql.join(
          rows.map((r) => sql`${r.ordinal}`),
          sql`, `,
        )}]::integer[],
        array[${sql.join(
          rows.map((r) => sql`${r.startCp}`),
          sql`, `,
        )}]::integer[],
        array[${sql.join(
          rows.map((r) => sql`${r.endCp}`),
          sql`, `,
        )}]::integer[],
        array[${sql.join(
          rows.map((r) => sql`${r.text}`),
          sql`, `,
        )}]::text[]
      ) as c(ordinal, start_cp, end_cp, chunk)`);
  }
}

/**
 * Drops the search text of each body that no open version holds and no version covering an
 * `eager` indexed edition holds. Run after the edition's intervals are closed and opened.
 */
export async function pruneIndexed(
  tx: Tx,
  collectionId: string,
  textIds: readonly string[],
): Promise<void> {
  if (textIds.length === 0) {
    return;
  }
  await tx.execute(sql`
    delete from collection_search_text t
    where t.collection_id = ${collectionId}
      and t.text_id = any(${uuidArray(textIds)})
      and not exists (
        select 1 from collection_document_version v
        where v.collection_id = t.collection_id
          and v.body_text_id = t.text_id
          and v.to_edition is null)
      and not exists (
        select 1 from collection_document_version v
        join collection_indexed_edition e
          on e.collection_id = v.collection_id and e.mode = 'eager'
         and v.from_edition <= e.edition
         and (v.to_edition is null or v.to_edition > e.edition)
        where v.collection_id = t.collection_id
          and v.body_text_id = t.text_id)`);
}
