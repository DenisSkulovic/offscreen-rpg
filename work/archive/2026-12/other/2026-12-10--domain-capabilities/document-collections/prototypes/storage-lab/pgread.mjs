// STOR-INV-1 native read path: one recursive-CTE round trip fetches a revision's delta chain, the
// application decodes it. Compares with full lz4 body reads. Run after `pg.mjs <h> lz4-plain` and
// `pg.mjs <h> chain-bytea` loaded the same history into separate databases is not possible (pg.mjs drops),
// so this script loads both tables itself. Usage: node pgread.mjs <historyDir>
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

const [dir] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const N = manifest.length;
const texts = manifest.map((m) =>
  readFileSync(join(dir, `${String(m.rev).padStart(6, '0')}.txt`)),
);
const sha = texts.map((t) => createHash('sha256').update(t).digest('hex'));
const C = zlib.constants;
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
const unz = (b, dict) =>
  zlib.zstdDecompressSync(b, {
    params: { [C.ZSTD_d_windowLogMax]: 27 },
    ...(dict ? { dictionary: dict } : {}),
  });

const SCOPE = '00000000-0000-4000-8000-000000000001';
const pool = new pg.Pool({
  connectionString: process.env.LAB_DATABASE_URL,
  max: 8,
});
await pool.query('drop table if exists rd_full, rd_chain');
await pool.query(
  'create table rd_full (digest text primary key, body text compression lz4 not null)',
);
await pool.query(
  'create table rd_chain (scope_id uuid not null, digest text not null, base_digest text, depth int not null, payload bytea not null, primary key (scope_id, digest), foreign key (scope_id, base_digest) references rd_chain (scope_id, digest))',
);
await pool.query('create index on rd_chain (scope_id, base_digest)');
await pool.query(
  'alter table rd_chain alter column payload set storage external',
);
const rec = [];
for (let i = 0; i < N; i++) {
  await pool.query(
    'insert into rd_full values ($1,$2) on conflict do nothing',
    [sha[i], texts[i].toString('utf8')],
  );
  const p = manifest[i].parent;
  let r;
  const d = chooseDelta(rec, p, texts[i].length, () => z(texts[i], texts[p]));
  if (d) {
    r = {
      payload: d,
      depth: rec[p].depth + 1,
      chainBytes: rec[p].chainBytes + d.length,
      baseDigest: sha[p],
      dependents: 0,
    };
    rec[p].dependents++;
  } else
    r = {
      payload: z(texts[i]),
      depth: 0,
      chainBytes: 0,
      baseDigest: null,
      dependents: 0,
    };
  rec.push(r);
  await pool.query(
    'insert into rd_chain values ($1,$2,$3,$4,$5) on conflict do nothing',
    [SCOPE, sha[i], r.baseDigest, r.depth, r.payload],
  );
}
await pool.query('vacuum analyze rd_full, rd_chain');

const readFull = async (i) =>
  (await pool.query('select body from rd_full where digest=$1', [sha[i]]))
    .rows[0].body;
const readChain = async (i) => {
  const rows = (
    await pool.query(
      `with recursive c(digest, base_digest, depth, payload) as (
      select digest, base_digest, depth, payload from rd_chain where scope_id = $2 and digest = $1
      union all select r.digest, r.base_digest, r.depth, r.payload from rd_chain r join c on r.scope_id = $2 and r.digest = c.base_digest)
    select payload from c order by depth`,
      [sha[i], SCOPE],
    )
  ).rows;
  let buf = unz(rows[0].payload);
  for (let k = 1; k < rows.length; k++) buf = unz(rows[k].payload, buf);
  return buf;
};
let s = 11;
const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const sample = Array.from({ length: 200 }, () => Math.floor(rnd() * N));
const stats = (arr) => {
  const a = [...arr].sort((x, y) => x - y);
  return {
    p50: +a[Math.floor(a.length / 2)].toFixed(2),
    p95: +a[Math.floor(a.length * 0.95)].toFixed(2),
    max: +a.at(-1).toFixed(2),
  };
};
const seq = async (fn) => {
  const t = [];
  for (const i of sample) {
    const a = performance.now();
    const v = await fn(i);
    t.push(performance.now() - a);
    if (Buffer.compare(Buffer.from(v), texts[i]))
      throw new Error('mismatch ' + i);
  }
  return stats(t);
};
const conc = async (fn) => {
  const a = performance.now();
  const t = [];
  await Promise.all(
    Array.from({ length: 8 }, async (_, w) => {
      for (let k = w; k < sample.length; k += 8) {
        const b = performance.now();
        await fn(sample[k]);
        t.push(performance.now() - b);
      }
    }),
  );
  return {
    ...stats(t),
    throughputPerSec: Math.round(
      sample.length / ((performance.now() - a) / 1000),
    ),
  };
};
const out = {
  history: dir.split('/').pop(),
  revisions: N,
  full: { seq: await seq(readFull), conc8: await conc(readFull) },
  chain: {
    seq: await seq(readChain),
    conc8: await conc(readChain),
    maxDepth: Math.max(...rec.map((r) => r.depth)),
  },
  sizes: Object.fromEntries(
    (
      await pool.query(
        `select relname, pg_total_relation_size(oid) s from pg_class where relname in ('rd_full','rd_chain')`,
      )
    ).rows.map((r) => [r.relname, Number(r.s)]),
  ),
};
console.log(JSON.stringify(out));
await pool.query('drop table rd_full, rd_chain');
await pool.end();
