import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, after, before } from 'node:test';
import {
  createDatabase,
  DatabaseTransactionError,
  readDatabaseConfig,
} from '../../../../../../packages/foundation/db/dist/src/index.js';
import {
  MAX_DRAFT_BODY_BYTES,
  MAX_WORKBENCH_ACCEPTED_EDIT_BYTES,
  MAX_WORKBENCH_EDITS,
  saveDraft,
  SaveDraftRefusal,
  type SaveDraftInput,
  type TrustedWorkbenchScope,
} from './save-draft.ts';

const url = process.env['DATABASE_TEST_URL'];
const __dirname = dirname(fileURLToPath(import.meta.url));

if (!url) {
  throw new Error(
    'DATABASE_TEST_URL is required for specimen integration tests (disposable offscreen_db_test on loopback).',
  );
}

const parsed = new URL(url);
if (parsed.pathname !== '/offscreen_db_test') {
  throw new Error('DATABASE_TEST_URL must target /offscreen_db_test.');
}
if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
  throw new Error('DATABASE_TEST_URL must use loopback.');
}

const database = createDatabase(
  readDatabaseConfig({ DATABASE_URL: url }),
  (error) => {
    throw error;
  },
);

type FixtureIds = Readonly<{
  ownerId: string;
  campaignId: string;
  operationId: string;
  workbenchId: string;
  documentId: string;
  baseSnapshotId: string;
  baseRevisionId: string;
}>;

function scope(ids: FixtureIds): TrustedWorkbenchScope {
  return {
    ownerId: ids.ownerId,
    campaignId: ids.campaignId,
    operationId: ids.operationId,
    workbenchId: ids.workbenchId,
  };
}

function input(
  partial: Partial<SaveDraftInput> & Pick<SaveDraftInput, 'requestId'>,
  bodyText: string,
  version = 1,
): SaveDraftInput {
  return {
    documentId: partial.documentId ?? ids.documentId,
    expectedVersion: partial.expectedVersion ?? version,
    body: Buffer.from(bodyText, 'utf8'),
    ...partial,
  };
}

let ids: FixtureIds;

async function applySchema(): Promise<void> {
  const ddl = await readFile(join(__dirname, 'schema.sql'), 'utf8');
  await database.withClient({ operationName: 'specimen.schema' }, async (client) => {
    await client.query('DROP SCHEMA IF EXISTS specimen_lib_wb_replacement CASCADE');
    await client.query(ddl);
  });
}

async function installCounterFailureTrigger(): Promise<void> {
  await database.withClient({ operationName: 'specimen.trigger' }, async (client) => {
    await client.query(`
      CREATE OR REPLACE FUNCTION specimen_lib_wb_replacement.induce_counter_failure()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.owner_id = 'specimen-counter-failure' THEN
          RAISE EXCEPTION 'induced counter update failure' USING ERRCODE = 'P0001';
        END IF;
        RETURN NEW;
      END;
      $$;
    `);
    await client.query(`
      DROP TRIGGER IF EXISTS induce_counter_failure_trg
        ON specimen_lib_wb_replacement.workbench;
    `);
    await client.query(`
      CREATE TRIGGER induce_counter_failure_trg
        BEFORE UPDATE ON specimen_lib_wb_replacement.workbench
        FOR EACH ROW EXECUTE FUNCTION specimen_lib_wb_replacement.induce_counter_failure();
    `);
  });
}

