import { getTableColumns, getTableName } from 'drizzle-orm';
import type { Table } from 'drizzle-orm';
import type {
  Row,
  ScriptedAnswer,
  Statement,
} from './scripted-database.types.js';
import { plain } from './statement.rules.js';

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

/** A whole row of `table` for `storedRows`; a column not given is null. */
export function storedRow(table: Table, values: Row): Record<string, unknown> {
  const names = Object.values(getTableColumns(table)).map(({ name }) => name);
  const unknown = Object.keys(values).filter((name) => !names.includes(name));
  if (unknown.length > 0) {
    throw new Error(`"${getTableName(table)}" has no ${unknown.join(', ')}`);
  }
  return Object.fromEntries(names.map((name) => [name, values[name] ?? null]));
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
