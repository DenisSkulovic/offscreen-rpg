import type { TestDatabase } from '@offscreen/db/test-database';

/**
 * Runs both at once with `first` ahead of `second` in line for what `lock` takes: a session of the
 * test holds it, and lets go once both are seen waiting.
 */
async function inLine<A, B>(
  fx: TestDatabase,
  lock: { readonly text: string; readonly values?: readonly unknown[] },
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  const holder = await fx.openClient('owner');
  try {
    await holder.query('begin');
    await holder.query(lock.text, [...(lock.values ?? [])]);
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

/** Both wait for the root lock of one collection. */
export const inLineForRoot = <A, B>(
  fx: TestDatabase,
  collectionId: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
) =>
  inLine(
    fx,
    {
      text: 'select 1 from document_collection where id = $1 for update',
      values: [collectionId],
    },
    first,
    second,
  );

/** Both are creations: the first is held between its root and its genesis edition. */
export const inLineToCreate = <A, B>(
  fx: TestDatabase,
  first: () => Promise<A>,
  second: () => Promise<B>,
) =>
  inLine(
    fx,
    { text: 'lock table collection_edition in share row exclusive mode' },
    first,
    second,
  );
