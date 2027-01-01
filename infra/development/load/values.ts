import type { Client } from 'pg';
import type { Recorded } from './recorded.ts';

/** `recorded`: all as sent; `load`: an id was replaced; `missing`: one names nothing in the data. */
export interface Bound {
  readonly values: readonly (string | null)[];
  readonly source: 'recorded' | 'load' | 'missing';
  /** A value was neither found in the load data nor taken from it. */
  readonly unproven: boolean;
}

interface Column {
  /** `schema.table`. */
  readonly table: string;
  /** The database takes only the words of a fixed list. */
  readonly listed: boolean;
}

/** `"table"."column" = $1`, `column = $1` and `"column" in ($1, $2`. */
const COMPARED =
  /(?:"?(\w+)"?\.)?"?(\w+)"?(?:\s*=\s*|\s+in\s*\(\s*(?:\$\d+,\s*)*)\$(\d+)\b/gi;
const NAMED =
  /\b(?:from|join|update)\s+(?:"(\w+)"\.)?"?(\w+)"?(?:\s+(?:as\s+)?(?!(?:where|set|on|inner|left)\b)"?(\w+)"?)?/gi;

/**
 * A test's ids name nothing in the load data, and a plan for a value that is not there is not the
 * plan of a busy account. Such a value is replaced by the commonest one of the column it is compared
 * with: the account with the most stories, the story with the most passages. A word from a fixed
 * list, such as a state, stays (DEV-83): another one would make it another question.
 */
export class Values {
  private readonly admin: Client;
  /** Each column, keyed by `table.column`. */
  private readonly columns: ReadonlyMap<string, Column>;

  constructor(admin: Client, columns: ReadonlyMap<string, Column>) {
    this.admin = admin;
    this.columns = columns;
  }

  static async read(admin: Client): Promise<Values> {
    const { rows } = await admin.query<Column & { key: string }>(
      `SELECT c.relname || '.' || a.attname AS key, format('%I.%I', n.nspname, c.relname) AS table,
              EXISTS (SELECT FROM pg_constraint k
                       WHERE k.conrelid = c.oid AND k.contype = 'c' AND k.conkey = ARRAY[a.attnum]
                         AND pg_get_constraintdef(k.oid) LIKE '%= ANY (ARRAY[%') AS listed
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
       WHERE n.nspname IN ('public', 'admin') AND c.relkind IN ('r', 'p', 'v')`,
    );
    return new Values(admin, new Map(rows.map((row) => [row.key, row])));
  }

  async bind({ text, values }: Recorded): Promise<Bound> {
    const bound = [...values];
    let source: Bound['source'] = 'recorded';
    const proven = new Set<number>();
    /** What was already chosen in each table, so that one statement's ids fit together. */
    const chosen = new Map<string, [string, string][]>();
    for (const { table, column, listed, index } of this.listComparisons(text)) {
      const value = bound[index];
      if (value === null || value === undefined) {
        continue;
      }
      const exists = await this.exists(table, column, value);
      if (exists !== false) {
        if (exists === true) {
          proven.add(index);
        }
        continue;
      }
      if (listed) {
        continue;
      }
      const before = chosen.get(table) ?? [];
      const found = await this.replacement(table, column, before);
      if (found === undefined) {
        source = 'missing';
        continue;
      }
      bound[index] = found;
      proven.add(index);
      chosen.set(table, [...before, [column, found]]);
      if (source === 'recorded') {
        source = 'load';
      }
    }
    const unproven = bound.some(
      (value, index) => value !== null && !proven.has(index),
    );
    return { values: bound, source, unproven };
  }

  private listComparisons(text: string) {
    const named = [...text.matchAll(NAMED)].map(([, , table = '', alias]) => ({
      table,
      alias: alias ?? table,
    }));
    const start = text.search(/\s(?:where|on)\s/i);
    if (start < 0) {
      return [];
    }
    return [...text.slice(start).matchAll(COMPARED)].flatMap(
      ([, qualifier, column = '', number]) => {
        const tables = named
          .filter((one) => qualifier === undefined || one.alias === qualifier)
          .map((one) => one.table);
        const table = [...tables, qualifier ?? ''].find((one) =>
          this.columns.has(`${one}.${column}`),
        );
        const full = this.columns.get(`${table ?? ''}.${column}`);
        return full === undefined
          ? []
          : [{ ...full, column: `"${column}"`, index: Number(number) - 1 }];
      },
    );
  }

  /** Unknown for a value that the column's type does not take; it stays as it was sent. */
  private async exists(table: string, column: string, value: string) {
    try {
      const { rowCount } = await this.admin.query(
        `SELECT 1 FROM ${table} WHERE ${column} = $1 LIMIT 1`,
        [value],
      );
      return rowCount !== 0;
    } catch {
      return undefined;
    }
  }

  /** The commonest value beside what was already chosen, or else of the whole table. */
  private async replacement(
    table: string,
    column: string,
    before: readonly (readonly [string, string])[],
  ): Promise<string | undefined> {
    return (
      (await this.commonest(table, column, before)) ??
      (await this.commonest(table, column, []))
    );
  }

  private async commonest(
    table: string,
    column: string,
    where: readonly (readonly [string, string])[],
  ): Promise<string | undefined> {
    const filter = where.map(
      ([name], position) => ` AND ${name} = $${String(position + 1)}`,
    );
    const { rows } = await this.admin.query<{ value: string }>(
      `SELECT ${column}::text AS value FROM ${table} WHERE ${column} IS NOT NULL${filter.join('')}
       GROUP BY ${column} ORDER BY count(*) DESC, ${column} LIMIT 1`,
      where.map(([, value]) => value),
    );
    return rows[0]?.value;
  }
}
