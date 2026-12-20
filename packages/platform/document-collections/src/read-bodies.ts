import { CorruptContentError, digestOf } from '@offscreen/text-versioning';
import { readTexts } from '@offscreen/text-versioning/store';
import { sql } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';

/**
 * The text of each body (a stored text of the collection), by stored-text id. A derived search
 * text is used only for a live body it hashes to; every other body is read through the store.
 * A body the store reports erased, missing or corrupt is an integrity failure that returns no
 * text (DC-76): `CorruptContentError`.
 */
export async function readBodies(
  tx: Tx,
  collectionId: string,
  textIds: readonly string[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(textIds)];
  const texts = new Map<string, string>();
  if (wanted.length === 0) {
    return texts;
  }
  const { rows } = await tx.execute<{
    text_id: string;
    text: string;
    digest: string;
  }>(sql`
    select s.text_id, s.text, t.digest
    from collection_search_text s
    join stored_text t
      on t.scope_id = s.collection_id and t.id = s.text_id and t.erased_at is null
    where s.collection_id = ${collectionId}
      and s.text_id = any(${sql.param(wanted)}::uuid[])`);
  for (const row of rows) {
    if (digestOf(row.text) === row.digest) {
      texts.set(row.text_id, row.text);
    }
  }
  const misses = wanted.filter((id) => !texts.has(id));
  for (const read of await readTexts(tx, collectionId, misses)) {
    if (read.state !== 'present' || read.text === undefined) {
      throw new CorruptContentError(`body is ${read.state}`);
    }
    texts.set(read.id, read.text);
  }
  return texts;
}
