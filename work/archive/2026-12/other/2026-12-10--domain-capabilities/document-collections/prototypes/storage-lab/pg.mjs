// STOR-INV-1 native PostgreSQL 18.7 measurement. Each variant loads one history into fresh tables and
// reports heap, TOAST, index and WAL bytes. Usage: node pg.mjs <historyDir> <variant> [maxRevisions]
// Variants:
//   constructed  document_body (default pglz) + pg_trgm GIN + document_search_chunk tsvector GIN (as migration 0003)
//   lz4-plain    full bodies, COMPRESSION lz4, no search index (story_play_content shape)
//   chain-bytea  revlog-style zstd chained deltas (chain <= 32, bytes <= 2x snapshot) in bytea STORAGE EXTERNAL
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';

// Proposed STOR-INV-1 chain policy. The same definition is copied into strategies.mjs, pg.mjs and pgread.mjs.
const MAX_DEPTH = 32,
  MAX_RECON = 128 * 1024 * 1024,
  DELTA2TEXT = 2,
  MAX_DEPENDENTS = 16;
function chooseDelta(rec, p, len, encodeDelta) {
  // rec[p]: { depth, chainBytes, dependents, erased }; returns delta payload or null (snapshot)
  if (p === null || p === undefined) return null;
  const b = rec[p];
  if (!b || b.erased || b.dependents >= MAX_DEPENDENTS) return null;
  if (b.depth + 1 > MAX_DEPTH || (b.depth + 2) * len > MAX_RECON) return null;
  const d = encodeDelta();
  if (b.chainBytes + d.length > DELTA2TEXT * len) return null;
  return d;
}

const require = createRequire(process.env.PG_RESOLVE_FROM); // a package.json path whose node_modules contains pg
//;
const pg = require('pg');

const [dir, variant, maxArg] = process.argv.slice(2);
const manifest = JSON.parse(
  readFileSync(join(dir, 'manifest.json'), 'utf8'),
).slice(0, maxArg ? Number(maxArg) : undefined);
const N = manifest.length;
const text = (i) =>
  readFileSync(join(dir, `${String(i).padStart(6, '0')}.txt`), 'utf8');

// Verbatim logic of document-collections src/bodies.ts chunkBounds/chunkTexts (types removed).
const CHUNK_MAX_CP = 4096;
const LF = 10;
const ws = (cp) =>
  cp === 32 ||
  (cp >= 9 && cp <= 13) ||
  cp === 0xa0 ||
  cp === 0x1680 ||
  (cp >= 0x2000 && cp <= 0x200a) ||
  cp === 0x2028 ||
  cp === 0x2029 ||
  cp === 0x202f ||
  cp === 0x205f ||
  cp === 0x3000 ||
  cp === 0xfeff;
function chunkBounds(t) {
  const cps = [];
  for (const ch of t) cps.push(ch.codePointAt(0) ?? 0);
  const total = cps.length;
  const out = [];
  let start = 0;
  while (start < total) {
    const limit = Math.min(start + CHUNK_MAX_CP, total);
    let end = limit;
    if (limit !== total) {
      let lineEnd = 0,
        spaceEnd = 0,
        found = 0;
      for (let i = limit - 1; i >= start; i--) {
        const cp = cps[i];
        if (cp === LF) {
          if (i + 1 < limit && cps[i + 1] === LF) {
            found = i + 2;
            break;
          }
          if (!lineEnd) lineEnd = i + 1;
        } else if (!spaceEnd && ws(cp)) spaceEnd = i + 1;
      }
      end = found || lineEnd || spaceEnd || limit;
    }
    out.push({ startCp: start, endCp: end });
    start = end;
  }
  return out;
}
function chunkTexts(t, bounds) {
  const out = [];
  let unit = 0;
  for (const b of bounds) {
    const from = unit;
    for (let r = b.endCp - b.startCp; r > 0; r--)
      unit += (t.codePointAt(unit) ?? 0) > 0xffff ? 2 : 1;
    out.push(t.slice(from, unit));
  }
  return out;
}

