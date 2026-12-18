import { drizzle } from 'drizzle-orm/node-postgres';
import { Client, Pool, type FieldDef, type QueryResult } from 'pg';
import type { Db } from '../database';

/** One statement as the driver received it, transaction control included. */
export interface Statement {
  readonly text: string;
  readonly values: readonly unknown[];
}

type Row = Readonly<Record<string, unknown>>;

/**
 * What the scripted server answers: rows, rows with a row count, or an Error that the
 * driver call rejects with (give it a `code` for 55P03 or 08006). Rows are plain objects;
 * for a query-builder select or returning, the key order of the first row is the select
 * column order, because Drizzle reads rows by position.
 */
export type ScriptedAnswer =
  | readonly Row[]
  | { readonly rows: readonly Row[]; readonly rowCount?: number }
  | Error;

/** The handler may answer later (a Promise) to hold a statement open, as a slow server would. */
export type ScriptedHandler = (
  statement: Statement,
) => ScriptedAnswer | Promise<ScriptedAnswer>;

export interface ScriptedDatabase {
  /** The real native Drizzle client over a scripted pg driver; nothing connects anywhere. */
  readonly db: Db;
  /** Every statement in order, including BEGIN, COMMIT, ROLLBACK and SAVEPOINT. */
  readonly statements: readonly Statement[];
  close(): Promise<void>;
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
  statements: Statement[],
  handler: ScriptedHandler,
  config: unknown,
  values: unknown,
): Promise<QueryResult> {
  const { text, values: list, arrayMode } = readQuery(config, values);
  const statement = { text, values: list };
  statements.push(statement);
  const answer = await handler(statement);
  if (answer instanceof Error) {
    throw answer;
  }
  return toResult(text, answer, arrayMode);
}

/** A pg client that never connects: every query is answered by the script. */
class ScriptedClient extends Client {
  constructor(
    private readonly statements: Statement[],
    private readonly handler: ScriptedHandler,
  ) {
    super();
  }

  override query(config: unknown, values?: unknown): Promise<QueryResult> {
    return scriptedQuery(this.statements, this.handler, config, values);
  }

  release(): void {
    // Nothing to return: the connection never existed.
  }
}

/** A pg Pool whose connections are scripted. `new Pool()` is lazy, so no handle is opened. */
class ScriptedPool extends Pool {
  constructor(
    private readonly statements: Statement[],
    private readonly handler: ScriptedHandler,
  ) {
    super();
  }

  override query(config: unknown, values?: unknown): Promise<QueryResult> {
    return scriptedQuery(this.statements, this.handler, config, values);
  }

  override connect(): Promise<ScriptedClient> {
    return Promise.resolve(new ScriptedClient(this.statements, this.handler));
  }
}

/**
 * A real Drizzle `Db` (same classes, same SQL generation, same transaction code as
 * production) over a scripted node-postgres driver, for unit tests. BEGIN, COMMIT,
 * ROLLBACK and SAVEPOINT reach the handler like any statement and default to an empty
 * success; answer with an Error (Drizzle rethrows it as a query error whose `cause` is that
 * Error) to simulate a lost COMMIT, a lock timeout or a lost
 * connection. A non-Error answer to anything else is the statement's result.
 */
export function scriptedDatabase(handler: ScriptedHandler): ScriptedDatabase {
  const statements: Statement[] = [];
  const pool = new ScriptedPool(statements, handler);
  return {
    db: drizzle(pool, { logger: false }),
    statements,
    close: () => pool.end(),
  };
}
