import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/** A derived search text beside the digest of the live body it was made from. */
export interface IndexedBody extends Record<string, unknown> {
  text_id: string;
  text: string;
  digest: string;
}

/** Reads the search projection of bodies whose stored text is live. */
export class BodyRepository {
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
}
