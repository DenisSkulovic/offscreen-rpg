// Migration 0017 backfill for story_play_admission.execution_mode (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Client } from 'pg';
import { applyMigrations } from '@offscreen/db/migrate';
import {
  MIGRATOR,
  REAL_HISTORY,
  provision,
  type StoryPlayFixture,
} from '../fixtures/postgres.js';

function historyThrough(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'sp-exec-mode-mig-'));
  mkdirSync(join(dir, 'meta'));
  const journal = JSON.parse(
    readFileSync(join(REAL_HISTORY, 'meta/_journal.json'), 'utf8'),
  ) as { entries: Array<{ tag: string }> };
  const lastIdx = journal.entries.findIndex((entry) => entry.tag === lastTag);
  assert.ok(lastIdx >= 0, `missing migration tag ${lastTag}`);
  const entries = journal.entries.slice(0, lastIdx + 1);
  for (const entry of entries) {
    cpSync(
      join(REAL_HISTORY, `${entry.tag}.sql`),
      join(dir, `${entry.tag}.sql`),
    );
  }
  journal.entries = entries;
  writeFileSync(
    join(dir, 'meta/_journal.json'),
    JSON.stringify(journal, null, 2),
  );
  return dir;
}

const PRE_0017 = historyThrough('0016_safe_maginty');

async function insertPreparedRoot(
  admin: Client,
  options: {
    readonly intent: string;
    readonly purpose?: 'prepared-opening' | 'initialization';
  },
): Promise<string> {
  const storyId = randomUUID();
  const admissionId = randomUUID();
  const collectionId = randomUUID();
  const memberId = randomUUID();
  const profileId = randomUUID();
  await admin.query(
    `insert into document_collection (id, title, owner_user_id, managed_scope_kind)
     values ($1, 'Managed', 'alice', 'story_managed')`,
    [collectionId],
  );
  await admin.query(
    `insert into story (id, title, lifecycle, managed_collection_id, current_configuration_revision)
     values ($1, 'Historical', 'active', $2, 1)`,
    [storyId, collectionId],
  );
  await admin.query(
    `insert into story_configuration (
       story_id, revision, profile_id, profile_revision_id, direction
     ) values ($1, 1, $2, $3, '"Begin."')`,
    [storyId, profileId, randomUUID()],
  );
  await admin.query(
    `insert into story_play_admission (
       id, story_id, purpose, base_sequence, member_id, configuration_revision, intent
     ) values ($1, $2, $3, 0, $4, 1, $5)`,
    [
      admissionId,
      storyId,
      options.purpose ?? 'prepared-opening',
      memberId,
      options.intent,
    ],
  );
  return storyId;
}

test('0017 backfills prepared roots without funded history to scripted', async (t) => {
  const fx: StoryPlayFixture = await provision(PRE_0017);
  t.after(() => fx.cleanup());
  const admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
  t.after(() => admin.end().catch(() => undefined));
  const storyId = await insertPreparedRoot(admin, {
    intent: JSON.stringify({ v: 1, kind: 'fixture' }),
  });
  const database = new URL(fx.migratorUrl).pathname.slice(1);
  await applyMigrations(
    {
      connectionString: fx.migratorUrl,
      expectedDatabase: database,
      expectedRole: MIGRATOR,
    },
    REAL_HISTORY,
  );
  const row = (
    await admin.query(
      `select execution_mode::text from story_play_admission
       where story_id = $1 and base_sequence = 0`,
      [storyId],
    )
  ).rows[0];
  assert.equal(row.execution_mode, 'scripted');
});

test('0017 refuses contradictory funded lane transports', async (t) => {
  const fx: StoryPlayFixture = await provision(PRE_0017);
  t.after(() => fx.cleanup());
  const admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
  t.after(() => admin.end().catch(() => undefined));
  const storyId = await insertPreparedRoot(admin, {
    purpose: 'initialization',
    intent: JSON.stringify({
      v: 1,
      kind: 'launch',
      selection: { executionMode: 'live' },
    }),
  });
  const laneScripted = randomUUID();
  const laneLive = randomUUID();
  const opScripted = randomUUID();
  const opLive = randomUUID();
  const attemptScripted = randomUUID();
  const attemptLive = randomUUID();
  const admissionId = (
    await admin.query(
      `select id from story_play_admission where story_id = $1 and base_sequence = 0`,
      [storyId],
    )
  ).rows[0].id;
  await admin.query(
    `insert into usage_lane (id, issuer, billing_namespace, mode, transport, revision, route_approvals, changed_at)
     values
       ($1, 'i1', 'n1', 'synthetic_only', 'scripted', 1, '[]'::jsonb, now()),
       ($2, 'i2', 'n2', 'live_enabled', 'live', 1, '[]'::jsonb, now())`,
    [laneScripted, laneLive],
  );
  await admin.query(
    `insert into usage_operation (
       id, lane_id, actor_id, route_id, route_version, price_digest, task_id, task_namespace,
       status, opened_at, expires_at, revision
     ) values
       ($1, $3, 'alice', 'r', '1', repeat('a', 64), $5, 'story-play', 'open', now(), now() + interval '1 hour', 1),
       ($2, $4, 'alice', 'r', '1', repeat('b', 64), $6, 'story-play', 'open', now(), now() + interval '1 hour', 1)`,
    [
      opScripted,
      opLive,
      laneScripted,
      laneLive,
      randomUUID(),
      randomUUID(),
    ],
  );
  await admin.query(
    `insert into story_play_attempt (id, admission_id, ordinal, status, usage_operation_id)
     values ($1, $3, 1, 'running', $4), ($2, $3, 2, 'running', $5)`,
    [attemptScripted, attemptLive, admissionId, opScripted, opLive],
  );
  const database = new URL(fx.migratorUrl).pathname.slice(1);
  await assert.rejects(
    () =>
      applyMigrations(
        {
          connectionString: fx.migratorUrl,
          expectedDatabase: database,
          expectedRole: MIGRATOR,
        },
        REAL_HISTORY,
      ),
    /contradictory funded transports/,
  );
});

after(async () => {
  for (const dir of [PRE_0017]) {
    rmSync(dir, { recursive: true, force: true });
  }
});