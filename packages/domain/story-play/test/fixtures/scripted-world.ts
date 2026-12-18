// A real Drizzle database over a scripted driver for the unit tests that read fixture rows:
// raw statements are answered by their text, builder selects by their table.
import { scriptedDatabase } from '@offscreen/db/testing';

type Rows = Record<string, unknown>[];
interface Sent {
  readonly text: string;
  readonly values: readonly unknown[];
}
const CONTROL = /^(begin|commit|rollback|savepoint|release)/;
const camel = (name: string) =>
  name.replace(/_(\w)/g, (_m, c: string) => c.toUpperCase());

/**
 * The rows of a builder select, in the select's own column order (the driver reads by
 * position): each selected column is looked up in the fixture row of its table by its
 * camelCase name; a column without a fixture value, such as a sum, reads as '0'.
 */
function selectedRows(text: string, tables: Record<string, Rows>): Rows {
  const parsed =
    /^select (?:distinct(?: on \([^)]*\))? )?(.*?) from "(\w+)"/s.exec(text);
  if (parsed === null) {
    return [];
  }
  const [, list = '', from = ''] = parsed;
  if (list.includes('sum(')) {
    return [{ total: '0' }];
  }
  const columns = [...list.matchAll(/(?:"(\w+)"\.)?"(\w+)"(?: as "(\w+)")?/g)];
  return (tables[from] ?? []).map((row) =>
    Object.fromEntries(
      columns.map(([, table, column = '', alias], i) => {
        const source = table === undefined ? row : tables[table]?.[0];
        return [
          `c${String(i)}`,
          source?.[camel(column)] ?? (alias ? '0' : null),
        ];
      }),
    ),
  );
}

/** The rows an UPDATE or INSERT returns: its returning columns read from the table's fixture rows. */
function returnedRows(list: string, rows: Rows): Rows {
  const columns = [...list.matchAll(/(?:"\w+"\.)?"(\w+)"/g)];
  return rows
    .slice(0, 1)
    .map((row) =>
      Object.fromEntries(
        columns.map(([, column = ''], i) => [
          `c${String(i)}`,
          row[camel(column)] ?? null,
        ]),
      ),
    );
}

export function scriptedWorld(options: {
  /** Rows of a raw statement, by its text. */
  answer: (text: string, values: unknown[]) => Rows;
  /** Fixture rows of builder selects, by table name. */
  tables?: Record<string, Rows>;
  /** The error a COMMIT fails with, given the statements sent so far and the commit's number. */
  commit?: (sent: readonly string[], number: number) => Error | undefined;
}) {
  let commits = 0;
  const { db, statements } = scriptedDatabase((statement) => {
    const { text } = statement;
    if (text === 'commit') {
      commits += 1;
      const sent = statements
        .map((s) => s.text)
        .filter((t) => !CONTROL.test(t));
      return options.commit?.(sent, commits) ?? [];
    }
    if (CONTROL.test(text)) {
      return [];
    }
    if (text.includes("current_setting('lock_timeout')")) {
      return [{ previous: '0' }];
    }
    const returning =
      /^(?:update "(\w+)"|insert into "(\w+)").* returning (.*)$/s.exec(text);
    if (returning !== null) {
      const table = returning[1] ?? returning[2] ?? '';
      return returnedRows(returning[3] ?? '', options.tables?.[table] ?? []);
    }
    if (text.startsWith('select') && / from "\w+"/.test(text)) {
      return selectedRows(text, options.tables ?? {});
    }
    return options.answer(text, [...statement.values]);
  });
  const sent = () => statements.filter((s) => !CONTROL.test(s.text));
  return {
    db,
    /** The statements sent so far, transaction control excluded. */
    get statements() {
      return sent().map((s) => s.text);
    },
    get params() {
      return sent().map((s) => [...s.values]);
    },
    /** Every INSERT sent, as the row it wrote. */
    get inserted() {
      return sent()
        .filter((s) => s.text.startsWith('insert'))
        .map(insertedRow);
    },
    /** Every INSERT and UPDATE sent, in order, as the bound values it wrote. */
    get moves() {
      return sent()
        .filter((s) => /^(insert|update)/.test(s.text))
        .map((s) =>
          s.text.startsWith('insert') ? insertedRow(s) : updatedValues(s),
        );
    },
    /** Every UPDATE sent, as the bound values it set. */
    get updated() {
      return sent()
        .filter((s) => s.text.startsWith('update'))
        .map(updatedValues);
    },
    written: () =>
      sent()
        .map((s) => s.text)
        .filter((t) => /^\s*(update|insert)/.test(t)),
  };
}

