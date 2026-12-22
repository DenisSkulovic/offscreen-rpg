import { after } from 'node:test';
import { inspect, isDeepStrictEqual } from 'node:util';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client, Pool, type FieldDef, type QueryResult } from 'pg';
import type { Db } from '../database';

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
  readonly queries: readonly Statement[];
}

const TRANSACTION_CONTROL =
  /^(begin|commit|rollback|savepoint|release savepoint)\b/i;

/** Runs of white space count as one space. */
export const plain = (text: string) => text.trim().replace(/\s+/g, ' ');

const isTransactionControl = ({ text }: Statement) =>
  TRANSACTION_CONTROL.test(plain(text));

const described = (text: string | RegExp, values: readonly unknown[] = []) =>
  `${typeof text === 'string' ? plain(text) : String(text)}${values.length > 0 ? ` ${inspect(values, { breakLength: Infinity })}` : ''}`;

function fits(expected: ExpectedStatement, statement: Statement): boolean {
  const text = plain(statement.text);
  return (
    (typeof expected.statement === 'string'
      ? text.includes(plain(expected.statement))
      : text.search(expected.statement) >= 0) &&
    (expected.values ?? []).every((wanted) =>
      statement.values.some((value) => isDeepStrictEqual(value, wanted)),
    )
  );
}

/** The expected statements of one case, what was asked, and what was wrong. */
class Script {
  readonly statements: Statement[] = [];
  private readonly refused: string[] = [];
  private readonly asked = new Map<ExpectedStatement, number>();

  constructor(private readonly expected: readonly ExpectedStatement[]) {}

  async answer(statement: Statement): Promise<ScriptedAnswer> {
    this.statements.push(statement);
    const found = this.expected.find(
      (e) =>
        (this.asked.get(e) ?? 0) < (e.times ?? Infinity) && fits(e, statement),
    );
    if (found === undefined) {
      if (isTransactionControl(statement)) {
        return [];
      }
      return this.refuse(
        new Error(
          `no expected statement fits: ${described(statement.text, statement.values)}`,
        ),
      );
    }
    this.asked.set(found, (this.asked.get(found) ?? 0) + 1);
    const { answer = [] } = found;
    if (typeof answer !== 'function') {
      return answer;
    }
    try {
      return await answer(statement);
    } catch (error) {
      return this.refuse(
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  /** The code under test may catch the error, so the case is told again when it ends. */
  private refuse(error: Error): Error {
    this.refused.push(error.message);
    return error;
  }

  /** Fails the case that asked for something else than it expected. */
  verify(): void {
    const missed = this.expected.flatMap((e) => {
      const asked = this.asked.get(e) ?? 0;
      const enough = e.times ?? Math.max(asked, 1);
      if (asked === enough || (asked === 0 && e.optional === true)) {
        return [];
      }
      const count =
        asked === 0
          ? 'never asked'
          : `asked ${String(asked)} of ${String(e.times)} times`;
      return [`${count}: ${described(e.statement, e.values)}`];
    });
    const problems = [...this.refused, ...missed];
    if (problems.length > 0) {
      throw new Error(`scripted database:\n  ${problems.join('\n  ')}`);
    }
  }
}

/** Row-returning commands report their row count; others report what the handler said. */
function commandOf(text: string): string {
  return (text.trim().split(/\s+/)[0] ?? '').toUpperCase();
}

function fieldsOf(row: Row | undefined): FieldDef[] {
  return Object.keys(row ?? {}).map((name) => ({
    name,
    tableID: 0,
    columnID: 0,
    dataTypeID: 0,
    dataTypeSize: 0,
    dataTypeModifier: 0,
    format: 'text',
  }));
}

function toResult(
  text: string,
  answer: Exclude<ScriptedAnswer, Error>,
  arrayMode: boolean,
): QueryResult {
  const rows = 'rows' in answer ? answer.rows : answer;
  const rowCount = 'rows' in answer ? answer.rowCount : undefined;
  return {
    command: commandOf(text),
    rowCount: rowCount ?? rows.length,
    oid: 0,
    fields: fieldsOf(rows[0]),
    rows: arrayMode ? rows.map((row) => Object.values(row)) : [...rows],
  };
}

interface DriverQuery {
  readonly text: string;
  readonly values?: readonly unknown[];
  readonly rowMode?: string;
}

function isDriverQuery(value: unknown): value is DriverQuery {
  return (
    typeof value === 'object' &&
    value !== null &&
    'text' in value &&
    typeof value.text === 'string'
  );
}

function readQuery(
  config: unknown,
  values: unknown,
): { text: string; values: readonly unknown[]; arrayMode: boolean } {
  const query: DriverQuery = isDriverQuery(config)
    ? config
    : { text: typeof config === 'string' ? config : '' };
  return {
    text: query.text,
    values: Array.isArray(values) ? values : (query.values ?? []),
    arrayMode: query.rowMode === 'array',
  };
}

async function scriptedQuery(
  script: Script,
  config: unknown,
  values: unknown,
): Promise<QueryResult> {
  const { text, values: list, arrayMode } = readQuery(config, values);
  const answer = await script.answer({ text, values: list });
  if (answer instanceof Error) {
    throw answer;
  }
  return toResult(text, answer, arrayMode);
}

/** A pg client that never connects: every query is answered by the script. */
class ScriptedClient extends Client {
  constructor(private readonly script: Script) {
    super();
  }

  override query(config: unknown, values?: unknown): Promise<QueryResult> {
    return scriptedQuery(this.script, config, values);
  }

  release(): void {
    // Nothing to return: the connection never existed.
  }
}

/** A pg Pool whose connections are scripted. `new Pool()` is lazy, so no handle is opened. */
class ScriptedPool extends Pool {
  constructor(private readonly script: Script) {
    super();
  }

  override query(config: unknown, values?: unknown): Promise<QueryResult> {
    return scriptedQuery(this.script, config, values);
  }

  override connect(): Promise<ScriptedClient> {
    return Promise.resolve(new ScriptedClient(this.script));
  }
}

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
    get queries() {
      return script.statements.filter((s) => !isTransactionControl(s));
    },
  };
}
