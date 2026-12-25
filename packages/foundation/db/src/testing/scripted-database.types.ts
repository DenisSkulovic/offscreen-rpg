import type { Db } from '../connection/database.client.js';

/** One statement as the driver received it, transaction control included. */
export interface Statement {
  readonly text: string;
  readonly values: readonly unknown[];
}

export type Row = Readonly<Record<string, unknown>>;

/**
 * What the scripted server answers: rows, rows with a row count, or an Error that the
 * driver call rejects with (give it a `code` for 55P03 or 08006). Rows are plain objects;
 * for a query-builder select or returning, the key order of the first row is the select
 * column order, because Drizzle reads rows by position (`storedRows` puts them in order).
 */
export type ScriptedAnswer =
  | readonly Row[]
  | { readonly rows: readonly Row[]; readonly rowCount?: number }
  | Error;

/** A statement the case expects, and its answer. It must be asked before the case ends, unless `optional`. */
export interface ExpectedStatement {
  /** Part of its text, or a pattern of it; runs of white space count as one space. */
  readonly statement: string | RegExp;
  /**
   * Parameters the statement must carry, in any order. Name those a filter depends on:
   * without them, a query that lost its filter still gets this answer.
   */
  readonly values?: readonly unknown[];
  /** No rows when left out. A function may answer later, to hold the statement open. */
  readonly answer?:
    | ScriptedAnswer
    | ((statement: Statement) => ScriptedAnswer | Promise<ScriptedAnswer>);
  /** Exactly how often it answers; then the next that fits does. Without it, once or more. */
  readonly times?: number;
  /**
   * May go unasked: only for what a shared fixture answers in every case, such as a lock,
   * never for a fact the case itself states.
   */
  readonly optional?: boolean;
}

export interface ScriptedDatabase {
  /** The real native Drizzle client over a scripted pg driver; nothing connects anywhere. */
  readonly db: Db;
  /** Every statement in order, including BEGIN, COMMIT, ROLLBACK and SAVEPOINT. */
  readonly statements: readonly Statement[];
  /** The statements so far without transaction control. */
  readonly queries: () => readonly Statement[];
}
