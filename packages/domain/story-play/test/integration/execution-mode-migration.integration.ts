// Migration 0017 backfill of story_play_admission.execution_mode, run against launches made
// by the real code. Disposable PostgreSQL only (DB_TEST_ADMIN_URL); serial.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { Client } from 'pg';
import { REAL_HISTORY } from '../fixtures/postgres.js';
import { createHarness, type Harness } from './launch-admission.harness.js';
import {
  createLiveActivateHarness,
  type LiveActivateHarness,
} from './live-activate.harness.js';

const MIGRATION = readFileSync(
  join(REAL_HISTORY, '0017_vengeful_next_avengers.sql'),
  'utf8',
).split('--> statement-breakpoint');

// The fixture owns the cluster-wide game_* roles, so the two harnesses run one after the other.
let scripted: Harness;
let live: LiveActivateHarness;

const OPEN = { openingPolicy: 'continue' } as const;

/** Runs migration 0017 again on the current schema: drop the column, then every statement. */
async function runBackfill(c: Client): Promise<Record<string, string>> {
  await c.query('alter table story_play_admission drop column execution_mode');
  for (const statement of MIGRATION) {
    await c.query(statement);
  }
  const { rows } = await c.query(
    `select story_id, execution_mode from story_play_admission where base_sequence = 0`,
  );
  return Object.fromEntries(rows.map((r) => [r.story_id, r.execution_mode]));
}

/** Applies `prepare`, runs the backfill, and rolls everything back. */
async function backfillRolledBack(
  h: { fx: { migratorUrl: string } },
  prepare: (c: Client) => Promise<unknown>,
): Promise<Record<string, string>> {
  const c = new Client({ connectionString: h.fx.migratorUrl });
  await c.connect();
  try {
    await c.query('begin');
    await prepare(c);
    return await runBackfill(c);
  } finally {
    await c.query('rollback').catch(() => undefined);
    await c.end();
  }
}

/** Makes the root look like one admitted before the mode existed: no mode in its intent. */
const dropIntentMode = (storyId: string) => (c: Client) =>
  c.query(
    `update story_play_admission set intent = (intent::jsonb #- '{selection,executionMode}')::text
     where story_id = $1 and base_sequence = 0`,
    [storyId],
  );

const setIntentMode = (storyId: string, json: string) => (c: Client) =>
  c.query(
    `update story_play_admission
     set intent = jsonb_set(intent::jsonb, '{selection,executionMode}', $2::jsonb)::text
     where story_id = $1 and base_sequence = 0`,
    [storyId, json],
  );

async function scriptedStory() {
  const who = await scripted.player();
  const quoted = await scripted.quote(who);
  const result = await scripted.launch(who, quoted, {}, OPEN);
  assert.equal(result.status, 'admitted', JSON.stringify(result));
  return {
    who,
    quoted,
    result,
    storyId: (result as { storyId: string }).storyId,
  };
}

async function liveStory() {
  const who = await live.player('1000000');
  const quoted = await live.quote(who);
  const deps = live.missionLiveDeps(who, quoted);
  const result = await live.launch(who, quoted, deps, OPEN);
  assert.equal(result.status, 'admitted', JSON.stringify(result));
  return { storyId: (result as { storyId: string }).storyId };
}