const camelKey = (column: string) => camel(column.trim().replaceAll('"', ''));

/** What a statement bound to each column, keys in camelCase; `default` and SQL expressions are omitted. */
function bind(assignments: [string, string][], values: readonly unknown[]) {
  const row: Record<string, unknown> = {};
  for (const [column, token] of assignments) {
    const bound = /^\$(\d+)$/.exec(token.trim());
    if (bound?.[1] !== undefined) {
      row[camelKey(column)] = values[Number(bound[1]) - 1];
    }
  }
  return row;
}

/** The row an INSERT wrote: its column list zipped with its bound values. */
export function insertedRow(statement: Sent): Record<string, unknown> {
  const columns = /\(([^()]*)\) values/.exec(statement.text)?.[1] ?? '';
  const tokens = /values \((.*?)\)(?: on conflict|$| returning)/s.exec(
    statement.text,
  )?.[1];
  const names = columns.split(',');
  const parts = tokens?.split(',') ?? [];
  return bind(
    names.map((name, i): [string, string] => [name, parts[i] ?? '']),
    statement.values,
  );
}

/** What an UPDATE set to bound values: `set "a" = $1, "b" = $2` as `{ a, b }`. */
export function updatedValues(statement: Sent): Record<string, unknown> {
  const set = /\bset (.*?)(?: where |$)/s.exec(statement.text)?.[1] ?? '';
  return bind(
    set.split(/,\s*(?=")/).map((part): [string, string] => {
      const [column = '', token = ''] = part.split(' = ');
      return [column, token];
    }),
    statement.values,
  );
}

/** The named field of a fixture row, null when it has none. */
function valueOf(row: object, field: string): unknown {
  const value: unknown = Reflect.get(row, field);
  return value ?? null;
}

/**
 * The rows of a builder select answered per table: `rowsOf` gets the table and the camelCase
 * names of the selected columns (an alias keeps its own name) and returns fixture rows keyed
 * by those names; they are laid out in the select's own column order, which is how the driver
 * reads them. A throw from `rowsOf` is the statement's error. `undefined` means the statement
 * is not a builder select.
 * A row may key a column as `table.column` to tell same-named columns of a join apart.
 */
export function selectAnswer(
  text: string,
  rowsOf: (
    table: string,
    fields: string[],
    qualified: string[],
  ) => readonly object[],
): Rows | Error | undefined {
  const parsed =
    /^select (?:distinct(?: on \([^)]*\))? )?(.*?) from "(\w+)"/s.exec(text);
  if (parsed === null) {
    return undefined;
  }
  const [, list = '', from = ''] = parsed;
  const selected = [
    ...list.matchAll(/(?:"(\w+)"\.)?"(\w+)"(?: as "(\w+)")?(?=,|\s*$)/g),
  ].map(([, table = from, column = '', alias]) => ({
    field: alias ?? camel(column),
    qualified: `${table}.${column}`,
  }));
  const fields = selected.map(({ field }) => field);
  try {
    return rowsOf(
      from,
      fields,
      selected.map(({ qualified }) => qualified),
    ).map((row) =>
      Object.fromEntries(
        selected.map(({ field, qualified }, i) => [
          `c${String(i)}`,
          valueOf(row, qualified) ?? valueOf(row, field),
        ]),
      ),
    );
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}
