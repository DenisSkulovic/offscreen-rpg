// What the database holds, read row by row from every table that there is.
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  createTextEncoding,
  type ContentEncoding,
} from '@offscreen/text-versioning';

const encoding = createTextEncoding();

/** One row as the database writes it out, with its table. */
export interface Row {
  readonly table: string;
  readonly row: string;
}

async function tables(fx: TestDatabase): Promise<string[]> {
  const { rows } = await fx.admin.query<{ name: string }>(
    `select table_schema || '.' || table_name as name from information_schema.tables
      where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
      order by 1`,
  );
  return rows.map(({ name }) => name);
}

export async function allRows(fx: TestDatabase): Promise<Row[]> {
  const found: Row[] = [];
  for (const table of await tables(fx)) {
    const { rows } = await fx.admin.query<{ row: string }>(
      `select x::text as row from "${table.replace('.', '"."')}" x order by 1`,
    );
    found.push(...rows.map(({ row }) => ({ table, row })));
  }
  return found;
}

/** The rows of `before` that are not in `after`: removed, or changed. */
export function gone(before: readonly Row[], after: readonly Row[]): Row[] {
  const kept = new Set(after.map(({ table, row }) => `${table} ${row}`));
  return before.filter(({ table, row }) => !kept.has(`${table} ${row}`));
}

/** Where bytes are kept, which a search of rows cannot read. */
export async function byteColumns(fx: TestDatabase): Promise<string[]> {
  const { rows } = await fx.admin.query<{ name: string }>(
    `select table_name || '.' || column_name as name from information_schema.columns
      where data_type = 'bytea' and table_schema not in ('pg_catalog', 'information_schema')
      order by 1`,
  );
  return rows.map(({ name }) => name);
}

interface Frame {
  readonly id: string;
  readonly base_id: string | null;
  readonly digest: string;
  readonly encoding: ContentEncoding;
  readonly payload: Buffer;
}

/** Every text that the store still holds, decoded through the versions it is built on. */
async function storedTexts(fx: TestDatabase): Promise<string[]> {
  const { rows } = await fx.admin.query<Frame>(
    `select id, base_id, digest, encoding, payload from stored_text where payload is not null`,
  );
  const byId = new Map(rows.map((frame) => [frame.id, frame]));
  return await Promise.all(
    rows.map(async (last) => {
      const chain: Frame[] = [last];
      for (let id = last.base_id; id !== null;) {
        const base = byId.get(id);
        if (base === undefined) {
          break;
        }
        chain.unshift(base);
        id = base.base_id;
      }
      return await encoding.decodeChain(chain, last.digest);
    }),
  );
}

/** The tables where the word stands, in a row or in a stored text. */
export async function placesOf(
  fx: TestDatabase,
  word: string,
): Promise<string[]> {
  const places = new Set(
    (await allRows(fx))
      .filter(({ row }) => row.includes(word))
      .map(({ table }) => table),
  );
  if ((await storedTexts(fx)).some((text) => text.includes(word))) {
    places.add('stored texts, decoded');
  }
  return [...places].sort();
}
