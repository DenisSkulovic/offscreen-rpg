/**
 * LIB-E1-12 R12-09: exact production catalog expectation derived from the committed migrations
 * (packages/foundation/db/migrations 0025 + 0026), a pure parser (offline-testable), and a pure comparator
 * against rows read from the real PostgreSQL catalog. No expected value is hand-typed: every name,
 * column list, FK target, check literal, index and collation comes from the migration SQL text.
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type ExpectedConstraint = Readonly<{ name: string; table: string; type: 'p' | 'u' | 'f' | 'c'; columns: readonly string[]; refTable?: string; refColumns?: readonly string[]; literals?: readonly string[] }>;
export type ExpectedIndex = Readonly<{ name: string; table: string; unique: boolean; columns: readonly string[]; partial: boolean }>;
export type ExpectedCatalog = Readonly<{
  tables: readonly string[];
  constraints: readonly ExpectedConstraint[];
  indexes: readonly ExpectedIndex[];
  /** "table.column" for every column declared COLLATE "C". */
  cCollated: readonly string[];
}>;

const MIGRATIONS = ['0025_small_wolfpack.sql', '0026_library_revision_id_sha256.sql'] as const;
const list = (s: string): string[] => [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1] as string);
const literals = (s: string): string[] => [...s.matchAll(/'([^']*)'/g)].map((m) => m[1] as string);

export function parseMigrationCatalog(sqlTexts: readonly string[]): ExpectedCatalog {
  const tables: string[] = []; const constraints: ExpectedConstraint[] = []; const indexes: ExpectedIndex[] = []; const cCollated: string[] = [];
  const addConstraint = (table: string, body: string, name: string): void => {
    const pk = /^PRIMARY KEY\s*\(([^)]*)\)/.exec(body);
    const uq = /^UNIQUE\s*\(([^)]*)\)/.exec(body);
    const fk = /^FOREIGN KEY\s*\(([^)]*)\)\s*REFERENCES\s*"public"\."([^"]+)"\s*\(([^)]*)\)/.exec(body);
    if (pk) constraints.push({ name, table, type: 'p', columns: list(pk[1] as string) });
    else if (uq) constraints.push({ name, table, type: 'u', columns: list(uq[1] as string) });
    else if (fk) constraints.push({ name, table, type: 'f', columns: list(fk[1] as string), refTable: fk[2] as string, refColumns: list(fk[3] as string) });
    else if (/^CHECK/.test(body)) constraints.push({ name, table, type: 'c', columns: [], literals: literals(body) });
    else throw new Error(`catalog-parse:unknown-constraint:${name}`);
  };
  for (const text of sqlTexts) {
    for (const raw of text.split('--> statement-breakpoint')) {
      const st = raw.trim().replace(/;$/, '');
      const ct = /^CREATE TABLE "([^"]+)" \(([\s\S]*)\)$/.exec(st);
      if (ct) {
        const table = ct[1] as string; tables.push(table);
        for (const line0 of (ct[2] as string).split('\n')) {
          const line = line0.trim().replace(/,$/, '');
          if (line === '') continue;
          const cons = /^CONSTRAINT "([^"]+)" (.*)$/.exec(line);
          if (cons) { addConstraint(table, cons[2] as string, cons[1] as string); continue; }
          const col = /^"([^"]+)" /.exec(line);
          if (col === null) throw new Error(`catalog-parse:column:${line}`);
          if (/COLLATE "C"/.test(line)) cCollated.push(`${table}.${col[1]}`);
          if (/PRIMARY KEY/.test(line)) constraints.push({ name: `${table}_pkey`, table, type: 'p', columns: [col[1] as string] });
        }
        continue;
      }
      const ac = /^ALTER TABLE "([^"]+)" ADD CONSTRAINT "([^"]+)" ([\s\S]*)$/.exec(st);
      if (ac) { addConstraint(ac[1] as string, ac[3] as string, ac[2] as string); continue; }
      const ix = /^CREATE (UNIQUE )?INDEX "([^"]+)" ON "([^"]+)" USING btree \(([^)]*)\)( WHERE [\s\S]*)?$/.exec(st);
      if (ix) { indexes.push({ name: ix[2] as string, table: ix[3] as string, unique: ix[1] !== undefined, columns: list(ix[4] as string), partial: ix[5] !== undefined }); continue; }
      if (/^ALTER TABLE "[^"]+" ALTER COLUMN "[^"]+" SET DATA TYPE/.test(st) || st === '') continue;
      throw new Error(`catalog-parse:unhandled:${st.slice(0, 60)}`);
    }
  }
  return { tables, constraints, indexes, cCollated };
}

