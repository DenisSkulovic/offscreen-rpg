// Generic statements about stored data for the integration cases: whether anything stored
// changed, and where a piece of content is stored. They read every base table through
// `h.rows`, so they name no table of the package.
import type { Harness } from '../harness.js';

interface TableName {
  readonly table_schema: string;
  readonly table_name: string;
}

async function baseTables(h: Harness): Promise<readonly TableName[]> {
  return h.rows<{
    readonly table_schema: string;
    readonly table_name: string;
  }>(
    `select table_schema, table_name from information_schema.tables
      where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
      order by table_schema, table_name`,
  );
}

function quoted(table: TableName): string {
  return `"${table.table_schema}"."${table.table_name}"`;
}

/** The row count and a content digest of every table: equal snapshots mean nothing stored changed. */
export async function snapshot(
  h: Harness,
): Promise<Readonly<Record<string, string>>> {
  const result: Record<string, string> = {};
  for (const table of await baseTables(h)) {
    const [row] = await h.rows<{ readonly n: string; readonly digest: string }>(
      `select count(*)::text as n, md5(coalesce(string_agg(x::text, '' order by x::text), '')) as digest
         from ${quoted(table)} x`,
    );
    result[`${table.table_schema}.${table.table_name}`] =
      `${row?.n ?? '?'} ${row?.digest ?? '?'}`;
  }
  return result;
}

/** The tables holding at least one row whose text contains `needle` (letters and digits only). */
export async function tablesContaining(
  h: Harness,
  needle: string,
): Promise<readonly string[]> {
  const found: string[] = [];
  for (const table of await baseTables(h)) {
    const [row] = await h.rows<{ readonly n: string }>(
      `select count(*)::text as n from ${quoted(table)} x where x::text like $1`,
      [`%${needle}%`],
    );
    if (Number(row?.n ?? '0') > 0) {
      found.push(`${table.table_schema}.${table.table_name}`);
    }
  }
  return found;
}
