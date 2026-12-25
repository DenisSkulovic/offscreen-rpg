import { integer, pgTable, text } from 'drizzle-orm/pg-core';

import type {
  ExpectedStatement,
  ScriptedDatabase,
} from '../../src/testing/index.js';
import { Script } from '../../src/testing/script.state.js';
import { databaseOver } from '../../src/testing/scripted-database.module.js';

export const items = pgTable('items', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
});

/** The first word of each statement, in lower case. */
export function commandsOf(
  statements: readonly { readonly text: string }[],
): (string | undefined)[] {
  return statements.map((s) => s.text.trim().split(/\s+/)[0]?.toLowerCase());
}

/** A scripted database whose end of case the caller runs itself, to see what it reports. */
export function scriptedCase(
  expected: readonly ExpectedStatement[],
): ScriptedDatabase & { readonly end: () => string | undefined } {
  const script = new Script(expected);
  return {
    ...databaseOver(script),
    end: () => {
      try {
        script.verify();
        return undefined;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },
  };
}