/** Walks up from this module to the repository's packages/foundation/db/migrations; undefined => the caller must HOLD. */
export function readMigrationSql(): readonly string[] | undefined {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    const cand = join(dir, 'packages', 'db', 'migrations');
    const sibling = join(dir, 'db', 'migrations');
    for (const c of [cand, sibling]) if (MIGRATIONS.every((f) => existsSync(join(c, f)))) return MIGRATIONS.map((f) => readFileSync(join(c, f), 'utf8'));
    dir = dirname(dir);
  }
  return undefined;
}

/** Rows as read from pg_catalog by the executor. */
export type ActualConstraint = Readonly<{ name: string; table: string; type: string; columns: readonly string[]; refTable: string | null; refColumns: readonly string[]; def: string }>;
export type ActualIndex = Readonly<{ name: string; table: string; unique: boolean; columns: readonly string[]; partial: boolean }>;
export type ActualCatalog = Readonly<{
  tables: readonly string[]; constraints: readonly ActualConstraint[]; indexes: readonly ActualIndex[];
  /** "table.column" => collation name */
  collations: Readonly<Record<string, string>>;
}>;

export type CatalogVerdict = Readonly<{
  tableSetExact: boolean; constraintSetExact: boolean; foreignKeyTargetsExact: boolean; checkLiteralsExact: boolean;
  keyColumnsExact: boolean; collationExact: boolean; retainedIndexSetExact: boolean; crossFkCount: number;
}>;
const sj = (v: unknown): string => JSON.stringify(v);

export function compareCatalog(exp: ExpectedCatalog, act: ActualCatalog): CatalogVerdict {
  const byName = (xs: readonly { name: string }[]): string[] => xs.map((x) => x.name).sort();
  const actCons = new Map(act.constraints.map((c) => [c.name, c] as const));
  const expLib = new Set(exp.tables);
  let fkOk = true; let litOk = true; let colOk = true;
  for (const e of exp.constraints) {
    const a = actCons.get(e.name);
    if (a === undefined || a.table !== e.table || a.type !== e.type) { fkOk = false; litOk = false; colOk = false; continue; }
    if (e.type === 'f' && (a.refTable !== e.refTable || sj(a.refColumns) !== sj(e.refColumns))) fkOk = false;
    if (e.type !== 'c' && sj(a.columns) !== sj(e.columns)) colOk = false;
    if (e.type === 'c' && !(e.literals ?? []).every((l) => a.def.includes(`'${l}'`))) litOk = false;
  }
  const expIdx = new Map(exp.indexes.map((i) => [i.name, i] as const));
  const actIdx = act.indexes.filter((i) => !actCons.has(i.name));
  const idxOk = sj(actIdx.map((i) => i.name).sort()) === sj([...expIdx.keys()].sort())
    && actIdx.every((i) => { const e = expIdx.get(i.name); return e !== undefined && e.table === i.table && e.unique === i.unique && e.partial === i.partial && sj(e.columns) === sj(i.columns); });
  const wantC = [...exp.cCollated].sort();
  const haveC = Object.entries(act.collations).filter(([, v]) => v === 'C').map(([k]) => k).sort();
  const cross = act.constraints.filter((c) => c.type === 'f' && c.refTable !== null && (expLib.has(c.table) !== expLib.has(c.refTable))).length;
  return {
    tableSetExact: sj([...act.tables].sort()) === sj([...exp.tables].sort()),
    constraintSetExact: sj(byName(act.constraints)) === sj(byName(exp.constraints)),
    foreignKeyTargetsExact: fkOk, checkLiteralsExact: litOk, keyColumnsExact: colOk,
    collationExact: sj(wantC) === sj(haveC) && wantC.every((k) => act.collations[k] === 'C'),
    retainedIndexSetExact: idxOk, crossFkCount: cross,
  };
}

