// D06 E1 PostgreSQL catalog proof (D6-PGCAT). Pure and offline-testable: no database, driver or file import.
//
// expectedFromMigration(text): derives the expected relations, named constraints (CHECK/UNIQUE/FOREIGN KEY),
//   NOT NULL columns, primary keys, scope foreign keys and the explicit index from the maintained, generated 0028
//   migration. It parses only the bounded generated shapes (CREATE TABLE with column lines and one-line CONSTRAINT
//   lines, ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY, CREATE INDEX ... btree ... WHERE) and FAILS CLOSED on any
//   other statement or line; it is not a SQL parser.
// CATALOG_QUERIES: plain-text catalog reads. Every column is a scalar (text, boolean or ::int); no array is ever
//   projected, because node-pg has no parser for name[] and similar types (the D6-PGFIX defect). Arrays such as
//   conkey/confkey/indkey are unnested WITH ORDINALITY into scalar rows.
// decodeSnapshot(raw): strict decoding of those rows into typed values; a malformed representation throws.
// compareCatalog(expected, snapshot, context): returns every assertion as { label, ok }, never stopping at the first.

export class CatalogProofError extends Error {
  constructor(code) {
    super(code);
    this.name = 'CatalogProofError';
    this.code = code;
  }
}
const fail = (code) => {
  throw new CatalogProofError(code);
};

// ---------------------------------------------------------------------------------------------- migration

const IDENT = /^[a-z][a-z0-9_]*$/;
const identList = (text) => {
  const parts = text
    .split(',')
    .map((p) => /^"([a-z][a-z0-9_]*)"$/.exec(p.trim()));
  if (parts.length === 0 || parts.some((m) => m === null))
    return fail('migration-unsupported-column-list');
  return parts.map((m) => m[1]);
};