describe('scripted deployment', () => {
  before(async () => {
    scripted = await createHarness();
  });
  after(async () => {
    await scripted?.close();
  });

  test('a historical scripted launch backfills from its funded lane; its receipt still replays', async () => {
    const { who, quoted, result, storyId } = await scriptedStory();
    const receipts = `select * from story_play_command where story_id = $1`;
    const before = await scripted.rows(receipts, [storyId]);
    assert.equal(before.length, 1);

    const c = new Client({ connectionString: scripted.fx.migratorUrl });
    await c.connect();
    try {
      await dropIntentMode(storyId)(c);
      assert.equal((await runBackfill(c))[storyId], 'scripted');
    } finally {
      await c.end();
    }

    assert.deepEqual(await scripted.rows(receipts, [storyId]), before);
    const replay = await scripted.launch(who, quoted, {}, OPEN);
    assert.equal(replay.status, 'replayed', JSON.stringify(replay));
    assert.equal((replay as { storyId: string }).storyId, storyId);
    assert.equal(result.status, 'admitted');
  });

  test('a prepared root without funded history backfills to scripted', async () => {
    const who = await scripted.player();
    const quoted = await scripted.quotePrepared(who);
    const launched = await scripted.launch(who, quoted, {}, OPEN);
    assert.equal(launched.status, 'admitted', JSON.stringify(launched));
    const storyId = (launched as { storyId: string }).storyId;
    const [row] = await scripted.rows<{ execution_mode: string }>(
      `select execution_mode from story_play_admission where story_id = $1 and base_sequence = 0`,
      [storyId],
    );
    assert.equal(row?.execution_mode, 'scripted');
    assert.equal(
      (await backfillRolledBack(scripted, dropIntentMode(storyId)))[storyId],
      'scripted',
    );
  });

  test('an explicit mode that is not live or scripted, including null, refuses the migration', async () => {
    const { storyId } = await scriptedStory();
    for (const json of ['"bogus"', 'null', '7']) {
      await assert.rejects(
        backfillRolledBack(scripted, setIntentMode(storyId, json)),
        /malformed explicit mode/,
        json,
      );
    }
  });

  test('an intent that is not JSON refuses the migration', async () => {
    const { storyId } = await scriptedStory();
    await assert.rejects(
      backfillRolledBack(scripted, (c) =>
        c.query(
          `update story_play_admission set intent = 'not json' where story_id = $1 and base_sequence = 0`,
          [storyId],
        ),
      ),
      /invalid input syntax for type json/,
    );
  });

  test('an explicit mode that contradicts funded history refuses the migration', async () => {
    const { storyId } = await scriptedStory();
    await assert.rejects(
      backfillRolledBack(scripted, setIntentMode(storyId, '"live"')),
      /contradicts funded evidence/,
    );
  });

  test('a root with no mode and no funded history refuses the migration', async () => {
    const { storyId } = await scriptedStory();
    await assert.rejects(
      backfillRolledBack(scripted, async (c) => {
        await dropIntentMode(storyId)(c);
        await c.query(
          `update story_play_attempt set usage_operation_id = null
         where admission_id in (select id from story_play_admission where story_id = $1)`,
          [storyId],
        );
      }),
      /ambiguous root/,
    );
  });

  test('funded history on two transports refuses the migration', async () => {
    const { storyId } = await scriptedStory();
    await assert.rejects(
      backfillRolledBack(scripted, async (c) => {
        // A second attempt funded through copies of the lane and operation on the other transport.
        await c.query(
          `insert into usage_lane
         select (jsonb_populate_record(null::usage_lane, to_jsonb(l) || jsonb_build_object(
           'id', gen_random_uuid(), 'issuer', 'issuer-copy', 'billing_namespace', 'namespace-copy',
           'transport', 'live', 'mode', 'live_enabled'))).*
         from usage_lane l where transport = 'scripted' limit 1`,
        );
        await c.query(
          `insert into usage_operation
         select (jsonb_populate_record(null::usage_operation, to_jsonb(o) || jsonb_build_object(
           'id', gen_random_uuid(), 'task_id', gen_random_uuid(),
           'lane_id', (select id from usage_lane where transport = 'live')))).*
         from usage_operation o
         where id = (select usage_operation_id from story_play_attempt
                     where admission_id in (select id from story_play_admission where story_id = $1) limit 1)`,
          [storyId],
        );
        await c.query(
          `insert into story_play_attempt
         select (jsonb_populate_record(null::story_play_attempt, to_jsonb(a) || jsonb_build_object(
           'id', gen_random_uuid(), 'ordinal', 2, 'status', 'failed_known',
           'usage_operation_id', (select o.id from usage_operation o
                                  join usage_lane l on l.id = o.lane_id where l.transport = 'live')))).*
         from story_play_attempt a
         where admission_id in (select id from story_play_admission where story_id = $1) limit 1`,
          [storyId],
        );
      }),
      /contradictory funded transports/,
    );
  });
});

describe('live deployment', () => {
  before(async () => {
    live = await createLiveActivateHarness();
  });
  after(async () => {
    await live?.close();
  });

  test('a new live launch persists its mode, and a historical one backfills live', async () => {
    const { storyId } = await liveStory();
    const [row] = await live.rows<{ execution_mode: string }>(
      `select execution_mode from story_play_admission where story_id = $1 and base_sequence = 0`,
      [storyId],
    );
    assert.equal(row?.execution_mode, 'live');
    assert.equal(
      (await backfillRolledBack(live, dropIntentMode(storyId)))[storyId],
      'live',
    );
  });
});
