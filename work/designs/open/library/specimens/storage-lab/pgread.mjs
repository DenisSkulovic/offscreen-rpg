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
const require = createRequire(process.env.PG_RESOLVE_FROM); // a package.json path whose node_modules contains pg
const pg = require('pg');

const [dir] = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const N = manifest.length;
const texts = manifest.map((m) => readFileSync(join(dir, `${String(m.rev).padStart(6, '0')}.txt`)));
const sha = texts.map((t) => createHash('sha256').update(t).digest('hex'));
const C = zlib.constants; const WL = 24;
const z = (b, dict) => zlib.zstdCompressSync(b, { params: dict ? { [C.ZSTD_c_compressionLevel]: 9, [C.ZSTD_c_windowLog]: Math.max(17, Math.ceil(Math.log2(dict.length + b.length + 1))) } : { [C.ZSTD_c_compressionLevel]: 3, [C.ZSTD_c_windowLog]: WL }, ...(dict ? { dictionary: dict } : {}) });
const unz = (b, dict) => zlib.zstdDecompressSync(b, { params: { [C.ZSTD_d_windowLogMax]: 27 }, ...(dict ? { dictionary: dict } : {}) });

const pool = new pg.Pool({ connectionString: process.env.LAB_DATABASE_URL, max: 8 });
await pool.query('drop table if exists rd_full, rd_chain');
await pool.query('create table rd_full (digest text primary key, body text compression lz4 not null)');
await pool.query('create table rd_chain (digest text primary key, base_digest text, depth int not null, payload bytea not null)');
await pool.query('alter table rd_chain alter column payload set storage external');
const rec = [];
for (let i = 0; i < N; i++) {
  await pool.query('insert into rd_full values ($1,$2) on conflict do nothing', [sha[i], texts[i].toString('utf8')]);
  const p = manifest[i].parent; let r;
  if (p !== null && rec[p].depth < 32) {
    const d = z(texts[i], texts[p]); const cb = rec[p].cb + d.length;
    if (cb <= 2 * rec[rec[p].base].len) r = { payload: d, depth: rec[p].depth + 1, cb, base: rec[p].base, baseDigest: sha[p] };
  }
  if (!r) { const f = z(texts[i]); r = { payload: f, depth: 0, cb: 0, base: i, baseDigest: null }; }
  r.len = r.payload.length; rec.push(r);
  await pool.query('insert into rd_chain values ($1,$2,$3,$4) on conflict do nothing', [sha[i], r.baseDigest, r.depth, r.payload]);
}
await pool.query('vacuum analyze rd_full, rd_chain');

const readFull = async (i) => (await pool.query('select body from rd_full where digest=$1', [sha[i]])).rows[0].body;
const readChain = async (i) => {
  const rows = (await pool.query(`with recursive c(digest, base_digest, depth, payload) as (
      select digest, base_digest, depth, payload from rd_chain where digest = $1
      union all select r.digest, r.base_digest, r.depth, r.payload from rd_chain r join c on r.digest = c.base_digest)
    select payload from c order by depth`, [sha[i]])).rows;
  let buf = unz(rows[0].payload);
  for (let k = 1; k < rows.length; k++) buf = unz(rows[k].payload, buf);
  return buf;
};
let s = 11; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const sample = Array.from({ length: 200 }, () => Math.floor(rnd() * N));
const stats = (arr) => { const a = [...arr].sort((x, y) => x - y); return { p50: +a[Math.floor(a.length / 2)].toFixed(2), p95: +a[Math.floor(a.length * 0.95)].toFixed(2), max: +a.at(-1).toFixed(2) }; };
const seq = async (fn) => { const t = []; for (const i of sample) { const a = performance.now(); const v = await fn(i); t.push(performance.now() - a); if (Buffer.compare(Buffer.from(v), texts[i])) throw new Error('mismatch ' + i); } return stats(t); };
const conc = async (fn) => {
  const a = performance.now(); const t = [];
  await Promise.all(Array.from({ length: 8 }, async (_, w) => { for (let k = w; k < sample.length; k += 8) { const b = performance.now(); await fn(sample[k]); t.push(performance.now() - b); } }));
  return { ...stats(t), throughputPerSec: Math.round(sample.length / ((performance.now() - a) / 1000)) };
};
const out = { history: dir.split('/').pop(), revisions: N,
  full: { seq: await seq(readFull), conc8: await conc(readFull) },
  chain: { seq: await seq(readChain), conc8: await conc(readChain), maxDepth: Math.max(...rec.map((r) => r.depth)) },
  sizes: Object.fromEntries((await pool.query(`select relname, pg_total_relation_size(oid) s from pg_class where relname in ('rd_full','rd_chain')`)).rows.map((r) => [r.relname, Number(r.s)])),
};
console.log(JSON.stringify(out));
await pool.query('drop table rd_full, rd_chain');
await pool.end();