const db = new pg.Client({ connectionString: process.env.LAB_DATABASE_URL });
await db.connect();
await db.query('create extension if not exists pg_trgm');
await db.query(
  'drop table if exists document_search_chunk, document_body, lz4_body, chain_body cascade',
);
await db.query('checkpoint');

if (variant === 'constructed') {
  await db.query(
    `create table document_body (sha256 text primary key check (sha256 ~ '^[0-9a-f]{64}$'), text text not null, utf8_bytes integer not null check (utf8_bytes between 0 and 8388608 and utf8_bytes = octet_length(text)))`,
  );
  await db.query(
    `create table document_search_chunk (body_sha256 text not null references document_body(sha256), chunk_ordinal integer not null, start_cp integer not null, end_cp integer not null, tsv tsvector not null, primary key (body_sha256, chunk_ordinal))`,
  );
  await db.query(
    `create index document_body_text_trgm_idx on document_body using gin (text gin_trgm_ops)`,
  );
  await db.query(
    `create index document_search_chunk_tsv_idx on document_search_chunk using gin (tsv)`,
  );
} else if (variant === 'lz4-plain') {
  await db.query(
    `create table lz4_body (story_id uuid not null, digest text not null, body text compression lz4, byte_length integer not null, primary key (story_id, digest))`,
  );
} else if (variant === 'chain-bytea') {
  await db.query(
    `create table chain_body (scope_id uuid not null, digest text not null check (digest ~ '^[0-9a-f]{64}$'), encoding smallint not null, base_digest text, depth integer not null, chain_bytes integer not null, byte_length integer not null, erased_at timestamptz, payload bytea, primary key (scope_id, digest), foreign key (scope_id, base_digest) references chain_body (scope_id, digest) on delete restrict)`,
  );
  await db.query(
    `create index chain_body_base_idx on chain_body (scope_id, base_digest) where base_digest is not null`,
  );
  await db.query(
    `alter table chain_body alter column payload set storage external`,
  );
}

const lsn = async () =>
  (await db.query('select pg_current_wal_lsn() l')).rows[0].l;
const walSince = async (from) =>
  Number(
    (
      await db.query('select pg_wal_lsn_diff(pg_current_wal_lsn(), $1) d', [
        from,
      ])
    ).rows[0].d,
  );