/** @param {string} text the generated migration */
export function expectedFromMigration(text) {
  if (typeof text !== 'string' || text.length === 0) fail('migration-empty');
  const statements = text
    .split('--> statement-breakpoint')
    .map((s) => s.trim().replace(/;$/, '').trim())
    .filter((s) => s.length > 0);
  const tables = [];
  const columns = {};
  const named = [];
  const fks = [];
  const indexes = [];
  const pk = {};
  const notNull = [];
  for (const stmt of statements) {
    let m = /^CREATE TABLE "([a-z][a-z0-9_]*)" \(\n([\s\S]*)\n\)$/.exec(stmt);
    if (m) {
      const rel = m[1];
      tables.push(rel);
      columns[rel] = [];
      pk[rel] = [];
      for (const raw of m[2].split('\n')) {
        const line = raw.replace(/,$/, '');
        if (!line.startsWith('\t')) fail('migration-unsupported-line');
        const body = line.slice(1);
        let c = /^CONSTRAINT "([a-z][a-z0-9_]*)" (CHECK|UNIQUE)(.*)$/.exec(
          body,
        );
        if (c) {
          if (c[2] === 'CHECK') {
            if (!c[3].startsWith(' ('))
              fail('migration-unsupported-constraint');
            named.push({ rel, name: c[1], type: 'c' });
          } else {
            const u = /^\((.*)\)$/.exec(c[3]);
            if (!u) fail('migration-unsupported-constraint');
            named.push({ rel, name: c[1], type: 'u', cols: identList(u[1]) });
          }
          continue;
        }
        if (body.startsWith('CONSTRAINT'))
          fail('migration-unsupported-constraint');
        c = /^"([a-z][a-z0-9_]*)" (.+)$/.exec(body);
        if (!c) fail('migration-unsupported-line');
        const def = c[2];
        if (/\b(REFERENCES|GENERATED|CHECK|UNIQUE)\b/.test(def))
          fail('migration-unsupported-column');
        const isNotNull = def.endsWith(' NOT NULL');
        if (!isNotNull && def.includes('NOT NULL'))
          fail('migration-unsupported-column');
        const isPk = def.includes('PRIMARY KEY');
        if (isPk && !isNotNull) fail('migration-unsupported-column');
        columns[rel].push(c[1]);
        if (isPk) pk[rel].push(c[1]);
        else if (isNotNull) notNull.push(`${rel}.${c[1]}`);
      }
      continue;
    }
    m =
      /^ALTER TABLE "([a-z][a-z0-9_]*)" ADD CONSTRAINT "([a-z][a-z0-9_]*)" FOREIGN KEY \(([^)]*)\) REFERENCES "public"\."([a-z][a-z0-9_]*)"\(([^)]*)\) ON DELETE no action ON UPDATE no action$/.exec(
        stmt,
      );
    if (m) {
      fks.push({
        rel: m[1],
        name: m[2],
        cols: identList(m[3]),
        refRel: m[4],
        refCols: identList(m[5]),
      });
      named.push({ rel: m[1], name: m[2], type: 'f' });
      continue;
    }
    m =
      /^CREATE INDEX "([a-z][a-z0-9_]*)" ON "([a-z][a-z0-9_]*)" USING btree \(([^)]*)\) WHERE "([a-z][a-z0-9_]*)"\."([a-z][a-z0-9_]*)" IS NOT NULL$/.exec(
        stmt,
      );
    if (m && m[4] === m[2]) {
      indexes.push({
        name: m[1],
        rel: m[2],
        method: 'btree',
        cols: identList(m[3]),
        predicate: `${m[5]} IS NOT NULL`,
      });
      continue;
    }
    fail('migration-unsupported-statement');
  }
  for (const rel of tables) {
    if (pk[rel].length !== 1) fail('migration-primary-key');
    if (!IDENT.test(rel)) fail('migration-relation');
  }
  const names = named.map((n) => `${n.rel}.${n.name}`);
  if (new Set(names).size !== names.length)
    fail('migration-duplicate-constraint');
  for (const f of fks)
    if (!tables.includes(f.rel) || !tables.includes(f.refRel))
      fail('migration-foreign-key-relation');
  for (const i of indexes)
    if (!tables.includes(i.rel)) fail('migration-index-relation');
  return {
    tables: [...tables].sort(),
    columns,
    named: named.sort((a, b) => (a.rel + a.name < b.rel + b.name ? -1 : 1)),
    pk,
    // PostgreSQL 18 also records a NOT NULL constraint for each primary-key column (47 = 44 plain + 3 key columns)
    notNull: [
      ...notNull,
      ...tables.map((rel) => `${rel}.${pk[rel][0]}`),
    ].sort(),
    fks,
    indexes,
    counts: {
      c: named.filter((n) => n.type === 'c').length,
      u: named.filter((n) => n.type === 'u').length,
      f: fks.length,
      p: tables.length,
      n: notNull.length + tables.length,
    },
  };
}

// ---------------------------------------------------------------------------------------------- queries

