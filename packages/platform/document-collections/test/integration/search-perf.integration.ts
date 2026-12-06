// WVW-02 native gate RET-Q2 (trigram index size and write cost on a 2.6 MB body) and the
// provisional performance targets of RET-Q1/Q3 (5,000 documents plus one 8 MiB body:
// search p95 <= 300 ms, grep p95 <= 1 s). Q2 always runs; the 5k corpus runs when RET_PERF=1.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only). Not a production guarantee.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { searchDocuments, type Db } from '../../src/index.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';
import {
  commit,
  commitMany,
  create,
  ms,
  newCollection,
  percentile,
  prng,
  refOf,
  runGrep,
} from '../fixtures/search.js';

let fx: CollectionsFixture;
let db: Db;
before(async () => {
  fx = await provision();
  db = fx.runtime;
});
after(async () => {
  await fx?.cleanup();
});

const VOCAB = Array.from({ length: 3000 }, (_, i) => `${['ar', 'be', 'cor', 'del', 'eri', 'fan', 'gor', 'hul'][i % 8]}${i.toString(36)}${['ing', 'ed', 'a', 'on', 'ly'][i % 5]}`);
function prose(random: () => number, bytes: number): string {
  const lines: string[] = [];
  let size = 0;
  while (size < bytes) {
    const n = 6 + Math.floor(random() * 10);
    const words: string[] = [];
    for (let i = 0; i < n; i++) words.push(VOCAB[Math.floor(random() ** 2 * VOCAB.length)] as string);
    const line = words.join(' ') + (random() < 0.15 ? '\n' : '');
    lines.push(line);
    size += line.length + 1;
  }
  return lines.join('\n');
}

test('RET-Q2 pg_trgm GIN size and write cost on a 2.6 MB body', async () => {
  const random = prng(26);
  const body = prose(random, 2_600_000);
  const bytes = Buffer.byteLength(body);
  const admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
  try {
    await admin.query('CREATE TABLE q2_plain (id int primary key, body text NOT NULL)');
    await admin.query('CREATE TABLE q2_trgm (id int primary key, body text NOT NULL)');
    await admin.query('CREATE INDEX q2_trgm_idx ON q2_trgm USING gin (body gin_trgm_ops)');
    const timed = async (table: string, id: number) => {
      const t = process.hrtime.bigint();
      await admin.query(`INSERT INTO ${table} VALUES ($1, $2)`, [id, body]);
      return Number(process.hrtime.bigint() - t) / 1e6;
    };
    const plain = await timed('q2_plain', 1);
    const trgm = await timed('q2_trgm', 1);
    await admin.query(`select gin_clean_pending_list('q2_trgm_idx')`);
    const size = Number((await admin.query(`select pg_relation_size('q2_trgm_idx') as s`)).rows[0].s);
    const heap = Number((await admin.query(`select pg_relation_size('q2_trgm') as s`)).rows[0].s);
    // The real product path: one edition commit of this body (body row, trigram and chunk indexes).
    const id = await newCollection(db, 'q2');
    const t = process.hrtime.bigint();
    const e = (await commit(db, id, [create('q2.md', body)])).edition;
    const product = Number(process.hrtime.bigint() - t) / 1e6;
    const idx = (await db.execute<{ s: string }>(sql`select pg_relation_size('document_body_text_trgm_idx') as s`)).rows[0]?.s;
    const chunkIdx = (await db.execute<{ s: string }>(sql`select pg_relation_size('document_search_chunk_tsv_idx') as s`)).rows[0]?.s;
    console.log(`MEASURE RET-Q2 ${JSON.stringify({ bodyBytes: bytes, trgmIndexBytes: size, indexOverBody: ms(size / bytes), heapBytes: heap, insertNoIndexMs: ms(plain), insertWithTrgmIndexMs: ms(trgm), productCommitMs: ms(product), productTrgmIndexBytes: Number(idx), productChunkGinBytes: Number(chunkIdx) })}`);
    assert.ok(size > 0 && e === 1);
    // the index is exercised: the literal is found
    const word = body.split(/\s/)[1000] as string;
    const r = await runGrep(db, refOf(id, e), { pattern: word, path: '', caseSensitive: true, maxCountPerFile: 1 });
    assert.equal(r.results.length, 1);
  } finally {
    await admin.end();
  }
});

const perf = process.env.RET_PERF === '1' ? test : test.skip;