const startLsn = await lsn();
const t0 = performance.now();
const C = zlib.constants;
const prevTexts = [];
const rec = [];
const sha_ = [];
const SCOPE = '00000000-0000-4000-8000-000000000001';
let logical = 0;
const perWriteMs = [];
for (let i = 0; i < N; i++) {
  const t = text(i);
  const buf = Buffer.from(t);
  logical += buf.length;
  const sha = createHash('sha256').update(buf).digest('hex');
  const a = performance.now();
  await db.query('begin');
  if (variant === 'constructed') {
    const r = await db.query(
      'insert into document_body (sha256, text, utf8_bytes) values ($1,$2,$3) on conflict do nothing returning sha256',
      [sha, t, buf.length],
    );
    if (r.rowCount) {
      const bounds = chunkBounds(t);
      const texts = chunkTexts(t, bounds);
      for (let f = 0; f < bounds.length; f += 128) {
        const rows = bounds.slice(f, f + 128);
        await db.query(
          `insert into document_search_chunk (body_sha256, chunk_ordinal, start_cp, end_cp, tsv)
          select $1, c.o, c.s, c.e, to_tsvector('simple', c.t) from unnest($2::int[], $3::int[], $4::int[], $5::text[]) as c(o, s, e, t)`,
          [
            sha,
            rows.map((_, k) => f + k),
            rows.map((b) => b.startCp),
            rows.map((b) => b.endCp),
            texts.slice(f, f + 128),
          ],
        );
      }
    }
  } else if (variant === 'lz4-plain') {
    await db.query(
      'insert into lz4_body values ($1,$2,$3,$4) on conflict do nothing',
      ['00000000-0000-4000-8000-000000000001', sha, t, buf.length],
    );
  } else {
    const p = manifest[i].parent;
    const WL = 24;
    const z = (b, dict) =>
      zlib.zstdCompressSync(b, {
        params: dict
          ? {
              [C.ZSTD_c_compressionLevel]: 9,
              [C.ZSTD_c_windowLog]: Math.max(
                17,
                Math.ceil(Math.log2(dict.length + b.length + 1)),
              ),
            }
          : { [C.ZSTD_c_compressionLevel]: 3, [C.ZSTD_c_windowLog]: WL },
        ...(dict ? { dictionary: dict } : {}),
      });
    const d = chooseDelta(rec, p, buf.length, () => z(buf, prevTexts[p]));
    let r = null;
    if (d) {
      const full = d.length * 4 >= buf.length ? z(buf) : null;
      if (!full || d.length < full.length)
        r = {
          encoding: 1,
          payload: d,
          depth: rec[p].depth + 1,
          chainBytes: rec[p].chainBytes + d.length,
          base: sha_[p],
        };
      else
        r = { encoding: 0, payload: full, depth: 0, chainBytes: 0, base: null };
    }
    if (!r)
      r = { encoding: 0, payload: z(buf), depth: 0, chainBytes: 0, base: null };
    if (r.encoding === 1) {
      // proposed write path: lock the base, require it live, count dependents under the lock
      const b = await db.query(
        'select erased_at from chain_body where scope_id = $1 and digest = $2 for no key update',
        [SCOPE, r.base],
      );
      const deps = await db.query(
        'select count(*)::int n from chain_body where scope_id = $1 and base_digest = $2',
        [SCOPE, r.base],
      );
      if (
        !b.rowCount ||
        b.rows[0].erased_at ||
        deps.rows[0].n >= MAX_DEPENDENTS
      )
        r = {
          encoding: 0,
          payload: z(buf),
          depth: 0,
          chainBytes: 0,
          base: null,
        };
    }
    r.dependents = 0;
    if (r.encoding === 1) rec[p].dependents++;
    rec.push(r);
    prevTexts[i] = buf;
    sha_[i] = sha;
    await db.query(
      'insert into chain_body (scope_id, digest, encoding, base_digest, depth, chain_bytes, byte_length, payload) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing',
      [
        SCOPE,
        sha,
        r.encoding,
        r.base,
        r.depth,
        r.chainBytes,
        buf.length,
        r.payload,
      ],
    );
  }
  await db.query('commit');
  perWriteMs.push(performance.now() - a);
}
const loadMs = performance.now() - t0;
const wal = await walSince(startLsn);
await db.query('vacuum analyze');
const tables = {
  constructed: ['document_body', 'document_search_chunk'],
  'lz4-plain': ['lz4_body'],
  'chain-bytea': ['chain_body'],
}[variant];
const sizes = {};
for (const tb of tables) {
  const r = (
    await db.query(
      `select pg_relation_size(oid) heap, coalesce(pg_total_relation_size(nullif(reltoastrelid,0)),0) toast, pg_indexes_size(oid) idx from pg_class where relname = $1::text`,
      [tb],
    )
  ).rows[0];
  sizes[tb] = {
    heap: Number(r.heap),
    toast: Number(r.toast),
    indexes: Number(r.idx),
  };
}
const idxDetail = (
  await db.query(
    `select indexrelname n, pg_relation_size(indexrelid) s from pg_stat_user_indexes`,
  )
).rows.map((r) => [r.n, Number(r.s)]);
const total = Object.values(sizes).reduce(
  (a, s) => a + s.heap + s.toast + s.indexes,
  0,
);
perWriteMs.sort((x, y) => x - y);
console.log(
  JSON.stringify({
    history: dir.split('/').pop(),
    variant,
    revisions: N,
    logicalBytes: logical,
    totalBytes: total,
    ratio: +(logical / total).toFixed(2),
    walBytes: wal,
    walPerLogical: +(wal / logical).toFixed(2),
    loadSeconds: +(loadMs / 1000).toFixed(1),
    writeMsP50: +perWriteMs[Math.floor(N / 2)].toFixed(1),
    writeMsP95: +perWriteMs[Math.floor(N * 0.95)].toFixed(1),
    sizes,
    indexes: Object.fromEntries(idxDetail),
  }),
);
await db.end();