const REL = `n.nspname = 'public' AND r.relname LIKE 'story\\_execution%'`;
export const CATALOG_QUERIES = Object.freeze({
  relations: `SELECT r.relname::text AS name FROM pg_class r JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE n.nspname = 'public' AND r.relkind = 'r' AND r.relname LIKE 'story\\_execution%' ORDER BY r.relname`,
  constraints: `SELECT r.relname::text AS rel, c.conname::text AS name, c.contype::text AS type,
    c.convalidated AS validated, c.conenforced AS enforced, c.condeferrable AS deferrable, c.condeferred AS deferred,
    c.confupdtype::text AS fk_update, c.confdeltype::text AS fk_delete, c.confmatchtype::text AS fk_match,
    (SELECT t.relname::text FROM pg_class t WHERE t.oid = c.confrelid) AS ref_rel,
    (SELECT s.nspname::text FROM pg_class t JOIN pg_namespace s ON s.oid = t.relnamespace WHERE t.oid = c.confrelid) AS ref_schema,
    (c.conindid <> 0 AND EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = c.conindid
       AND i.indisvalid AND i.indisready AND i.indisunique)) AS index_ok
    FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE ${REL} ORDER BY r.relname, c.conname`,
  constraintColumns: `SELECT r.relname::text AS rel, c.conname::text AS name, k.ord::int AS ord, a.attname::text AS col
    FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
    CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
    WHERE ${REL} AND c.conkey IS NOT NULL ORDER BY r.relname, c.conname, k.ord`,
  referencedColumns: `SELECT r.relname::text AS rel, c.conname::text AS name, k.ord::int AS ord, a.attname::text AS col
    FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
    CROSS JOIN LATERAL unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
    JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum
    WHERE ${REL} AND c.contype = 'f' ORDER BY r.relname, c.conname, k.ord`,
  attributes: `SELECT r.relname::text AS rel, a.attname::text AS col, a.attnotnull AS notnull
    FROM pg_attribute a JOIN pg_class r ON r.oid = a.attrelid JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE ${REL} AND r.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped ORDER BY r.relname, a.attnum`,
  indexes: `SELECT t.relname::text AS rel, ic.relname::text AS name, am.amname::text AS method,
    i.indisvalid AS valid, i.indisready AS ready, i.indisunique AS "unique", i.indisprimary AS "primary",
    i.indnkeyatts::int AS nkey, coalesce(pg_get_expr(i.indpred, i.indrelid), '') AS predicate,
    EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid AND c.conrelid = i.indrelid
      AND c.contype IN ('p', 'u')) AS constraint_backed
    FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_am am ON am.oid = ic.relam JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname LIKE 'story\\_execution%' ORDER BY t.relname, ic.relname`,
  indexColumns: `SELECT t.relname::text AS rel, ic.relname::text AS name, k.ord::int AS ord, a.attname::text AS col
    FROM pg_index i JOIN pg_class t ON t.oid = i.indrelid JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
    WHERE n.nspname = 'public' AND t.relname LIKE 'story\\_execution%' AND k.ord <= i.indnkeyatts
    ORDER BY t.relname, ic.relname, k.ord`,
  fixtureRelations: `SELECT c.relname::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'fixture\\_%' ORDER BY c.relname`,
  fixtureChecks: `SELECT c.conname::text AS name, c.convalidated AS validated, c.conenforced AS enforced
    FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
    WHERE n.nspname = 'public' AND r.relname = 'fixture_operation' AND c.contype = 'c' ORDER BY c.conname`,
  outbox: `SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = 'outbox'`,
});

// ---------------------------------------------------------------------------------------------- decoding

const SHAPES = Object.freeze({
  relations: { name: 's' },
  constraints: {
    rel: 's',
    name: 's',
    type: 'c1',
    validated: 'b',
    enforced: 'b',
    deferrable: 'b',
    deferred: 'b',
    fk_update: 'c1',
    fk_delete: 'c1',
    fk_match: 'c1',
    ref_rel: 's?',
    ref_schema: 's?',
    index_ok: 'b',
  },
  constraintColumns: { rel: 's', name: 's', ord: 'i', col: 's' },
  referencedColumns: { rel: 's', name: 's', ord: 'i', col: 's' },
  attributes: { rel: 's', col: 's', notnull: 'b' },
  indexes: {
    rel: 's',
    name: 's',
    method: 's',
    valid: 'b',
    ready: 'b',
    unique: 'b',
    primary: 'b',
    nkey: 'i',
    predicate: 'e',
    constraint_backed: 'b',
  },
  indexColumns: { rel: 's', name: 's', ord: 'i', col: 's' },
  fixtureRelations: { name: 's' },
  fixtureChecks: { name: 's', validated: 'b', enforced: 'b' },
  outbox: { n: 'i' },
});
const OK = {
  s: (v) => typeof v === 'string' && v.length > 0 && v.length <= 128,
  's?': (v) =>
    v === null || (typeof v === 'string' && v.length > 0 && v.length <= 128),
  e: (v) => typeof v === 'string' && v.length <= 512,
  c1: (v) => typeof v === 'string' && v.length === 1,
  b: (v) => typeof v === 'boolean',
  i: (v) => Number.isSafeInteger(v) && v >= 0,
};