perf('RET-Q1/Q3 performance: 5,000 documents plus one 8 MiB body', async () => {
  const random = prng(5000);
  const id = await newCollection(db, 'perf');
  const docs = Array.from({ length: 5000 }, (_, i) => ({
    path: `d${i % 20}/s${i % 7}/doc-${String(i).padStart(4, '0')}.md`,
    body: `Record ${i} rareterm${i % 500}\n${prose(random, 800 + Math.floor(random() * 3500))}${i % 97 === 0 ? '\nthe ancient citadel stands here' : ''}`,
  }));
  const bigLines: string[] = [];
  let bigBytes = 0;
  while (bigBytes < 8_300_000) {
    const line = prose(random, 120);
    bigLines.push(line);
    bigBytes += line.length + 1;
  }
  const big = bigLines.join('\n');
  const started = Date.now();
  const ids = await commitMany(db, id, docs, 150);
  const bigEdition = (await commit(db, id, [create('big/body.md', big)])).edition;
  const loadSeconds = (Date.now() - started) / 1000;
  const ref = refOf(id, bigEdition);
  const corpusBytes = docs.reduce((n, d) => n + Buffer.byteLength(d.body), 0) + Buffer.byteLength(big);
  assert.equal(ids.size, 5000);

  const searches = ['rareterm17', 'rareterm17 rareterm17', `${VOCAB[5]}`, `${VOCAB[40]} ${VOCAB[41]}`, `${VOCAB[7]} OR rareterm3`, '"ancient citadel"', `${VOCAB[9]} -${VOCAB[10]}`, `${VOCAB[1200]} ${VOCAB[1201]}`];
  const greps = ['rareterm17 ', `rareterm1[0-9]`, `${VOCAB[5]}`, '^Record 42', 'ancient citadel', '(ancient|rareterm4)', 'zzzznomatch', `${VOCAB[2000]}`, '^.ecord 9'];
  const run = async (kind: 'search' | 'grep', q: string) => {
    const t = process.hrtime.bigint();
    if (kind === 'search') {
      const r = await searchDocuments(db, ref, { query: q, mode: 'content', limit: 100, authorize: async () => undefined });
      assert.ok(r.kind === 'ok' && r.incomplete === undefined);
    } else {
      const r = await runGrep(db, ref, { pattern: q, path: '', caseSensitive: true, maxTotalMatches: 1000, limits: { statementTimeoutMs: 30_000 } });
      assert.equal(r.incomplete, undefined);
    }
    return Number(process.hrtime.bigint() - t) / 1e6;
  };
  const stats = (xs: number[]) => ({ n: xs.length, p50: ms(percentile(xs, 0.5)), p95: ms(percentile(xs, 0.95)), max: ms(Math.max(...xs)) });
  const first: Record<string, number[]> = { search: [], grep: [] };
  const per: Record<string, number> = {};
  // first-touch pass: each distinct query once, in this process right after load
  for (const q of searches) { const d = await run('search', q); first.search!.push(d); per[`search:${q}`] = ms(d); }
  for (const q of greps) { const d = await run('grep', q); first.grep!.push(d); per[`grep:${q}`] = ms(d); }
  const warm: Record<string, number[]> = { search: [], grep: [] };
  for (let pass = 0; pass < 20; pass++) {
    for (const q of searches) warm.search!.push(await run('search', q));
    for (const q of greps) warm.grep!.push(await run('grep', q));
  }
  const setting = async (name: string) => (await db.execute<{ s: string }>(sql`select current_setting(${name}) as s`)).rows[0]?.s;
  let docker = '';
  try { docker = execFileSync('docker', ['inspect', '--format', '{{.HostConfig.Memory}} {{.HostConfig.NanoCpus}}', process.env.RET_PG_CONTAINER ?? ''], { encoding: 'utf8' }).trim(); } catch { docker = 'unavailable'; }
  const out = {
    corpus: { documents: 5001, bytes: corpusBytes, bigBodyBytes: Buffer.byteLength(big), loadSeconds },
    hardware: { nproc: cpus().length, hostMemMiB: Math.round(totalmem() / 2 ** 20), dockerMemNanoCpus: docker },
    postgres: { version: await setting('server_version'), shared_buffers: await setting('shared_buffers'), work_mem: await setting('work_mem'), max_parallel_workers_per_gather: await setting('max_parallel_workers_per_gather'), jit: await setting('jit'), effective_cache_size: await setting('effective_cache_size'), statement_timeout: 'per query' },
    firstTouch: { search: stats(first.search!), grep: stats(first.grep!) },
    warm: { search: stats(warm.search!), grep: stats(warm.grep!) },
    perQueryFirstTouchMs: per,
    distribution: { searches, greps },
  };
  console.log(`MEASURE RET-PERF ${JSON.stringify(out)}`);
  assert.ok(out.warm.search.p95 <= 300, `search warm p95 ${out.warm.search.p95} ms > 300`);
  assert.ok(out.firstTouch.search.p95 <= 300, `search first-touch p95 ${out.firstTouch.search.p95} ms > 300`);
  assert.ok(out.warm.grep.p95 <= 1000, `grep warm p95 ${out.warm.grep.p95} ms > 1000`);
  assert.ok(out.firstTouch.grep.p95 <= 1000, `grep first-touch p95 ${out.firstTouch.grep.p95} ms > 1000`);
});
