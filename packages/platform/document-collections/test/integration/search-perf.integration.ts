// Provisional performance probe (5,000 documents plus one 8 MiB body: search p95 <= 300 ms,
// grep p95 <= 1 s), run only when RET_PERF=1. No latency objective is selected (REQUIREMENTS
// Bounds), so this is a measurement, not a specification test.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
// RET_PERF=1 also needs RET_PG_CONTAINER=<docker container name> for the post-restart cold
// first-touch pass (docker restart of that disposable container); without it that pass is NOT RUN.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import type { Db } from '@offscreen/db';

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
import { must } from '../fixtures/must.js';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

let fx: CollectionsFixture | undefined;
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
    `${String(['ar', 'be', 'cor', 'del', 'eri', 'fan', 'gor', 'hul'][i % 8])}${i.toString(36)}${String(['ing', 'ed', 'a', 'on', 'ly'][i % 5])}`,
);
function prose(random: () => number, bytes: number): string {
  const lines: string[] = [];
  let size = 0;
  while (size < bytes) {
    const n = 6 + Math.floor(random() * 10);
    const words: string[] = [];
    for (let i = 0; i < n; i++) {
      words.push(must(VOCAB[Math.floor(random() ** 2 * VOCAB.length)]));
    }
    const line = words.join(' ') + (random() < 0.15 ? '\n' : '');
    lines.push(line);
    size += line.length + 1;
  }
  return lines.join('\n');
}

const perfOptions = { skip: process.env.RET_PERF !== '1' };

test(
  'performance probe: 5,000 documents plus one 8 MiB body',
  perfOptions,
  async () => {
    const random = prng(5000);
    const id = await newCollection(db, 'perf');
    const docs = Array.from({ length: 5000 }, (_, i) => ({
      path: `d${String(i % 20)}/s${String(i % 7)}/doc-${String(i).padStart(4, '0')}.md`,
      body: `Record ${String(i)} rareterm${String(i % 500)}\n${prose(random, 800 + Math.floor(random() * 3500))}${i % 97 === 0 ? '\nthe ancient citadel stands here' : ''}`,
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
    const analyze = new Client({ connectionString: must(fx).migratorUrl });
    await analyze.connect();
    try {
      await analyze.query(
        'VACUUM ANALYZE stored_text, collection_search_text, collection_search_chunk, collection_document_version',
      );
    } finally {
      await analyze.end();
    }

    // Distinct query strings per kind: set 0 is the first touch right after load + analyze,
    // set 1 the first touch after a PostgreSQL restart (empty shared_buffers, plan and
    // catalog caches). 6 shapes x 6 each = 36 distinct queries per kind and per set.
    const word = (set: number, k: number, base: number) =>
      must(VOCAB[base + set * 211 + k * 17]);
    const searchSet = (set: number): string[] =>
      Array.from({ length: 6 }, (_, k) => [
        `rareterm${String(set * 250 + k * 31 + 3)}`, // rare term
        word(set, k, 5), // common term
        `${word(set, k, 40)} ${word(set, k, 41)}`, // AND
        `${word(set, k, 7)} OR rareterm${String(set * 250 + k * 13 + 1)}`, // OR
        k % 2 === 0
          ? `"Record ${String(((set * 250 + k * 31 + 3) * 7) % 5000)} rareterm${String((((set * 250 + k * 31 + 3) * 7) % 5000) % 500)}"`
          : `"${word(set, k, 60)} ${word(set, k, 61)}"`, // phrase
        `${word(set, k, 9)} -${word(set, k, 10)}`, // -term
      ]).flat();
    const grepSet = (set: number): string[] =>
      Array.from({ length: 6 }, (_, k) => [
        `rareterm${String(set * 250 + k * 29 + 2)} `, // literal
        `rareterm${String(set)}${String(k)}[0-9]`, // class
        `(${word(set, k, 300)}|rareterm${String(set * 250 + k * 11 + 4)} )`, // alternation
        `^Record ${String(set * 1000 + k * 100 + 42)}`, // anchored
        `^.ecord ${String(set * 1000 + k * 100 + 9)}`, // un-narrowable (.)
        `zzzznomatch${String(set)}${String(k)}`, // no match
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
      new Set([...must(sets[0]).searches, ...must(sets[1]).searches]).size,
      must(sets[0]).searches.length + must(sets[1]).searches.length,
      'the two first-touch sets are disjoint',
    );

    const run = async (kind: 'search' | 'grep', q: string) => {
      const t = process.hrtime.bigint();
      if (kind === 'search') {
        const r =
          await createDocumentCollectionServices().search.searchDocuments(
            db,
            ref,
            {
              query: q,
              mode: 'content',
              limit: 100,
              authorize: () => Promise.resolve(),
            },
          );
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
        must(out.search).push(d);
        per[`${tag} search:${q}`] = ms(d);
      }
      for (const q of set.greps) {
        const d = await run('grep', q);
        must(out.grep).push(d);
        per[`${tag} grep:${q}`] = ms(d);
      }
      return { search: stats(must(out.search)), grep: stats(must(out.grep)) };
    };
    // 1) first touch right after load + analyze, in this process
    const firstTouch = await touch('first', must(sets[0]));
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
        postRestart = await touch('post-restart', must(sets[1]));
      } catch (error) {
        postRestart = `NOT RUN (restart failed: ${String(error).slice(0, 120)})`;
      }
    }
    // 3) warm: 20 passes over every query of both sets
    const warm: Record<string, number[]> = { search: [], grep: [] };
    for (let pass = 0; pass < 20; pass++) {
      for (const set of sets) {
        for (const q of set.searches) {
          must(warm.search).push(await run('search', q));
        }
        for (const q of set.greps) {
          must(warm.grep).push(await run('grep', q));
        }
      }
    }
    const setting = async (name: string) =>
      (
        await db.execute<{ s: string }>(
          sql`select current_setting(${name}) as s`,
        )
      ).rows[0]?.s;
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
      warm: { search: stats(must(warm.search)), grep: stats(must(warm.grep)) },
      perQueryFirstTouchMs: per,
      queries: sets,
    };
    console.log(`MEASURE RET-PERF ${JSON.stringify(out)}`);
    const cold = typeof postRestart === 'string' ? [] : [postRestart];
    for (const t of [firstTouch, ...cold]) {
      assert.ok(
        t.search.p95 <= 300,
        `search first-touch p95 ${String(t.search.p95)} ms > 300`,
      );
      assert.ok(
        t.grep.p95 <= 1000,
        `grep first-touch p95 ${String(t.grep.p95)} ms > 1000`,
      );
    }
    assert.ok(
      out.warm.search.p95 <= 300,
      `search warm p95 ${String(out.warm.search.p95)} ms > 300`,
    );
    assert.ok(
      out.warm.grep.p95 <= 1000,
      `grep warm p95 ${String(out.warm.grep.p95)} ms > 1000`,
    );
  },
);
