// WVW-07 T06b native proof of the migration 0006 privilege tail and catalog facts, exercised as the
// real `game_runtime` role. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import { insertCommand } from '../../../src/legacy/commands/receipts.js';
import { headRow, queryRows, seedStory } from '../../fixtures/rows.js';

let fx: StoryPlayFixture;
let rt: Client; // raw connection as game_runtime
let admin: Client; // migrator, catalog reads

before(async () => {
  fx = await provision();
  rt = new Client({ connectionString: fx.runtimeUrl });
  await rt.connect();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await rt.end().catch(() => undefined);
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

const denied = (e: unknown) =>
  e instanceof Error && 'code' in e && e.code === '42501';
const digest = (s: string) => createHash('sha256').update(s).digest('hex');

async function contentRow(): Promise<{ storyId: string; digest: string }> {
  const l = await seedStory(fx);
  const d = digest(`body-${String(Math.random())}`);
  // The runtime role may INSERT content (the admission path does).
  await rt.query(
    `insert into story_play_content (story_id, digest, media_type, byte_length, encoding, depth, chain_bytes, payload, class)
     values ($1, $2, 'text/plain', 4, 'raw', 0, 4, $3, 'optional')`,
    [l.storyId, d, Buffer.from('body')],
  );
  return { storyId: l.storyId, digest: d };
}

test('game_runtime takes a content row lock (FOR NO KEY UPDATE, FOR SHARE) without 42501', async () => {
  const c = await contentRow();
  await rt.query('begin');
  try {
    const r = await rt.query(
      'select digest from story_play_content where story_id = $1 and digest = $2 for no key update',
      [c.storyId, c.digest],
    );
    assert.equal(r.rowCount, 1);
    await rt.query('commit');
    await rt.query('begin');
    const s = await rt.query(
      'select digest from story_play_content where story_id = $1 and digest = $2 for share',
      [c.storyId, c.digest],
    );
    assert.equal(s.rowCount, 1);
  } finally {
    await rt.query('rollback');
  }
});

test('game_runtime updates only the granted content columns and cannot delete a content row', async () => {
  const c = await contentRow();
  const where = [c.storyId, c.digest];
  for (const set of [
    "class = 'authoritative'",
    "encoding = 'raw'",
    'depth = 0',
    'chain_bytes = 4',
    'base_digest = null',
    'payload = payload',
    'erased_at = erased_at',
  ]) {
    await rt.query(
      `update story_play_content set ${set} where story_id = $1 and digest = $2`,
      where,
    );
  }
  for (const set of [
    "media_type = 'text/html'",
    'byte_length = 5',
    "digest = '" + '0'.repeat(64) + "'",
    'story_id = story_id',
  ]) {
    await assert.rejects(
      rt.query(
        `update story_play_content set ${set} where story_id = $1 and digest = $2`,
        where,
      ),
      denied,
      set,
    );
  }
  await assert.rejects(
    rt.query(
      'delete from story_play_content where story_id = $1 and digest = $2',
      where,
    ),
    denied,
  );
  // The row survives.
  assert.equal(
    (
      await admin.query(
        'select 1 from story_play_content where story_id = $1 and digest = $2',
        where,
      )
    ).rowCount,
    1,
  );
});

test('command and working revision rows are insert-only for game_runtime', async () => {
  const l = await seedStory(fx);
  // The runtime role may insert a receipt; a seeded story has none.
  await fx.runtime.transaction((tx) =>
    insertCommand(tx, {
      actorUserId: l.owner.userId,
      commandKey: randomUUID(),
      kind: 'launch',
      intent: 'x',
      intentDigest: digest('x'),
      storyId: l.storyId,
      admissionId: l.admissionId,
      attemptId: l.attemptId,
    }),
  );
  assert.equal(
    (
      await admin.query(
        'select 1 from story_play_command where story_id = $1',
        [l.storyId],
      )
    ).rowCount,
    1,
  );
  await assert.rejects(
    rt.query(
      "update story_play_command set kind = 'launch' where story_id = $1",
      [l.storyId],
    ),
    denied,
  );
  await assert.rejects(
    rt.query('delete from story_play_command where story_id = $1', [l.storyId]),
    denied,
  );
  await assert.rejects(
    rt.query(
      "update story_play_working_revision set state = 'live' where false",
    ),
    denied,
  );
  await assert.rejects(
    rt.query('delete from story_play_working_revision where false'),
    denied,
  );
  assert.equal(
    (await rt.query('select 1 from story_play_working_revision where false'))
      .rowCount,
    0,
  );
});

test('game_runtime cannot DELETE the other Story Play relations but still updates them', async () => {
  const l = await seedStory(fx);
  for (const table of [
    'story_play_admission',
    'story_play_attempt',
    'working_set',
    'working_file',
    'working_receipt',
    'story_play_tool_effect',
  ]) {
    await assert.rejects(
      rt.query(`delete from ${table} where false`),
      denied,
      table,
    );
  }
  // Control: UPDATE is still granted on the mutable relations (an attempt transitions).
  const r = await rt.query(
    "update story_play_attempt set status = 'running' where id = $1",
    [l.attemptId],
  );
  assert.equal(r.rowCount, 1);
});

test('payload is STORAGE EXTERNAL and the three publication columns are STORED generated', async () => {
  const payload = headRow(
    await queryRows<{ attstorage: string }>(
      admin,
      `select attstorage from pg_attribute
       where attrelid = 'public.story_play_content'::regclass and attname = 'payload'`,
    ),
    'payload column',
  );
  assert.equal(payload.attstorage, 'e');
  const gen = await queryRows<{ attname: string; attgenerated: string }>(
    admin,
    `select attname, attgenerated from pg_attribute
       where attrelid = 'public.story_play_admission'::regclass
         and attname in ('publication_sequence', 'publication_kind', 'publication_provenance')
       order by attname`,
  );
  assert.deepEqual(gen, [
    { attname: 'publication_kind', attgenerated: 's' },
    { attname: 'publication_provenance', attgenerated: 's' },
    { attname: 'publication_sequence', attgenerated: 's' },
  ]);
  // Negative control: an ordinary column is neither generated nor external.
  const plain = headRow(
    await queryRows<{ attgenerated: string; attstorage: string }>(
      admin,
      `select attgenerated, attstorage from pg_attribute
       where attrelid = 'public.story_play_admission'::regclass and attname = 'intent'`,
    ),
    'intent column',
  );
  assert.equal(plain.attgenerated, '');
  assert.notEqual(plain.attstorage, 'e');
});
