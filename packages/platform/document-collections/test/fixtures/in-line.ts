import type { TestDatabase } from '@offscreen/db/test-database';

/**
 * Runs both at once with `first` ahead of `second` in line for the collection's root lock: a session
 * of the test holds it, and lets go once both are seen waiting.
 */
export async function inLine<A, B>(
  fx: TestDatabase,
  collectionId: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  const holder = await fx.openClient('owner');
  try {
    await holder.query('begin');
    await holder.query(
      'select 1 from document_collection where id = $1 for update',
      [collectionId],
    );
    const ahead = first();
    await fx.waitUntilBlocked(1);
    const behind = second();
    await fx.waitUntilBlocked(2);
    await holder.query('commit');
    return await Promise.all([ahead, behind]);
  } finally {
    await holder.end();
  }
}
