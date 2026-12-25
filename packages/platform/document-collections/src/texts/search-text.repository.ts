import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** A derived search text beside the digest of the live body it was made from. */
export interface IndexedBody extends Record<string, unknown> {
  readonly text_id: string;
  readonly text: string;
  readonly digest: string;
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
  async listIndexed(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<IndexedBody[]> {
    const { rows } = await tx.execute<IndexedBody>(sql`
      SELECT
        collection_search_text.text_id,
        collection_search_text.text,
        stored_text.digest
      FROM
        collection_search_text
        INNER JOIN stored_text ON stored_text.scope_id = collection_search_text.collection_id
        AND stored_text.id = collection_search_text.text_id
        AND stored_text.erased_at IS NULL
      WHERE
        collection_search_text.collection_id = ${collectionId}
        AND collection_search_text.text_id = ANY (${this.toUuidArray(textIds)})
    `);
    return rows;
  }

  async listPresentIds(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const { rows } = await tx.execute<{ readonly text_id: string }>(sql`
      SELECT
        text_id
      FROM
        collection_search_text
      WHERE
        collection_id = ${collectionId}
        AND text_id = ANY (${this.toUuidArray(textIds)})
    `);
    return new Set(rows.map((row) => row.text_id));
  }

  async insertText(
    tx: Tx,
    collectionId: string,
    textId: string,
    text: string,
  ): Promise<void> {
    await tx.execute(sql`
      INSERT INTO
        collection_search_text (collection_id, text_id, text, utf8_bytes)
      VALUES
        (
          ${collectionId},
          ${textId},
          ${text},
          ${Buffer.byteLength(text, 'utf8')}
        )
    `);
  }

  async insertChunks(
    tx: Tx,
    collectionId: string,
    textId: string,
    chunks: readonly SearchChunk[],
  ): Promise<void> {
    await tx.execute(sql`
      INSERT INTO
        collection_search_chunk (
          collection_id,
          text_id,
          chunk_ordinal,
          start_cp,
          end_cp,
          tsv
        )
      SELECT
        ${collectionId},
        ${textId},
        chunk.ordinal,
        chunk.start_cp,
        chunk.end_cp,
        to_tsvector('simple', chunk.content)
      FROM
        unnest(
          ARRAY[${this.toList(chunks.map((chunk) => chunk.ordinal))}]::integer[],
          ARRAY[${this.toList(chunks.map((chunk) => chunk.startCp))}]::integer[],
          ARRAY[${this.toList(chunks.map((chunk) => chunk.endCp))}]::integer[],
          ARRAY[${this.toList(chunks.map((chunk) => chunk.text))}]::text[]
        ) AS chunk (ordinal, start_cp, end_cp, content)
    `);
  }

  /** Removes those of the texts that no open version and no eager indexed edition holds. */
  async deleteUnheld(
    tx: Tx,
    collectionId: string,
    textIds: readonly string[],
  ): Promise<void> {
    await tx.execute(sql`
      DELETE FROM collection_search_text
      WHERE
        collection_id = ${collectionId}
        AND text_id = ANY (${this.toUuidArray(textIds)})
        AND NOT EXISTS (
          SELECT
            1
          FROM
            collection_document_version AS open_version
          WHERE
            open_version.collection_id = collection_search_text.collection_id
            AND open_version.body_text_id = collection_search_text.text_id
            AND open_version.to_edition IS NULL
        )
        AND NOT EXISTS (
          SELECT
            1
          FROM
            collection_document_version AS held_version
            INNER JOIN collection_indexed_edition AS indexed_edition ON indexed_edition.collection_id = held_version.collection_id
            AND indexed_edition.mode = 'eager'
            AND held_version.from_edition <= indexed_edition.edition
            AND (
              held_version.to_edition IS NULL
              OR held_version.to_edition > indexed_edition.edition
            )
          WHERE
            held_version.collection_id = collection_search_text.collection_id
            AND held_version.body_text_id = collection_search_text.text_id
        )
    `);
  }

  private toUuidArray(values: readonly string[]): SQL {
    return sql`${sql.param([...values])}::uuid[]`;
  }

  private toList(values: readonly (number | string)[]): SQL {
    return sql.join(
      values.map((value) => sql`${value}`),
      sql`, `,
    );
  }
}
