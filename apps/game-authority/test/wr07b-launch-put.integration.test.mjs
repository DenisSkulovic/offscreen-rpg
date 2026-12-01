import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { and, eq, sql } from 'drizzle-orm';
import { storyLaunchRequestSchema } from '@offscreen/story-interface/story-launch';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { LocalDocumentStore } from '@offscreen/documents';
import { story } from '@offscreen/story-persistence/stories';
import { storyLaunch } from '@offscreen/story-persistence/launch';
import { storyPassage } from '@offscreen/story-persistence/stories';
import {
  destroyDisposableSandboxDatabase,
  provisionDisposableSandboxDatabase,
} from '@offscreen/lab-support';
import { StoryError } from '@offscreen/story-engine/stories';
import { createGameAuthoritySeam } from '../dist/src/application.js';

function entitlementProfile(revision) {
  return {
    schemaVersion: 1,
    id: 'wr07b-launch-entitlement.v1',
    revision,
    enabled: true,
    allowedRoutes: ['writer:launch'],
    defaultRoute: 'writer:launch',
    fundingModes: ['prepaid'],
    recovery: 'explicit-resume',
    limits: {
      maxInputTokensPerRequest: 8_000,
      maxSerializedBytesPerRequest: 65_536,
      maxGeneratedTokensPerRequest: 2_000,
      maxReasoningTokensPerRequest: 0,
      maxInputTokensPerOperation: 8_000,
      maxGeneratedTokensPerOperation: 2_000,
      maxModelRoundsPerOperation: 4,
      maxReadsPerOperation: 0,
      maxRetainedReadBytes: 0,
      maxMicrousdPerOperation: '250000',
      maxInFlightDispatches: 1,
      maxBackgroundJobsPerWindow: 0,
    },
    windows: [],
  };
}

async function withDisposable(run) {
  const runId = randomUUID();
  let provisioned;
  try {
    provisioned = await provisionDisposableSandboxDatabase({
      runId,
      confirmDisposableProvision: true,
      applyFullMigrations: true,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error ?? 'unknown');
    test.diagnostic(
      `NOT-RUN: disposable Postgres unavailable (${message}). Is Docker/postgres up?`,
    );
    return;
  }
  const database = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: provisioned.connectionString,
    }),
    () => {},
  );
  try {
    await run(database);
  } finally {
    await database.close().catch(() => undefined);
    await destroyDisposableSandboxDatabase({
      runId,
      confirmDisposableProvision: true,
    });
  }
}

async function insertUser(database, userId) {
  await database.db.execute(
    sql`insert into "user" (id, name, email, email_verified, created_at, updated_at)
        values (${userId}, ${'WR07B-T05'}, ${`${userId}@example.test`}, true, now(), now())`,
  );
}

async function seedLaunchGrant(database, userId) {
  const client = database.db.$client;
  const accountId = randomUUID();
  const runRowId = randomUUID();
  const grantId = randomUUID();
  await client.query(
    `INSERT INTO storyteller_funding (id, limit_microusd, stopped, verified_at)
     VALUES ($1, 250000, false, now())`,
    [accountId],
  );
  await client.query(
    `INSERT INTO storyteller_run (id, account_id, limit_microusd, max_attempts, enabled)
     VALUES ($1, $2, 250000, 4, true)`,
    [runRowId, accountId],
  );
  await client.query(
    `INSERT INTO storyteller_current_owner_grant (
       id, revision, user_id, account_id, run_id, entitlement_profile, restrictions, enabled,
       revoked_at, no_expiry, expires_at, requested_route, requested_funding_mode, operator_id,
       approval_identity
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, '[]'::jsonb, true, null, true, null, $7, 'prepaid', $8, $9)`,
    [
      grantId,
      1,
      userId,
      accountId,
      runRowId,
      JSON.stringify(entitlementProfile(1)),
      'writer:launch',
      'op-wr07b-t05',
      'approval-wr07b-t05',
    ],
  );
}

async function countStories(database, ownerId) {
  const rows = await database.db
    .select({ id: story.id })
    .from(story)
    .where(eq(story.ownerId, ownerId));
  return rows.length;
}