/** A resource snapshot is accepted only when every table byte value came from pg_total_relation_size and WAL from the LSN; nothing synthetic. */
export type ResourceSnapshot = Readonly<{ source: 'pg_total_relation_size+pg_current_wal_lsn'; tableBytes: Readonly<Record<string, string>>; walLsnBytes: string }>;
export function validateResourceSnapshot(s: unknown, tables: readonly string[]): boolean {
  const r = s as Partial<ResourceSnapshot> | undefined;
  if (r === undefined || r === null || r.source !== 'pg_total_relation_size+pg_current_wal_lsn') return false;
  if (typeof r.walLsnBytes !== 'string' || !/^[0-9]+$/.test(r.walLsnBytes)) return false;
  const tb = r.tableBytes;
  if (tb === undefined || tb === null) return false;
  if (sj(Object.keys(tb).sort()) !== sj([...tables].sort())) return false;
  // an empty relation still occupies at least its (positive) heap/index/toast pages; zero or non-string means not observed
  return Object.values(tb).every((v) => typeof v === 'string' && /^[0-9]+$/.test(v) && BigInt(v) > 0n);
}

export type CatalogSql = Readonly<{ query: (text: string, values?: readonly unknown[]) => Promise<{ rows: readonly Record<string, unknown>[] }> }>;
export async function readActualCatalog(c: CatalogSql, tables: readonly string[]): Promise<ActualCatalog> {
  const names = (await c.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' AND table_name LIKE 'library\\_%'`)).rows.map((r) => String(r.table_name));
  const cons = await c.query(`SELECT c.conname, f.relname AS tbl, c.contype::text AS typ, t.relname AS rtbl, pg_get_constraintdef(c.oid) AS def,
      COALESCE((SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(n, ord) JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n), '{}') AS cols,
      COALESCE((SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(n, ord) JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.n), '{}') AS rcols
    FROM pg_constraint c JOIN pg_class f ON f.oid = c.conrelid JOIN pg_namespace ns ON ns.oid = f.relnamespace AND ns.nspname = current_schema()
    LEFT JOIN pg_class t ON t.oid = c.confrelid WHERE c.contype IN ('p','u','f','c') AND f.relname = ANY($1::text[]) ORDER BY c.conname`, [tables]);
  const idx = await c.query(`SELECT i.relname AS name, t.relname AS tbl, x.indisunique AS uq, (x.indpred IS NOT NULL) AS partial,
      (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(x.indkey::int2[]) WITH ORDINALITY k(n, ord) JOIN pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.n) AS cols
    FROM pg_index x JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_class t ON t.oid = x.indrelid JOIN pg_namespace ns ON ns.oid = t.relnamespace AND ns.nspname = current_schema()
    WHERE t.relname = ANY($1::text[]) ORDER BY i.relname`, [tables]);
  const col = await c.query(`SELECT cl.relname AS tbl, a.attname AS col, co.collname AS coll FROM pg_attribute a JOIN pg_class cl ON cl.oid = a.attrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace AND ns.nspname = current_schema() JOIN pg_collation co ON co.oid = a.attcollation
    WHERE cl.relname = ANY($1::text[]) AND a.attnum > 0 AND NOT a.attisdropped AND a.attcollation <> 0`, [tables]);
  const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.replace(/^\{|\}$/g, '').split(',').filter((s) => s !== '') : []);
  return {
    tables: names,
    constraints: cons.rows.map((r) => ({ name: String(r.conname), table: String(r.tbl), type: String(r.typ), columns: arr(r.cols), refTable: r.rtbl === null ? null : String(r.rtbl), refColumns: arr(r.rcols), def: String(r.def) })),
    indexes: idx.rows.map((r) => ({ name: String(r.name), table: String(r.tbl), unique: r.uq === true, columns: arr(r.cols), partial: r.partial === true })),
    collations: Object.fromEntries(col.rows.map((r) => [`${String(r.tbl)}.${String(r.col)}`, String(r.coll)])),
  };
}

export async function readResourceSnapshot(c: CatalogSql, tables: readonly string[]): Promise<ResourceSnapshot> {
  const sizes = await c.query(`SELECT relname, pg_total_relation_size(oid)::text AS b FROM pg_class WHERE relkind = 'r' AND relnamespace = current_schema()::regnamespace AND relname = ANY($1::text[])`, [tables]);
  const wal = await c.query(`SELECT pg_wal_lsn_diff(pg_current_wal_lsn(), '0/0')::numeric(40,0)::text AS b`);
  return { source: 'pg_total_relation_size+pg_current_wal_lsn', tableBytes: Object.fromEntries(sizes.rows.map((r) => [String(r.relname), String(r.b)])), walLsnBytes: String(wal.rows[0]?.b) };
}
