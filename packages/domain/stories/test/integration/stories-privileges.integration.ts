// WVW-R02 native proof of the migration 0004 least-privilege tail, exercised as the real
// `game_runtime` role (never the migrator or a superuser). Requires DB_TEST_ADMIN_URL; serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { z } from 'zod';
import { createCollection } from '@offscreen/document-collections';
import { createProfile } from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
import { createStory } from '../../src/index.js';
import { must } from '../fixtures/must.js';
import { provision, type StoriesFixture } from '../fixtures/postgres.js';
import {
  SETTINGS_COLUMNS,
  SETTINGS_VALUES,
  creativeSettings,
} from '../fixtures/settings.js';

let fx: StoriesFixture;
let rt: Client; // raw connection as game_runtime
let admin: Client; // migrator, read-only catalog checks
let db: Db;

before(async () => {
  fx = await provision();
  db = fx.runtime;
  rt = new Client({ connectionString: fx.runtimeUrl });
  await rt.connect();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  // `before` may have failed part-way: whatever it did not assign is not there to close.
  const made: { rt?: Client; admin?: Client; fx?: StoriesFixture } = {
    rt,
    admin,
    fx,
  };
  await made.rt?.end().catch(() => undefined);
  await made.admin?.end().catch(() => undefined);
  await made.fx?.cleanup();
});

type Priv = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
const MATRIX: Record<string, Record<Priv, boolean>> = {
  story: { SELECT: true, INSERT: true, UPDATE: true, DELETE: false },
  story_member: { SELECT: true, INSERT: true, UPDATE: true, DELETE: true },
  story_configuration: {
    SELECT: true,
    INSERT: true,
    UPDATE: false,
    DELETE: false,
  },
  story_configuration_reference: {
    SELECT: true,
    INSERT: true,
    UPDATE: false,
    DELETE: false,
  },
  story_receipt: { SELECT: true, INSERT: true, UPDATE: false, DELETE: false },
};
const PRIVS: Priv[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];

const errorCode = z.object({ code: z.string().optional() });
async function attempt(text: string, params: unknown[] = []) {
  try {
    const r = await rt.query(text, params);
    return { ok: true as const, rowCount: r.rowCount };
  } catch (e) {
    return { ok: false as const, code: errorCode.safeParse(e).data?.code };
  }
}

test('game_runtime is an ordinary role with no inherited or PUBLIC bypass', async () => {
  const me = await rt.query<{ u: string }>('select current_user as u');
  assert.equal(must(me.rows[0]).u, 'game_runtime');
  const role = must(
    (
      await admin.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
        `select rolsuper, rolbypassrls, rolcreaterole, rolinherit from pg_roles where rolname = 'game_runtime'`,
      )
    ).rows[0],
  );
  assert.equal(role.rolsuper, false);
  assert.equal(role.rolbypassrls, false);
  const memberOf = await admin.query(
    `select r.rolname from pg_auth_members m join pg_roles r on r.oid = m.roleid
     join pg_roles u on u.oid = m.member where u.rolname = 'game_runtime'`,
  );
  assert.deepEqual(
    memberOf.rows,
    [],
    'game_runtime must have no role memberships',
  );
  const grants = await admin.query<{
    table_name: string;
    grantee: string;
    privilege_type: Priv;
  }>(
    `select table_name, grantee, privilege_type from information_schema.role_table_grants
     where table_schema = 'public' and table_name = any($1) and grantee in ('PUBLIC', 'game_runtime')`,
    [Object.keys(MATRIX)],
  );
  assert.deepEqual(
    grants.rows.filter((g) => g.grantee === 'PUBLIC'),
    [],
    'no PUBLIC grant on story tables',
  );
  for (const [table, expected] of Object.entries(MATRIX)) {
    const held = grants.rows
      .filter((g) => g.table_name === table && g.grantee === 'game_runtime')
      .map((g) => g.privilege_type);
    for (const p of PRIVS) {
      assert.equal(held.includes(p), expected[p], `grant ${table} ${p}`);
    }
  }
});

