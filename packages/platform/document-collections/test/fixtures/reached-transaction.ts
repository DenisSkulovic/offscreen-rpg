import { scriptedDatabase } from '@offscreen/db/testing';

/**
 * A scripted database for tests that only ask whether an operation reached its transaction:
 * the claim insert on the collection root returns one row and every other statement an empty
 * result, so the operation ends as "not available" or "created" without any stored data.
 * `opened()` counts the transactions that began.
 */
export function reachedTransactionDatabase() {
  const { db, statements } = scriptedDatabase((statement) =>
    /^insert into "document_collection"/i.test(statement.text)
      ? [{ id: 'claimed' }]
      : [],
  );
  const opened = () =>
    statements.filter((statement) => /^begin\b/i.test(statement.text)).length;
  return { db, opened };
}