/** @param {Record<string, unknown[]>} raw rows per query, exactly as the driver returned them */
export function decodeSnapshot(raw) {
  if (raw === null || typeof raw !== 'object') fail('catalog-shape');
  const out = {};
  for (const [key, shape] of Object.entries(SHAPES)) {
    const rows = raw[key];
    if (!Array.isArray(rows) || rows.length > 5000)
      fail(`catalog-shape:${key}`);
    out[key] = rows.map((row) => {
      if (row === null || typeof row !== 'object' || Array.isArray(row))
        fail(`catalog-shape:${key}`);
      const keys = Object.keys(row).sort();
      if (JSON.stringify(keys) !== JSON.stringify(Object.keys(shape).sort()))
        fail(`catalog-shape:${key}`);
      const clean = {};
      for (const [field, kind] of Object.entries(shape)) {
        if (!OK[kind](row[field])) fail(`catalog-shape:${key}.${field}`);
        clean[field] = row[field];
      }
      return clean;
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- comparison

const PRIMARY_KEYS = Object.freeze({
  story_execution: 'operation_id',
  story_execution_delivery: 'delivery_id',
  story_execution_invocation: 'invocation_id',
});
const SCOPE = Object.freeze(['operation_id', 'mission_id', 'run_id']);
const KNOWN_TYPES = new Set(['c', 'u', 'f', 'p', 'n']);
const json = (v) => JSON.stringify(v);
const sameSet = (a, b) => json([...a].sort()) === json([...b].sort());
const normalizePredicate = (p) => p.toLowerCase().replace(/[\s()"]/g, '');

function orderedColumns(rows, rel, name) {
  const mine = rows
    .filter((r) => r.rel === rel && r.name === name)
    .sort((a, b) => a.ord - b.ord);
  return mine.every((r, i) => r.ord === i + 1) ? mine.map((r) => r.col) : null;
}

/**
 * @param expected result of expectedFromMigration
 * @param snap result of decodeSnapshot
 * @param ctx { canonicalRelations: string[], fixtureRelations: string[] }
 */
export function compareCatalog(expected, snap, ctx) {
  const results = [];
  const check = (label, ok) => results.push({ label, ok: ok === true });
  const cons = snap.constraints;
  const byType = (t) => cons.filter((c) => c.type === t);

  check(
    'catalog: relations are exactly the three migration relations and the registry declaration',
    sameSet(
      snap.relations.map((r) => r.name),
      expected.tables,
    ) &&
      sameSet(expected.tables, ctx.canonicalRelations) &&
      expected.tables.length === 3,
  );
  check(
    'catalog: no constraint of an unexpected type (only CHECK, UNIQUE, FOREIGN KEY, PRIMARY KEY, NOT NULL)',
    cons.every((c) => KNOWN_TYPES.has(c.type)),
  );
  check(
    'catalog: named CHECK/UNIQUE/FOREIGN KEY constraints equal the migration by relation, type and name',
    json(
      cons
        .filter((c) => ['c', 'u', 'f'].includes(c.type))
        .map((c) => `${c.rel}.${c.name}:${c.type}`)
        .sort(),
    ) ===
      json(expected.named.map((n) => `${n.rel}.${n.name}:${n.type}`).sort()),
  );
  check(
    'catalog: constraint counts per type equal the migration (CHECK, UNIQUE, FOREIGN KEY, PRIMARY KEY, NOT NULL)',
    ['c', 'u', 'f', 'p', 'n'].every(
      (t) => byType(t).length === expected.counts[t],
    ),
  );
  check(
    'catalog: UNIQUE constraints cover the migration columns in order',
    expected.named
      .filter((n) => n.type === 'u')
      .every(
        (n) =>
          json(orderedColumns(snap.constraintColumns, n.rel, n.name)) ===
          json(n.cols),
      ),
  );
  check(
    'catalog: exactly one primary key per relation, on operation_id, delivery_id and invocation_id respectively',
    expected.tables.every((rel) => {
      const mine = byType('p').filter((c) => c.rel === rel);
      return (
        mine.length === 1 &&
        json(orderedColumns(snap.constraintColumns, rel, mine[0].name)) ===
          json([PRIMARY_KEYS[rel]]) &&
        json(expected.pk[rel]) === json([PRIMARY_KEYS[rel]]) &&
        mine[0].index_ok === true
      );
    }),
  );
  const nColumns = byType('n').map((c) => {
    const cols = snap.constraintColumns.filter(
      (k) => k.rel === c.rel && k.name === c.name,
    );
    return cols.length === 1 && cols[0].ord === 1
      ? `${c.rel}.${cols[0].col}`
      : null;
  });
  check(
    'catalog: NOT NULL constraints name exactly the migration table-columns, no missing, extra or crossed column',
    !nColumns.includes(null) &&
      new Set(nColumns).size === nColumns.length &&
      sameSet(nColumns, expected.notNull),
  );
  const required = new Set(expected.notNull);
  check(
    'catalog: actual attnotnull holds on exactly the NOT NULL columns (primary-key columns included)',
    snap.attributes.length === Object.values(expected.columns).flat().length &&
      snap.attributes.every(
        (a) => a.notnull === required.has(`${a.rel}.${a.col}`),
      ) &&
      [...required].every((k) =>
        snap.attributes.some((a) => `${a.rel}.${a.col}` === k && a.notnull),
      ),
  );
  check(
    'catalog: every constraint is validated and enforced',
    cons.length > 0 &&
      cons.every((c) => c.validated === true && c.enforced === true),
  );
  const fks = byType('f');
  check(
    'catalog: exactly the two scope foreign keys, structurally exact (columns, target, NO ACTION, not deferrable)',
    expected.fks.length === 2 &&
      fks.length === 2 &&
      expected.fks.every((e) => {
        const a = fks.find((c) => c.rel === e.rel && c.name === e.name);
        return (
          a !== undefined &&
          json(e.cols) === json(SCOPE) &&
          json(e.refCols) === json(SCOPE) &&
          e.refRel === 'story_execution' &&
          json(orderedColumns(snap.constraintColumns, e.rel, e.name)) ===
            json(e.cols) &&
          json(orderedColumns(snap.referencedColumns, e.rel, e.name)) ===
            json(e.refCols) &&
          a.ref_schema === 'public' &&
          a.ref_rel === 'story_execution' &&
          a.fk_delete === 'a' &&
          a.fk_update === 'a' &&
          a.fk_match === 's' &&
          a.deferrable === false &&
          a.deferred === false
        );
      }),
  );
  check(
    'catalog: no foreign key leaves the story_execution relation set',
    fks.every(
      (c) =>
        c.ref_schema === 'public' && expected.tables.includes(c.ref_rel ?? ''),
    ),
  );
  const backed = snap.indexes.filter((i) => i.constraint_backed);
  const explicit = snap.indexes.filter((i) => !i.constraint_backed);
  check(
    'catalog: primary-key and unique indexes are identified by constraint, valid, and match the constraint count',
    backed.length === byType('p').length + byType('u').length &&
      backed.every((i) => i.valid && i.ready && i.unique) &&
      [...byType('p'), ...byType('u')].every((c) => c.index_ok === true),
  );
  const want = expected.indexes;
  check(
    'catalog: the only explicit index is story_execution_due (btree on due_at, operation_id WHERE due_at IS NOT NULL)',
    want.length === 1 &&
      explicit.length === 1 &&
      explicit.every((i) => {
        const e = want[0];
        return (
          i.rel === e.rel &&
          i.name === e.name &&
          e.name === 'story_execution_due' &&
          e.rel === 'story_execution' &&
          i.method === 'btree' &&
          i.valid &&
          i.ready &&
          !i.unique &&
          !i.primary &&
          i.nkey === 2 &&
          json(orderedColumns(snap.indexColumns, i.rel, i.name)) ===
            json(['due_at', 'operation_id']) &&
          json(e.cols) === json(['due_at', 'operation_id']) &&
          normalizePredicate(i.predicate) === normalizePredicate(e.predicate)
        );
      }),
  );
  const fixtureNames = snap.fixtureRelations.map((r) => r.name);
  check(
    'catalog: fixture relations are the declared set, distinct from the D06 relations',
    sameSet(fixtureNames, ctx.fixtureRelations) &&
      fixtureNames.every((n) => !ctx.canonicalRelations.includes(n)),
  );
  const fx = new Map(snap.fixtureChecks.map((c) => [c.name, c]));
  check(
    'catalog: fixture status checks present, validated and enforced (evidence pair, phase, publication pair)',
    [
      'fixture_operation_evidence_pair_ck',
      'fixture_operation_evidence_phase_ck',
      'fixture_operation_publication_pair_ck',
    ].every(
      (n) => fx.get(n)?.validated === true && fx.get(n)?.enforced === true,
    ),
  );
  check(
    'catalog: managed outbox table present',
    snap.outbox.length === 1 && snap.outbox[0].n === 1,
  );
  return results;
}