test('has_table_privilege matches the intended matrix', async () => {
  for (const [table, expected] of Object.entries(MATRIX)) {
    for (const p of PRIVS) {
      const r = await admin.query<{ h: boolean }>(
        `select has_table_privilege('game_runtime', $1, $2) as h`,
        [`public.${table}`, p],
      );
      assert.equal(must(r.rows[0]).h, expected[p], `${table} ${p}`);
    }
  }
});

test('real runtime DML attempts match the matrix (denied is SQLSTATE 42501)', async () => {
  // Parents through the real operations, as the runtime role.
  const prof = await createProfile(db, {
    actorId: 'alice',
    requestKey: randomUUID(),
    content: {
      name: 'Dry wit',
      description: 'priv probe',
      body: 'Narrate plainly.',
      presentation: {},
      skillVersionIds: [],
    },
  });
  assert.equal(prof.status, 'applied');
  if (!prof.revisionId) {
    throw new Error('profile');
  }
  const mk = async (title: string) => {
    const c = await createCollection(
      db,
      { userId: 'alice' },
      {
        operationId: randomUUID(),
        title,
      },
    );
    assert.equal(c.kind, 'created');
    return c.collectionId;
  };
  const refSource = await mk('Lore');
  const spare = await mk('Spare managed target');
  const s = await createStory(
    db,
    { userId: 'alice' },
    {
      operationId: randomUUID(),
      title: 'Probe',
      profilePin: { profileId: prof.profileId, revisionId: prof.revisionId },
      direction: 'Begin.',
      references: [{ collectionId: refSource, edition: 0 }],
      creativeSettings,
    },
  );
  assert.equal(s.kind, 'created', JSON.stringify(s));
  const storyId = s.storyId;
  const observed: Record<string, Partial<Record<Priv, string>>> = {};
  const note = (
    t: string,
    p: Priv,
    r: { ok: boolean; code?: string | undefined },
  ) => {
    (observed[t] ??= {})[p] = r.ok ? 'allowed' : `denied ${String(r.code)}`;
    const expectOk = must(MATRIX[t])[p];
    assert.equal(r.ok, expectOk, `${t} ${p}: ${JSON.stringify(r)}`);
    if (!expectOk) {
      assert.equal(r.code, '42501', `${t} ${p} sqlstate`);
    }
  };
  const ins = randomUUID();

  // story
  note(
    'story',
    'SELECT',
    await attempt('select id from story where id = $1', [storyId]),
  );
  note(
    'story',
    'INSERT',
    await attempt(
      `insert into story (id, title, lifecycle, managed_collection_id, current_configuration_revision)
     values ($1, 'Raw', 'active', $2, 1)`,
      [ins, spare],
    ),
  );
  note(
    'story',
    'UPDATE',
    await attempt(`update story set title = 'Renamed' where id = $1`, [
      storyId,
    ]),
  );
  note(
    'story',
    'DELETE',
    await attempt('delete from story where id = $1', [ins]),
  );

  // story_member
  const mid = randomUUID();
  note(
    'story_member',
    'SELECT',
    await attempt('select id from story_member where story_id = $1', [storyId]),
  );
  note(
    'story_member',
    'INSERT',
    await attempt(
      `insert into story_member (id, story_id, user_id, can_admin, can_read, can_play)
     values ($1, $2, 'dave', false, true, true)`,
      [mid, storyId],
    ),
  );
  note(
    'story_member',
    'UPDATE',
    await attempt('update story_member set can_play = false where id = $1', [
      mid,
    ]),
  );
  note(
    'story_member',
    'DELETE',
    await attempt('delete from story_member where id = $1', [mid]),
  );

  // story_configuration (revision 2 insert; update/delete target the existing revision 1)
  note(
    'story_configuration',
    'SELECT',
    await attempt(
      'select revision from story_configuration where story_id = $1',
      [storyId],
    ),
  );
  note(
    'story_configuration',
    'INSERT',
    await attempt(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction, ${SETTINGS_COLUMNS})
     values ($1, 2, $2, $3, '"Again."', ${SETTINGS_VALUES})`,
      [storyId, prof.profileId, prof.revisionId],
    ),
  );
  note(
    'story_configuration',
    'UPDATE',
    await attempt(
      `update story_configuration set direction = '"Edited."' where story_id = $1 and revision = 1`,
      [storyId],
    ),
  );
  for (const column of ['creative_settings', 'template_key']) {
    const edited = await attempt(
      `update story_configuration set ${column} = ${column} where story_id = $1`,
      [storyId],
    );
    assert.deepEqual(edited, { ok: false, code: '42501' }, column);
  }
  note(
    'story_configuration',
    'DELETE',
    await attempt(
      'delete from story_configuration where story_id = $1 and revision = 1',
      [storyId],
    ),
  );

  // story_configuration_reference (insert a second reference under revision 2)
  note(
    'story_configuration_reference',
    'SELECT',
    await attempt(
      'select alias from story_configuration_reference where story_id = $1',
      [storyId],
    ),
  );
  note(
    'story_configuration_reference',
    'INSERT',
    await attempt(
      `insert into story_configuration_reference (story_id, configuration_revision, collection_id, edition, alias)
     values ($1, 2, $2, 0, 'probe-ref')`,
      [storyId, refSource],
    ),
  );
  note(
    'story_configuration_reference',
    'UPDATE',
    await attempt(
      `update story_configuration_reference set alias = 'changed' where story_id = $1`,
      [storyId],
    ),
  );
  note(
    'story_configuration_reference',
    'DELETE',
    await attempt(
      'delete from story_configuration_reference where story_id = $1',
      [storyId],
    ),
  );

  // story_receipt
  const rkey = randomUUID();
  note(
    'story_receipt',
    'SELECT',
    await attempt('select key from story_receipt where story_id = $1', [
      storyId,
    ]),
  );
  note(
    'story_receipt',
    'INSERT',
    await attempt(
      `insert into story_receipt (actor_user_id, key, action, intent, digest, story_id)
     values ('alice', $1, 'save-configuration', 'probe', repeat('a', 64), $2)`,
      [rkey, storyId],
    ),
  );
  note(
    'story_receipt',
    'UPDATE',
    await attempt(`update story_receipt set intent = 'x' where key = $1`, [
      rkey,
    ]),
  );
  note(
    'story_receipt',
    'DELETE',
    await attempt('delete from story_receipt where key = $1', [rkey]),
  );

  console.log('observed matrix', JSON.stringify(observed));

  // Immutable history survived the denied statements.
  const kept = await admin.query(
    `select (select count(*)::int from story_configuration where story_id = $1 and direction = '"Edited."') as edited,
            (select count(*)::int from story_configuration where story_id = $1) as configs,
            (select count(*)::int from story_receipt where key = $2) as receipts,
            (select count(*)::int from story_configuration_reference where story_id = $1 and alias = 'changed') as changed,
            (select count(*)::int from story where id = $3) as deleted_story`,
    [storyId, rkey, ins],
  );
  assert.deepEqual(kept.rows[0], {
    edited: 0,
    configs: 2,
    receipts: 1,
    changed: 0,
    deleted_story: 1,
  });
});

test('storyteller_profile_revision keeps its new unique constraint, untouched', async () => {
  const r = await admin.query<{ def: string }>(
    `select pg_get_constraintdef(oid) as def from pg_constraint
     where conname = 'storyteller_profile_revision_profile_id_id_key' and contype = 'u'`,
  );
  assert.equal(r.rowCount, 1);
  assert.match(must(r.rows[0]).def, /UNIQUE \(profile_id, id\)/);
});
