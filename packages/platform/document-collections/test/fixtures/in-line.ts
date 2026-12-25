import type { TestDatabase } from '@offscreen/db/test-database';

/** Both wait for the root lock of one collection. */
export function inLineForRoot<A, B>(
  fx: TestDatabase,
  collectionId: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  return inLine(
    fx,
    {
      text: `
        SELECT
          1
        FROM
          document_collection
        WHERE
          id = $1
        FOR UPDATE
      `,
      values: [collectionId],
    },
    first,
    second,
  );
}

/** Both are creations: the first is held between its root and its genesis edition. */
export function inLineToCreate<A, B>(
  fx: TestDatabase,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  return inLine(
    fx,
    { text: 'LOCK TABLE collection_edition IN SHARE ROW EXCLUSIVE MODE' },
    first,
    second,
  );
}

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
    await holder.query('BEGIN');
    await holder.query(lock.text, [...(lock.values ?? [])]);
    const ahead = first();
    await fx.waitUntilBlocked(1);
    const behind = second();
    await fx.waitUntilBlocked(2);
    await holder.query('COMMIT');
    return await Promise.all([ahead, behind]);
  } finally {
    await holder.end();
  }
}
