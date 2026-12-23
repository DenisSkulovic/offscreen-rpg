import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** A derived search text beside the digest of the live body it was made from. */
export interface IndexedBody extends Record<string, unknown> {
  text_id: string;
  text: string;
  digest: string;
}

/** One chunk row of an indexed text. */
export interface SearchChunk {
  readonly ordinal: number;
  readonly startCp: number;
  readonly endCp: number;
  readonly text: string;
}

/** Reads, writes and removes the derived search text of bodies and its chunk rows. */
export class SearchTextRepository {
  async findIndexed(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<IndexedBody[]> {
    const { rows } = await tx.execute<IndexedBody>(sql`
      select s.text_id, s.text, t.digest
      from collection_search_text s
      join stored_text t
        on t.scope_id = s.collection_id and t.id = s.text_id and t.erased_at is null
      where s.collection_id = ${collectionId}
        and s.text_id = any(${sql.param(textIds)}::uuid[])`);
    return rows;
  }

  async findPresent(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const { rows } = await tx.execute<{ text_id: string }>(sql`
      select text_id from collection_search_text
      where collection_id = ${collectionId} and text_id = any(${this.toUuidArray(textIds)})`);
    return new Set(rows.map((row) => row.text_id));
  }

  async insertText(
    tx: Tx,
    collectionId: string,
    textId: string,
    text: string,
  ): Promise<void> {
    await tx.execute(sql`
      insert into collection_search_text (collection_id, text_id, text, utf8_bytes)
      values (${collectionId}, ${textId}, ${text}, ${Buffer.byteLength(text, 'utf8')})`);
  }

  async insertChunks(
    tx: Tx,
    collectionId: string,
    textId: string,
    chunks: readonly SearchChunk[],
  ): Promise<void> {
    const column = (values: readonly (number | string)[]) =>
      sql.join(
        values.map((value) => sql`${value}`),
        sql`, `,
      );
    await tx.execute(sql`
      insert into collection_search_chunk (collection_id, text_id, chunk_ordinal, start_cp, end_cp, tsv)
      select ${collectionId}, ${textId}, c.ordinal, c.start_cp, c.end_cp, to_tsvector('simple', c.chunk)
      from unnest(
        array[${column(chunks.map((c) => c.ordinal))}]::integer[],
        array[${column(chunks.map((c) => c.startCp))}]::integer[],
        array[${column(chunks.map((c) => c.endCp))}]::integer[],
        array[${column(chunks.map((c) => c.text))}]::text[]
      ) as c(ordinal, start_cp, end_cp, chunk)`);
  }

  /** Removes those of the texts that no open version and no eager indexed edition holds. */
  async deleteUnheld(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<void> {
    await tx.execute(sql`
      delete from collection_search_text t
      where t.collection_id = ${collectionId}
        and t.text_id = any(${this.toUuidArray(textIds)})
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

  private toUuidArray(values: readonly string[]) {
    return sql`${sql.param([...values])}::uuid[]`;
  }
}
