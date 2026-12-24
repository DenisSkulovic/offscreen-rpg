// Specification: the order in which recovery examines attempts, SP-116 and SP-165, through
// `h.recover(...)` with a small row limit. Each case provisions its own database so the
// attempts it makes are the only non-final ones.
import assert from 'node:assert/strict';
import { afterEach, describe, it, vi } from 'vitest';
import type { Db } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import { AttemptRepository } from '../../src/attempts/attempt.repository.js';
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

/** The one statement `run` sends, with its values. */
async function statementOf(db: Db, run: () => Promise<unknown>) {
  const queries: { mock: { calls: unknown[][] } }[] = [];
  db.$client.on('acquire', (client) => {
    queries.push(vi.spyOn(client, 'query'));
  });
  await run();
  const sent = [];
  for (const [config, values] of queries.flatMap(({ mock }) => mock.calls)) {
    const text: unknown = Reflect.get(Object(config), 'text');
    if (typeof text === 'string' && Array.isArray(values)) {
      sent.push({ text, values });
    }
  }
  const [only, ...rest] = sent;
  assert.ok(only && rest.length === 0, `${String(sent.length)} statements`);
  return only;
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

  it('SP-165 SP-116 the recovery query is served by its partial index, in order, without a sort', async () => {
    const fx = await createTestDatabase();
    const { admin } = fx;
    try {
      // The pass's own statement, as it is sent; the planner may not fall back to a scan or a sort.
      const sent = await statementOf(fx.db, () =>
        new AttemptRepository(fx.db, () => new Date()).listUnfinished(2),
      );
      await admin.query('begin');
      await admin.query('set local enable_seqscan = off');
      await admin.query('set local enable_sort = off');
      const { rows } = await admin.query<{ 'QUERY PLAN': string }>(
        `explain ${sent.text}`,
        sent.values,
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
      await fx.close();
    }
  });
});