test('WR07B T05: putLaunch prompt BAH becomes ready and replays without second story', async () => {
  await withDisposable(async (database) => {
    const storageRoot = await mkdtemp(join(tmpdir(), 'wr07b-t05-'));
    const storage = new LocalDocumentStore(storageRoot);
    const seam = createGameAuthoritySeam(database, { documentStore: storage });
    const userId = `user_${randomUUID()}`;
    await insertUser(database, userId);
    await seedLaunchGrant(database, userId);
    const browserOperationId = randomUUID();
    const request = storyLaunchRequestSchema.parse({
      operationId: browserOperationId,
      source: { kind: 'prompt', prompt: 'BAH' },
    });

    const first = await seam.putLaunch({
      ownerId: userId,
      operationId: browserOperationId,
      body: request,
    });
    assert.equal(first.state, 'ready');
    assert.equal(first.sceneSequence, 1);
    assert.ok(first.storyId);

    const [passage] = await database.db
      .select()
      .from(storyPassage)
      .where(
        and(eq(storyPassage.storyId, first.storyId), eq(storyPassage.sequence, 1)),
      );
    assert.ok(passage?.contentDocumentHash);
    const stored = await storage.readSourcePassage(passage.contentDocumentHash);
    assert.equal(stored.content.paragraphs[0], 'BAH');

    const second = await seam.putLaunch({
      ownerId: userId,
      operationId: browserOperationId,
      body: request,
    });
    assert.equal(second.state, 'ready');
    assert.equal(second.storyId, first.storyId);
    assert.equal(await countStories(database, userId), 1);
  });
});

test('WR07B T05: launch negatives for owner, conflict, and id mismatch', async () => {
  await withDisposable(async (database) => {
    const storageRoot = await mkdtemp(join(tmpdir(), 'wr07b-t05-neg-'));
    const storage = new LocalDocumentStore(storageRoot);
    const seam = createGameAuthoritySeam(database, { documentStore: storage });
    const ownerId = `user_${randomUUID()}`;
    const otherId = `user_${randomUUID()}`;
    await insertUser(database, ownerId);
    await insertUser(database, otherId);
    await seedLaunchGrant(database, ownerId);
    const operationId = randomUUID();
    const request = storyLaunchRequestSchema.parse({
      operationId,
      source: { kind: 'prompt', prompt: 'Negative launch probe.' },
    });

    await seam.putLaunch({ ownerId, operationId, body: request });

    await assert.rejects(
      () => seam.getLaunch({ ownerId: otherId, operationId }),
      (error) => error instanceof StoryError && error.code === 'not_found',
    );
    await assert.rejects(
      () =>
        seam.putLaunch({
          ownerId: otherId,
          operationId,
          body: request,
        }),
      (error) => error instanceof StoryError && error.code === 'not_found',
    );

    const mismatchId = randomUUID();
    await assert.rejects(
      () =>
        seam.putLaunch({
          ownerId,
          operationId: mismatchId,
          body: request,
        }),
      (error) => error instanceof StoryError && error.code === 'conflict',
    );
    const untouchedOperationId = randomUUID();
    await assert.rejects(
      () =>
        seam.putLaunch({
          ownerId,
          operationId: untouchedOperationId,
          body: { ...request, operationId },
        }),
      (error) => error instanceof StoryError && error.code === 'conflict',
    );
    const untouchedRows = await database.db
      .select()
      .from(storyLaunch)
      .where(eq(storyLaunch.operationId, untouchedOperationId));
    assert.equal(untouchedRows.length, 0);

    const rowsBeforeConflict = await database.db
      .select()
      .from(storyLaunch)
      .where(eq(storyLaunch.ownerId, ownerId));
    assert.equal(rowsBeforeConflict.length, 1);

    const conflicting = storyLaunchRequestSchema.parse({
      operationId,
      source: { kind: 'prompt', prompt: 'Different body for same operation.' },
    });
    await assert.rejects(
      () => seam.putLaunch({ ownerId, operationId, body: conflicting }),
      (error) => error instanceof StoryError && error.code === 'conflict',
    );
  });
});
const GUARD_TABLES = [
  'story',
  'story_launch',
  'storyteller_writer_mission',
  'storyteller_operation',
  'storyteller_usage_allocation',
  'storyteller_publication',
];

async function snapshotDurable(database, storageRoot) {
  const client = database.db.$client;
  const counts = {};
  for (const table of GUARD_TABLES) {
    const result = await client.query(
      `SELECT count(*)::int AS n FROM "${table}"`,
    );
    counts[table] = result.rows[0].n;
  }
  const objects = (await readdir(storageRoot, { recursive: true })).sort();
  return { counts, objects };
}

