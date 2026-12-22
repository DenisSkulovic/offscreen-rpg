import { getTableColumns, getTableName, type Table } from 'drizzle-orm';
import {
  plain,
  type ExpectedStatement,
  type Row,
  type ScriptedAnswer,
  type Statement,
} from './scripted-database';

/** The items of a select or returning list, split at its top-level commas. */
function itemsOf(list: string): string[] {
  const items = [''];
  let depth = 0;
  for (const char of list) {
    depth += char === '(' ? 1 : 0;
    depth -= char === ')' ? 1 : 0;
    if (char === ',' && depth === 0) {
      items.push('');
    } else {
      items.push(`${items.pop() ?? ''}${char}`);
    }
  }
  return items.map((item) => item.trim());
}

/** What a statement selects or returns: column names, and any other expression as written. */
function columnsOf(text: string): string[] {
  const list =
    / returning (.+)$/i.exec(plain(text))?.[1] ??
    /^select (?:distinct )?(.+?) from /i.exec(plain(text))?.[1];
  return (list === undefined ? [] : itemsOf(list)).map(
    (item) => /^(?:"[^"]+"\.)?"([^"]+)"$/.exec(item)?.[1] ?? item,
  );
}

/**
 * An answer from whole table rows, keyed by database column name: each row gives the columns
 * the statement selects or returns, in its order. A computed column is keyed by its SQL.
 */
export function storedRows(rows: readonly Row[]) {
  return ({ text }: Statement): ScriptedAnswer => {
    const columns = columnsOf(text);
    if (columns.length === 0) {
      return [];
    }
    return rows.map((row) =>
      Object.fromEntries(
        columns.map((column, position) => {
          if (!(column in row)) {
            throw new Error(`a stored row has no ${column}: ${plain(text)}`);
          }
          // Joined tables may both have the column; the position keeps the two apart.
          return [`${String(position)}:${column}`, row[column]];
        }),
      ),
    );
  };
}

/**
 * Any statement on the table `name`, answered from `rows`. `keys` are the identities its rows
 * are found by: a select, update or delete that carries none of them is refused.
 */
export function storedTable(
  name: string,
  rows: readonly Row[],
  keys: readonly unknown[],
): ExpectedStatement {
  const answer = storedRows(rows);
  return {
    statement: new RegExp(
      `^(select .*? from|update|insert into|delete from) "${name}"( |$)`,
    ),
    answer: (statement) => {
      const { text, values } = statement;
      if (
        !/^\s*insert /i.test(text) &&
        !keys.some((key) => values.includes(key))
      ) {
        throw new Error(
          `names none of the rows of "${name}": ${plain(text)} ${JSON.stringify(values)}`,
        );
      }
      return /^\s*select | returning /i.test(text) ? answer(statement) : [];
    },
  };
}

/** A whole row of `table` for `storedRows`; a column not given is null. */
export function storedRow(table: Table, values: Row): Record<string, unknown> {
  const names = Object.values(getTableColumns(table)).map(({ name }) => name);
  const unknown = Object.keys(values).filter((name) => !names.includes(name));
  if (unknown.length > 0) {
    throw new Error(`"${getTableName(table)}" has no ${unknown.join(', ')}`);
  }
  return Object.fromEntries(names.map((name) => [name, values[name] ?? null]));
}