async function seedOpenWorkbench(
  fixture: FixtureIds,
  body: string,
  version = 1,
  overrides: Partial<{
    editCount: number;
    acceptedBytes: number;
    ownerId: string;
    status: 'open' | 'closed';
  }> = {},
): Promise<void> {
  await database.withClient({ operationName: 'specimen.seed' }, async (client) => {
    await client.query(
      `
      INSERT INTO specimen_lib_wb_replacement.workbench (
        id, owner_id, campaign_id, operation_id, base_snapshot_id,
        status, edit_count, accepted_edit_bytes
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `,
      [
        fixture.workbenchId,
        overrides.ownerId ?? fixture.ownerId,
        fixture.campaignId,
        fixture.operationId,
        fixture.baseSnapshotId,
        overrides.status ?? 'open',
        overrides.editCount ?? 0,
        overrides.acceptedBytes ?? 0,
      ],
    );
    await client.query(
      `
      INSERT INTO specimen_lib_wb_replacement.draft (
        workbench_id, document_id, base_revision_id, base_generation, body, version
      ) VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [
        fixture.workbenchId,
        fixture.documentId,
        fixture.baseRevisionId,
        1,
        Buffer.from(body, 'utf8'),
        version,
      ],
    );
  });
}

async function readDraftVersion(workbenchId: string, documentId: string): Promise<number> {
  return database.withClient({ operationName: 'specimen.read' }, async (client) => {
    const result = await client.query<{ version: number }>(
      `
      SELECT version FROM specimen_lib_wb_replacement.draft
      WHERE workbench_id = $1 AND document_id = $2
      `,
      [workbenchId, documentId],
    );
    return result.rows[0]!.version;
  });
}

async function readWorkbenchCounters(workbenchId: string): Promise<{
  editCount: number;
  acceptedBytes: number;
}> {
  return database.withClient({ operationName: 'specimen.read' }, async (client) => {
    const result = await client.query<{
      edit_count: number;
      accepted_edit_bytes: number;
    }>(
      `
      SELECT edit_count, accepted_edit_bytes
      FROM specimen_lib_wb_replacement.workbench
      WHERE id = $1
      `,
      [workbenchId],
    );
    return {
      editCount: result.rows[0]!.edit_count,
      acceptedBytes: result.rows[0]!.accepted_edit_bytes,
    };
  });
}

async function receiptCount(workbenchId: string): Promise<number> {
  return database.withClient({ operationName: 'specimen.read' }, async (client) => {
    const result = await client.query<{ count: string }>(
      `
      SELECT COUNT(*)::text AS count
      FROM specimen_lib_wb_replacement.edit_receipt
      WHERE workbench_id = $1
      `,
      [workbenchId],
    );
    return Number(result.rows[0]!.count);
  });
}

before(async () => {
  ids = {
    ownerId: 'owner-specimen',
    campaignId: randomUUID(),
    operationId: randomUUID(),
    workbenchId: randomUUID(),
    documentId: randomUUID(),
    baseSnapshotId: randomUUID(),
    baseRevisionId: 'base-rev-1',
  };
  await applySchema();
  await installCounterFailureTrigger();
});

after(async () => {
  await database.close();
});

test('successful edit increments version and workbench counters', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, '# Title\n\nOriginal.');
  const requestId = randomUUID();
  const result = await saveDraft(database, scope(local), input({ requestId }, '# Title\n\nEdited.'));
  assert.equal(result.resultingVersion, 2);
  assert.equal(await readDraftVersion(local.workbenchId, local.documentId), 2);
  const counters = await readWorkbenchCounters(local.workbenchId);
  assert.equal(counters.editCount, 1);
  assert.equal(counters.acceptedBytes, Buffer.byteLength('# Title\n\nEdited.', 'utf8'));
});

test('exact request replay returns prior version without charging again', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Body one.');
  const requestId = randomUUID();
  const payload = input({ requestId }, 'Body two.');
  const first = await saveDraft(database, scope(local), payload);
  const countersAfterFirst = await readWorkbenchCounters(local.workbenchId);
  const replay = await saveDraft(database, scope(local), payload);
  assert.equal(replay.resultingVersion, first.resultingVersion);
  const countersAfterReplay = await readWorkbenchCounters(local.workbenchId);
  assert.equal(countersAfterReplay.editCount, countersAfterFirst.editCount);
  assert.equal(countersAfterReplay.acceptedBytes, countersAfterFirst.acceptedBytes);
});

test('same request id with changed body returns replay conflict', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Alpha.');
  const requestId = randomUUID();
  await saveDraft(database, scope(local), input({ requestId }, 'Beta.'));
  await assert.rejects(
    () => saveDraft(database, scope(local), input({ requestId }, 'Gamma.')),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'replay-conflict',
  );
});

test('same request id with changed document id returns replay conflict', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Alpha.');
  const requestId = randomUUID();
  await saveDraft(database, scope(local), input({ requestId }, 'Beta.'));
  await assert.rejects(
    () =>
      saveDraft(database, scope(local), {
        requestId,
        documentId: randomUUID(),
        expectedVersion: 1,
        body: Buffer.from('Beta.', 'utf8'),
      }),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'replay-conflict',
  );
});

test('same request id with changed expected version returns replay conflict', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Alpha.');
  const requestId = randomUUID();
  await saveDraft(database, scope(local), input({ requestId }, 'Beta.'));
  await assert.rejects(
    () =>
      saveDraft(database, scope(local), {
        requestId,
        documentId: local.documentId,
        expectedVersion: 2,
        body: Buffer.from('Beta.', 'utf8'),
      }),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'replay-conflict',
  );
});

test('concurrent edits against the same expected version: one succeeds', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Concurrent base.');
  const firstRequest = randomUUID();
  const secondRequest = randomUUID();
  const outcomes = await Promise.allSettled([
    saveDraft(database, scope(local), input({ requestId: firstRequest }, 'Winner A.')),
    saveDraft(database, scope(local), input({ requestId: secondRequest }, 'Winner B.')),
  ]);
  const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
  const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  const failure = (rejected[0] as PromiseRejectedResult).reason;
  assert.ok(
    failure instanceof SaveDraftRefusal &&
      (failure.code === 'version-conflict' || failure.name === 'AffectedRowConflictError'),
  );
});

test('cross-owner trusted scope is refused', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Owned.');
  await assert.rejects(
    () =>
      saveDraft(
        database,
        { ...scope(local), ownerId: 'foreign-owner' },
        input({ requestId: randomUUID() }, 'Nope.'),
      ),
    (error: unknown) =>
      error instanceof SaveDraftRefusal && error.code === 'workbench-unavailable',
  );
});

test('cross-workbench id in trusted scope is refused', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Owned.');
  await assert.rejects(
    () =>
      saveDraft(
        database,
        { ...scope(local), workbenchId: randomUUID() },
        input({ requestId: randomUUID() }, 'Nope.'),
      ),
    (error: unknown) =>
      error instanceof SaveDraftRefusal && error.code === 'workbench-unavailable',
  );
});

test('unknown document id is refused', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Known.');
  await assert.rejects(
    () =>
      saveDraft(database, scope(local), {
        requestId: randomUUID(),
        documentId: randomUUID(),
        expectedVersion: 1,
        body: Buffer.from('Unknown doc.', 'utf8'),
      }),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'draft-unavailable',
  );
});

test('closed workbench is refused', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Frozen.', 1, { status: 'closed' });
  await assert.rejects(
    () => saveDraft(database, scope(local), input({ requestId: randomUUID() }, 'Edit.')),
    (error: unknown) =>
      error instanceof SaveDraftRefusal && error.code === 'workbench-unavailable',
  );
});

test('edit-count limit is refused', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Limited.', 1, { editCount: MAX_WORKBENCH_EDITS });
  await assert.rejects(
    () => saveDraft(database, scope(local), input({ requestId: randomUUID() }, 'One more.')),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'edit-limit',
  );
});

test('cumulative byte limit is refused', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  const nearLimit = MAX_WORKBENCH_ACCEPTED_EDIT_BYTES - 4;
  await seedOpenWorkbench(local, 'Tiny.', 1, { acceptedBytes: nearLimit });
  await assert.rejects(
    () =>
      saveDraft(
        database,
        scope(local),
        input({ requestId: randomUUID() }, '12345', 1),
      ),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'byte-limit',
  );
});

test('oversized body is refused before database access', async () => {
  const local = { ...ids, workbenchId: randomUUID() };
  await seedOpenWorkbench(local, 'Small.');
  const oversized = Buffer.alloc(MAX_DRAFT_BODY_BYTES + 1, 0x61);
  await assert.rejects(
    () =>
      saveDraft(database, scope(local), {
        requestId: randomUUID(),
        documentId: local.documentId,
        expectedVersion: 1,
        body: oversized,
      }),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'invalid-input',
  );
});

test('induced counter write failure rolls back draft and receipt', async () => {
  const local = {
    ...ids,
    ownerId: 'specimen-counter-failure',
    workbenchId: randomUUID(),
  };
  await seedOpenWorkbench(local, 'Rollback.', 1, { ownerId: local.ownerId });
  await assert.rejects(
    () => saveDraft(database, scope(local), input({ requestId: randomUUID() }, 'Should rollback.')),
    (error: unknown) => error instanceof DatabaseTransactionError,
  );
  assert.equal(await readDraftVersion(local.workbenchId, local.documentId), 1);
  assert.equal(await receiptCount(local.workbenchId), 0);
  const counters = await readWorkbenchCounters(local.workbenchId);
  assert.equal(counters.editCount, 0);
  assert.equal(counters.acceptedBytes, 0);
});