test('PX-E1-01 T02: legacy opening guard rejects oversize openings with no durable side effects', async () => {
  await withDisposable(async (database) => {
    const storageRoot = await mkdtemp(join(tmpdir(), 'px-e1-01-t02-'));
    const storage = new LocalDocumentStore(storageRoot);
    const seam = createGameAuthoritySeam(database, { documentStore: storage });
    const ownerId = `user_${randomUUID()}`;
    await insertUser(database, ownerId);
    await seedLaunchGrant(database, ownerId);

    const admittedId = randomUUID();
    const admittedRequest = storyLaunchRequestSchema.parse({
      operationId: admittedId,
      source: { kind: 'prompt', prompt: 'a'.repeat(6000) },
    });
    const admitted = await seam.putLaunch({
      ownerId,
      operationId: admittedId,
      body: admittedRequest,
    });
    assert.equal(admitted.state, 'ready');
    const admittedBefore = await seam.getLaunch({
      ownerId,
      operationId: admittedId,
    });

    const rejectedRequests = [
      { kind: 'prompt', prompt: 'a'.repeat(6001) },
      { kind: 'prompt', prompt: 'a'.repeat(15000) },
      { kind: 'prompt', prompt: 'a'.repeat(24000) },
      {
        kind: 'preset',
        presetId: 'px-e1-01-preset',
        presetRootHash: 'a'.repeat(64),
        customPrompt: 'b'.repeat(6001),
      },
    ];
    for (const source of rejectedRequests) {
      const operationId = randomUUID();
      const body = storyLaunchRequestSchema.parse({ operationId, source });
      const before = await snapshotDurable(database, storageRoot);
      await assert.rejects(
        () => seam.putLaunch({ ownerId, operationId, body }),
        (error) =>
          error instanceof StoryError &&
          error.code === 'invalid' &&
          error.reason === 'legacy_opening_prompt_unsupported',
      );
      const after = await snapshotDurable(database, storageRoot);
      assert.deepEqual(after, before);
      const rows = await database.db
        .select()
        .from(storyLaunch)
        .where(eq(storyLaunch.operationId, operationId));
      assert.equal(rows.length, 0);
      await assert.rejects(
        () => seam.getLaunch({ ownerId, operationId }),
        (error) => error instanceof StoryError && error.code === 'not_found',
      );
    }

    const admittedAfter = await seam.getLaunch({
      ownerId,
      operationId: admittedId,
    });
    assert.deepEqual(admittedAfter, admittedBefore);
    assert.equal(await countStories(database, ownerId), 1);

    // 24001 fails input parsing before the guard.
    assert.equal(
      storyLaunchRequestSchema.safeParse({
        operationId: randomUUID(),
        source: { kind: 'prompt', prompt: 'a'.repeat(24001) },
      }).success,
      false,
    );
    const parseId = randomUUID();
    await assert.rejects(
      () =>
        seam.putLaunch({
          ownerId,
          operationId: parseId,
          body: {
            operationId: parseId,
            source: { kind: 'prompt', prompt: 'a'.repeat(24001) },
          },
        }),
      (error) =>
        error instanceof StoryError &&
        error.code === 'invalid' &&
        error.reason === undefined,
    );

    // Precedence retained: owner scope and id mismatch precede the guard.
    const otherId = `user_${randomUUID()}`;
    await insertUser(database, otherId);
    await assert.rejects(
      () =>
        seam.putLaunch({
          ownerId: otherId,
          operationId: admittedId,
          body: admittedRequest,
        }),
      (error) => error instanceof StoryError && error.code === 'not_found',
    );
    const oversize = storyLaunchRequestSchema.parse({
      operationId: randomUUID(),
      source: { kind: 'prompt', prompt: 'a'.repeat(6001) },
    });
    await assert.rejects(
      () =>
        seam.putLaunch({
          ownerId,
          operationId: randomUUID(),
          body: oversize,
        }),
      (error) => error instanceof StoryError && error.code === 'conflict',
    );

    // Uncustomized preset keeps its fallback opening: the guard must not fire.
    const presetId = randomUUID();
    const preset = storyLaunchRequestSchema.parse({
      operationId: presetId,
      source: {
        kind: 'preset',
        presetId: 'px-e1-01-preset',
        presetRootHash: 'a'.repeat(64),
      },
    });
    try {
      await seam.putLaunch({ ownerId, operationId: presetId, body: preset });
    } catch (error) {
      assert.ok(
        !(
          error instanceof StoryError &&
          error.reason === 'legacy_opening_prompt_unsupported'
        ),
        'uncustomized preset must not hit the legacy opening guard',
      );
    }
  });
});
