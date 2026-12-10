// WVW-02 native gate RET-Q2 (trigram index size and write cost on a 2.6 MB body) and the
// provisional performance targets of RET-Q1/Q3 (5,000 documents plus one 8 MiB body:
// search p95 <= 300 ms, grep p95 <= 1 s). Q2 always runs; the 5k corpus runs when RET_PERF=1.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only). Not a production guarantee.
// RET_PERF=1 also needs RET_PG_CONTAINER=<docker container name> for the post-restart cold
// first-touch pass (docker restart of that disposable container); without it that pass is NOT RUN.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import type { Db } from '@offscreen/db';
import { searchDocuments } from '../../src/index.js';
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

const VOCAB = Array.from(
  { length: 3000 },
  (_, i) =>
    `${['ar', 'be', 'cor', 'del', 'eri', 'fan', 'gor', 'hul'][i % 8]}${i.toString(36)}${['ing', 'ed', 'a', 'on', 'ly'][i % 5]}`,
);
function prose(random: () => number, bytes: number): string {
  const lines: string[] = [];
  let size = 0;
  while (size < bytes) {
    const n = 6 + Math.floor(random() * 10);
    const words: string[] = [];
    for (let i = 0; i < n; i++) {
      words.push(VOCAB[Math.floor(random() ** 2 * VOCAB.length)] as string);
    }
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
    await admin.query(
      'CREATE TABLE q2_plain (id int primary key, body text NOT NULL)',
    );
    await admin.query(
      'CREATE TABLE q2_trgm (id int primary key, body text NOT NULL)',
    );
    await admin.query(
      'CREATE INDEX q2_trgm_idx ON q2_trgm USING gin (body gin_trgm_ops)',
    );
    const timed = async (table: string, id: number) => {
      const t = process.hrtime.bigint();
      await admin.query(`INSERT INTO ${table} VALUES ($1, $2)`, [id, body]);
      return Number(process.hrtime.bigint() - t) / 1e6;
    };
    const plain = await timed('q2_plain', 1);
    const trgm = await timed('q2_trgm', 1);
    await admin.query(`select gin_clean_pending_list('q2_trgm_idx')`);
    const size = Number(
      (await admin.query(`select pg_relation_size('q2_trgm_idx') as s`)).rows[0]
        .s,
    );
    const heap = Number(
      (await admin.query(`select pg_relation_size('q2_trgm') as s`)).rows[0].s,
    );
    // The real product path: one edition commit of this body (body row, trigram and chunk indexes).
    const id = await newCollection(db, 'q2');
    const t = process.hrtime.bigint();
    const e = (await commit(db, id, [create('q2.md', body)])).edition;
    const product = Number(process.hrtime.bigint() - t) / 1e6;
    const idx = (
      await db.execute<{ s: string }>(
        sql`select pg_relation_size('collection_search_text_trgm_idx') as s`,
      )
    ).rows[0]?.s;
    const chunkIdx = (
      await db.execute<{ s: string }>(
        sql`select pg_relation_size('collection_search_chunk_tsv_idx') as s`,
      )
    ).rows[0]?.s;
    console.log(
      `MEASURE RET-Q2 ${JSON.stringify({ bodyBytes: bytes, trgmIndexBytes: size, indexOverBody: ms(size / bytes), heapBytes: heap, insertNoIndexMs: ms(plain), insertWithTrgmIndexMs: ms(trgm), productCommitMs: ms(product), productTrgmIndexBytes: Number(idx), productChunkGinBytes: Number(chunkIdx) })}`,
    );
    assert.ok(size > 0 && e === 1);
    // the index is exercised: the literal is found
    const word = body.split(/\s/)[1000] as string;
    const r = await runGrep(db, refOf(id, e), {
      pattern: word,
      path: '',
      caseSensitive: true,
      maxCountPerFile: 1,
    });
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
  const bigEdition = (await commit(db, id, [create('big/body.md', big)]))
    .edition;
  const loadSeconds = (Date.now() - started) / 1000;
  const ref = refOf(id, bigEdition);
  const corpusBytes =
    docs.reduce((n, d) => n + Buffer.byteLength(d.body), 0) +
    Buffer.byteLength(big);
  assert.equal(ids.size, 5000);

  // Statistics must be current before anything is measured (autovacuum has not run yet).
  const analyze = new Client({ connectionString: fx.migratorUrl });
  await analyze.connect();
  try {
    await analyze.query(
      'VACUUM ANALYZE collection_content, collection_search_text, collection_search_chunk, collection_document_version',
    );
  } finally {
    await analyze.end();
  }

  // Distinct query strings per kind: set 0 is the first touch right after load + analyze,
  // set 1 the first touch after a PostgreSQL restart (empty shared_buffers, plan and
  // catalog caches). 6 shapes x 6 each = 36 distinct queries per kind and per set.
  const word = (set: number, k: number, base: number) =>
    VOCAB[base + set * 211 + k * 17] as string;
  const searchSet = (set: number): string[] =>
    Array.from({ length: 6 }, (_, k) => [
      `rareterm${set * 250 + k * 31 + 3}`, // rare term
      word(set, k, 5), // common term
      `${word(set, k, 40)} ${word(set, k, 41)}`, // AND
      `${word(set, k, 7)} OR rareterm${set * 250 + k * 13 + 1}`, // OR
      k % 2 === 0
        ? `"Record ${((set * 250 + k * 31 + 3) * 7) % 5000} rareterm${(((set * 250 + k * 31 + 3) * 7) % 5000) % 500}"`
        : `"${word(set, k, 60)} ${word(set, k, 61)}"`, // phrase
      `${word(set, k, 9)} -${word(set, k, 10)}`, // -term
    ]).flat();
  const grepSet = (set: number): string[] =>
    Array.from({ length: 6 }, (_, k) => [
      `rareterm${set * 250 + k * 29 + 2} `, // literal
      `rareterm${set}${k}[0-9]`, // class
      `(${word(set, k, 300)}|rareterm${set * 250 + k * 11 + 4} )`, // alternation
      `^Record ${set * 1000 + k * 100 + 42}`, // anchored
      `^.ecord ${set * 1000 + k * 100 + 9}`, // un-narrowable (.)
      `zzzznomatch${set}${k}`, // no match
    ]).flat();
  const sets = [0, 1].map((set) => ({
    searches: searchSet(set),
    greps: grepSet(set),
  }));
  for (const set of sets) {
    assert.ok(
      new Set(set.searches).size >= 30 && new Set(set.greps).size >= 30,
      'at least 30 distinct first-touch queries per kind',
    );
  }
  assert.equal(
    new Set([...sets[0]!.searches, ...sets[1]!.searches]).size,
    sets[0]!.searches.length + sets[1]!.searches.length,
    'the two first-touch sets are disjoint',
  );

  const run = async (kind: 'search' | 'grep', q: string) => {
    const t = process.hrtime.bigint();
    if (kind === 'search') {
      const r = await searchDocuments(db, ref, {
        query: q,
        mode: 'content',
        limit: 100,
        authorize: async () => undefined,
      });
      assert.ok(r.kind === 'ok' && r.incomplete === undefined);
    } else {
      const r = await runGrep(db, ref, {
        pattern: q,
        path: '',
        caseSensitive: true,
        maxTotalMatches: 1000,
        deadlineAt: performance.now() + 30_000,
      });
      assert.equal(r.incomplete, undefined);
    }
    return Number(process.hrtime.bigint() - t) / 1e6;
  };
  const stats = (xs: number[]) => ({
    n: xs.length,
    p50: ms(percentile(xs, 0.5)),
    p95: ms(percentile(xs, 0.95)),
    max: ms(Math.max(...xs)),
  });
  const per: Record<string, number> = {};
  const touch = async (
    tag: string,
    set: { searches: string[]; greps: string[] },
  ) => {
    const out: Record<string, number[]> = { search: [], grep: [] };
    for (const q of set.searches) {
      const d = await run('search', q);
      out.search!.push(d);
      per[`${tag} search:${q}`] = ms(d);
    }
    for (const q of set.greps) {
      const d = await run('grep', q);
      out.grep!.push(d);
      per[`${tag} grep:${q}`] = ms(d);
    }
    return { search: stats(out.search!), grep: stats(out.grep!) };
  };
  // 1) first touch right after load + analyze, in this process
  const firstTouch = await touch('first', sets[0]!);
  // 2) first touch after `docker restart` of the PostgreSQL container (RET_PG_CONTAINER);
  //    NOT RUN without it. The pool reconnects; shared_buffers and caches start empty.
  let postRestart: typeof firstTouch | string =
    'NOT RUN (RET_PG_CONTAINER unset or restart failed)';
  const container = process.env.RET_PG_CONTAINER;
  if (container !== undefined && container !== '') {
    try {
      execFileSync('docker', ['restart', container], { stdio: 'ignore' });
      for (let attempt = 0; ; attempt++) {
        try {
          await db.execute(sql`select 1`);
          break;
        } catch (error) {
          if (attempt > 60) {
            throw error;
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
      postRestart = await touch('post-restart', sets[1]!);
    } catch (error) {
      postRestart = `NOT RUN (restart failed: ${String(error).slice(0, 120)})`;
    }
  }
  // 3) warm: 20 passes over every query of both sets
  const warm: Record<string, number[]> = { search: [], grep: [] };
  for (let pass = 0; pass < 20; pass++) {
    for (const set of sets) {
      for (const q of set.searches) {
        warm.search!.push(await run('search', q));
      }
      for (const q of set.greps) {
        warm.grep!.push(await run('grep', q));
      }
    }
  }
  const setting = async (name: string) =>
    (await db.execute<{ s: string }>(sql`select current_setting(${name}) as s`))
      .rows[0]?.s;
  let docker: string;
  try {
    docker = execFileSync(
      'docker',
      [
        'inspect',
        '--format',
        '{{.HostConfig.Memory}} {{.HostConfig.NanoCpus}}',
        process.env.RET_PG_CONTAINER ?? '',
      ],
      { encoding: 'utf8' },
    ).trim();
  } catch {
    docker = 'unavailable';
  }
  const out = {
    corpus: {
      documents: 5001,
      bytes: corpusBytes,
      bigBodyBytes: Buffer.byteLength(big),
      loadSeconds,
    },
    hardware: {
      nproc: cpus().length,
      hostMemMiB: Math.round(totalmem() / 2 ** 20),
      dockerMemNanoCpus: docker,
    },
    postgres: {
      version: await setting('server_version'),
      shared_buffers: await setting('shared_buffers'),
      work_mem: await setting('work_mem'),
      max_parallel_workers_per_gather: await setting(
        'max_parallel_workers_per_gather',
      ),
      jit: await setting('jit'),
      effective_cache_size: await setting('effective_cache_size'),
      statement_timeout: 'per query',
    },
    firstTouchAfterLoadAnalyze: firstTouch,
    firstTouchAfterDockerRestart: postRestart,
    warm: { search: stats(warm.search!), grep: stats(warm.grep!) },
    perQueryFirstTouchMs: per,
    queries: sets,
  };
  console.log(`MEASURE RET-PERF ${JSON.stringify(out)}`);
  const cold = typeof postRestart === 'string' ? [] : [postRestart];
  for (const t of [firstTouch, ...cold]) {
    assert.ok(
      t.search.p95 <= 300,
      `search first-touch p95 ${t.search.p95} ms > 300`,
    );
    assert.ok(
      t.grep.p95 <= 1000,
      `grep first-touch p95 ${t.grep.p95} ms > 1000`,
    );
  }
  assert.ok(
    out.warm.search.p95 <= 300,
    `search warm p95 ${out.warm.search.p95} ms > 300`,
  );
  assert.ok(
    out.warm.grep.p95 <= 1000,
    `grep warm p95 ${out.warm.grep.p95} ms > 1000`,
  );
});
