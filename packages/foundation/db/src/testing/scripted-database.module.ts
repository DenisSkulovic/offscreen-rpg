import { after } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Script } from './script.state';
import { ScriptedPool } from './scripted-database.client';
import type {
  ExpectedStatement,
  ScriptedDatabase,
} from './scripted-database.types';
import { isTransactionControl } from './statement.rules';

/**
 * A real Drizzle `Db` (same classes, same SQL generation, same transaction code as
 * production) over a scripted node-postgres driver, for unit tests. Each statement takes the
 * first expected statement that fits its text and parameters; one that nothing fits is refused,
 * and one that was expected and never asked fails the case when it ends. BEGIN, COMMIT,
 * ROLLBACK and SAVEPOINT succeed unless scripted; answer with an Error (Drizzle rethrows it as
 * a query error whose `cause` is that Error) to simulate a lost COMMIT, a lock timeout or a
 * lost connection.
 */
export function scriptedDatabase(
  expected: readonly ExpectedStatement[] = [],
): ScriptedDatabase {
  const script = new Script(expected);
  // Inside a test this is that test's own hook; at the top of a file, the file's.
  after(() => {
    script.verify();
  });
  return {
    db: drizzle(new ScriptedPool(script), { logger: false }),
    statements: script.statements,
    queries: () => script.statements.filter((s) => !isTransactionControl(s)),
  };
}
