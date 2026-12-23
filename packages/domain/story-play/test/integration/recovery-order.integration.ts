// Specification: the order in which recovery examines attempts, SP-116 and SP-165, through
// `h.recover(...)` with a small row limit. Each case provisions its own database so the
// attempts it makes are the only non-final ones.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { Client } from 'pg';
import { provision as provisionDatabase } from '../fixtures/postgres.js';
import { provision, submitting, type Harness } from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';
import { snapshot } from '../fixtures/stored-data.js';

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

/** A continuation admitted on a new story, never started by an execution. */
async function admitted(h: Harness): Promise<string> {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  const maximum = await h.maximumFor(owner, storyId);
  granted(
    await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum }),
  );
  const id = h.started.at(-1);
  assert.ok(id !== undefined, 'no attempt was started');
  return id;
}

/** An attempt whose execution was interrupted and which the engine keeps reporting running. */
async function unresolved(h: Harness): Promise<string> {
  const id = await admitted(h);
  const end = await h.runAttempt(id, h.storyteller(submitting({})), {
    at: 'before_send',
    call: 1,
  });
  assert.equal(end.state, 'interrupted');
  return id;
}

interface Times {
  readonly created_at: string;
  readonly updated_at: string;
  readonly started_at: string | null;
  readonly start_deadline: string;
  readonly recovery_examined_at: string;
}

async function timesOf(h: Harness, id: string): Promise<Times> {
  const [row] = await h.rows<Times & Record<string, unknown>>(
    `select created_at::text, updated_at::text, started_at::text, start_deadline::text,
            (extract(epoch from recovery_examined_at) * 1000000)::bigint::text as recovery_examined_at
       from story_attempt where id = '${id}'`,
  );
  assert.ok(row !== undefined, `no attempt ${id}`);
  return row;
}

/** Old attempts that never resolve, then a newer admitted one, as recovery finds them. */
async function backlog(h: Harness) {
  const a = await unresolved(h);
  const b = await unresolved(h);
  const c = await admitted(h);
  return { a, b, c };
}

async function pass(
  h: Harness,
  options: Parameters<Harness['recover']>[0] = {},
): Promise<string[]> {
  const examined: string[] = [];
  await h.recover({ executionEnded: false, rows: 2, ...options, examined });
  return examined;
}

describe('the order recovery examines attempts in', () => {
  let h: Harness | undefined;
  afterEach(async () => {
    await h?.cleanup();
    h = undefined;
  });

  it('SP-116 reaches a newer attempt past older ones that never resolve, and keeps examining those in turn', async () => {
    h = await provision();
    const { a, b, c } = await backlog(h);

    assert.deepEqual(await pass(h), [a, b]);
    assert.deepEqual(await pass(h), [c, a]);
    assert.deepEqual(await pass(h), [b, c]);
    assert.deepEqual(await pass(h), [a, b]);
  });

  it('SP-116 an attempt whose examination throws takes its turn and does not hold the queue', async () => {
    h = await provision();
    const { a, b, c } = await backlog(h);
    const failing = (id: string) =>
      id === c
        ? Promise.resolve('running' as const)
        : Promise.reject(new Error('lookup failed'));

    const first: string[] = [];
    await assert.rejects(
      h.recover({ lookup: failing, rows: 2, examined: first }),
      AggregateError,
    );
    assert.deepEqual(first, [a, b]);
    const second: string[] = [];
    await assert.rejects(
      h.recover({ lookup: failing, rows: 2, examined: second }),
      AggregateError,
    );
    assert.deepEqual(second, [c, a]);
  });

  it('SP-116 a pass that stops early leaves the attempts it did not reach first in line for the next pass', async () => {
    h = await provision();
    const { a, b, c } = await backlog(h);
    const before = { b: await timesOf(h, b), c: await timesOf(h, c) };
    const controller = new AbortController();
    const stopAfterFirst = () => {
      controller.abort();
      return Promise.resolve('running' as const);
    };

    assert.deepEqual(
      await pass(h, {
        lookup: stopAfterFirst,
        rows: 3,
        signal: controller.signal,
      }),
      [a],
    );
    assert.deepEqual(
      { b: await timesOf(h, b), c: await timesOf(h, c) },
      before,
    );
    assert.deepEqual(await pass(h, { rows: 3 }), [b, c, a]);
  });

  it('SP-116 competing passes each finish, examine every attempt and change nothing else, and the next pass still takes them all', async () => {
    h = await provision();
    const { a, b, c } = await backlog(h);
    const stored = await snapshot(h);

    const [first, second] = await Promise.all([
      pass(h, { rows: 3 }),
      pass(h, { rows: 3 }),
    ]);

    for (const id of [a, b, c]) {
      assert.ok(
        first.includes(id) || second.includes(id),
        `${id} not examined`,
      );
    }
    assert.deepEqual(await snapshot(h), stored);
    assert.deepEqual(
      [...(await pass(h, { rows: 3 }))].sort(),
      [a, b, c].sort(),
    );
  });

  it('SP-116 SP-111 examining an attempt changes only its recovery time, never the times its deadlines and expiry are judged by', async () => {
    h = await provision();
    const { a, c } = await backlog(h);
    const before = { a: await timesOf(h, a), c: await timesOf(h, c) };
    const stored = await snapshot(h);

    await pass(h, { rows: 3 });
    await pass(h, { rows: 3, executionEnded: 'unknown' });

    for (const id of ['a', 'c'] as const) {
      const after = await timesOf(h, id === 'a' ? a : c);
      const { recovery_examined_at: was, ...businessBefore } = before[id];
      const { recovery_examined_at: now, ...businessAfter } = after;
      assert.deepEqual(businessAfter, businessBefore);
      assert.ok(
        BigInt(now) > BigInt(was),
        `${id} recovery time did not advance`,
      );
    }
    assert.deepEqual(await snapshot(h), stored);
  });

  it('SP-165 SP-116 the recovery query is served by its partial index, in order, without a sort', async () => {
    const fx = await provisionDatabase();
    const admin = new Client({ connectionString: fx.migratorUrl });
    await admin.connect();
    try {
      // The pass's own query; the planner may not fall back to a scan or a sort.
      await admin.query('begin');
      await admin.query('set local enable_seqscan = off');
      await admin.query('set local enable_sort = off');
      const { rows } = await admin.query<{ 'QUERY PLAN': string }>(
        `explain select * from story_attempt
           where state in ('admitted', 'running', 'sealed')
           order by recovery_examined_at, id limit 2`,
      );
      await admin.query('rollback');
      const plan = rows.map((r) => r['QUERY PLAN']).join('\n');
      assert.match(plan, /Index Scan using story_attempt_recovery_idx/);
      assert.doesNotMatch(plan, /Sort|Seq Scan/);
      const def = await admin.query<{ indexdef: string }>(
        `select indexdef from pg_indexes where indexname = 'story_attempt_recovery_idx'`,
      );
      assert.match(
        def.rows[0]?.indexdef ?? '',
        /\(recovery_examined_at, id\) WHERE \(state = ANY \(ARRAY\['admitted'::text, 'running'::text, 'sealed'::text\]\)\)$/,
      );
    } finally {
      await admin.end();
      await fx.cleanup();
    }
  });
});
