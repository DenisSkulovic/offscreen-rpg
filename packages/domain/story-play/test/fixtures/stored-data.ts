// Generic statements about stored data for the integration cases: whether anything stored
// changed, and where a piece of content is stored. They read every base table through
// `h.rows`; the one exception is the store's text table, whose bytes are compressed or delta
// encoded, so text in it is found by decoding its chains, as the package reads them.
import {
  createTextEncoding,
  type ContentEncoding,
} from '@offscreen/text-versioning';
import type { Harness } from './harness.js';

const textEncoding = createTextEncoding();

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

/**
 * The row count and a content digest of every table: equal snapshots mean nothing stored changed.
 * Recovery's examination time (`story_attempt.recovery_examined_at`, the only column of that name)
 * is left out: it is the pass's own bookkeeping (SP-116).
 */
export async function snapshot(
  h: Harness,
): Promise<Readonly<Record<string, string>>> {
  const result: Record<string, string> = {};
  for (const table of await baseTables(h)) {
    const [row] = await h.rows<{ readonly n: string; readonly digest: string }>(
      `select count(*)::text as n, md5(coalesce(string_agg((to_jsonb(x) - 'recovery_examined_at')::text, '' order by (to_jsonb(x) - 'recovery_examined_at')::text), '')) as digest
         from ${quoted(table)} x`,
    );
    result[`${table.table_schema}.${table.table_name}`] =
      `${row?.n ?? '?'} ${row?.digest ?? '?'}`;
  }
  return result;
}

interface StoredFrame {
  readonly id: string;
  readonly base_id: string | null;
  readonly digest: string;
  readonly encoding: ContentEncoding;
  readonly payload: string;
}

/** Every live text of the store, decoded. */
async function storedTexts(h: Harness): Promise<readonly string[]> {
  const rows = await h.rows<StoredFrame & Record<string, unknown>>(
    `select id::text, base_id::text, digest, encoding, encode(payload, 'hex') as payload
       from stored_text where payload is not null`,
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const texts: string[] = [];
  for (const row of rows) {
    const chain: StoredFrame[] = [];
    for (
      let next: StoredFrame | undefined = row;
      next !== undefined;
      next = next.base_id === null ? undefined : byId.get(next.base_id)
    ) {
      chain.unshift(next);
    }
    texts.push(
      await textEncoding.decodeChain(
        chain.map((frame) => ({
          encoding: frame.encoding,
          payload: Buffer.from(frame.payload, 'hex'),
        })),
        row.digest,
      ),
    );
  }
  return texts;
}

/**
 * For each needle (letters and digits only), the tables holding at least one row whose text contains
 * it. All needles are sought in one reading of each table and of the store's texts.
 */
export async function tablesContainingEach(
  h: Harness,
  needles: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const found = new Map<string, string[]>(
    needles.map((needle) => [needle, []]),
  );
  for (const table of await baseTables(h)) {
    const rows = await h.rows<{ readonly needle: string }>(
      `select distinct needle from ${quoted(table)} x, unnest($1::text[]) needle
        where x::text like '%' || needle || '%'`,
      [needles],
    );
    for (const { needle } of rows) {
      found.get(needle)?.push(`${table.table_schema}.${table.table_name}`);
    }
  }
  const texts = await storedTexts(h);
  for (const [needle, tables] of found) {
    if (texts.some((text) => text.includes(needle))) {
      tables.push('stored_text (decoded)');
    }
  }
  return found;
}

/** The tables holding at least one row whose text contains `needle` (letters and digits only). */
export async function tablesContaining(
  h: Harness,
  needle: string,
): Promise<readonly string[]> {
  return (await tablesContainingEach(h, [needle])).get(needle) ?? [];
}
