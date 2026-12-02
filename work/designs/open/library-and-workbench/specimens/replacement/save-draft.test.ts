import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, after, before } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  createDatabase,
  DatabaseTransactionError,
  readDatabaseConfig,
  type Database,
  type TransactionPolicy,
} from '../../../../../../packages/foundation/db/dist/src/index.js';
import {
  MAX_DRAFT_BODY_BYTES,
  MAX_WORKBENCH_ACCEPTED_EDIT_BYTES,
  MAX_WORKBENCH_EDITS,
  saveDraft,
  SaveDraftRefusal,
  saveDraftTransactionPolicy,
  type SaveDraftInput,
  type TrustedWorkbenchScope,
} from './save-draft.ts';

const SPECIMEN_SCHEMA = 'specimen_lib_wb_replacement';
const __dirname = dirname(fileURLToPath(import.meta.url));

function requireDatabaseTestUrl(): string {
  const url = process.env['DATABASE_TEST_URL'];
  if (!url) {
    throw new Error(
      'DATABASE_TEST_URL is required (explicit disposable offscreen_db_test on loopback).',
    );
  }
  const parsed = new URL(url);
  if (parsed.pathname !== '/offscreen_db_test') {
    throw new Error('DATABASE_TEST_URL must target database offscreen_db_test.');
  }
  if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
    throw new Error('DATABASE_TEST_URL must use loopback host.');
  }
  if (parsed.search.length > 0) {
    throw new Error('DATABASE_TEST_URL must not include query-string connection overrides.');
  }
  return url;
}

const databaseUrl = requireDatabaseTestUrl();
const database = createDatabase(
  readDatabaseConfig({ DATABASE_URL: databaseUrl }),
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

function freshFixture(overrides: Partial<FixtureIds> = {}): FixtureIds {
  return {
    ownerId: 'owner-specimen',
    campaignId: randomUUID(),
    operationId: randomUUID(),
    workbenchId: randomUUID(),
    documentId: randomUUID(),
    baseSnapshotId: randomUUID(),
    baseRevisionId: 'base-rev-1',
    ...overrides,
  };
}

function scope(ids: FixtureIds): TrustedWorkbenchScope {
  return {
    ownerId: ids.ownerId,
    campaignId: ids.campaignId,
    operationId: ids.operationId,
    workbenchId: ids.workbenchId,
  };
}

function buildInput(
  fixture: FixtureIds,
  partial: Partial<SaveDraftInput> & Pick<SaveDraftInput, 'requestId'>,
  bodyText: string,
  version = 1,
): SaveDraftInput {
  return {
    documentId: partial.documentId ?? fixture.documentId,
    expectedVersion: partial.expectedVersion ?? version,
    body: Buffer.from(bodyText, 'utf8'),
    ...partial,
  };
}

let schemaCreatedByThisRun = false;

function schemaSetupPolicy(): TransactionPolicy {
  return {
    ...saveDraftTransactionPolicy(),
    name: 'specimen.library-workbench.schema-setup',
    readOnly: false,
  };
}

async function specimenSchemaPresent(): Promise<boolean> {
  return database.withClient({ operationName: 'specimen.schema.probe' }, async (client) => {
    const result = await client.query<{ present: number }>(
      `SELECT 1 AS present FROM pg_catalog.pg_namespace WHERE nspname = $1`,
      [SPECIMEN_SCHEMA],
    );
    return result.rows.length > 0;
  });
}

async function acquireSpecimenSchema(): Promise<void> {
  if (await specimenSchemaPresent()) {
    throw new Error(
      `Refusing to run: schema ${SPECIMEN_SCHEMA} already exists on this database.`,
    );
  }
  const ddl = await readFile(join(__dirname, 'schema.sql'), 'utf8');
  const statements = ddl
    .split(/;\s*\n/)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0 && !statement.startsWith('--'));

  await database.transaction(schemaSetupPolicy(), async (tx) => {
    const inside = await tx.execute(sql`
      SELECT 1 AS present
      FROM pg_catalog.pg_namespace
      WHERE nspname = ${SPECIMEN_SCHEMA}
    `);
    if (inside.rows.length > 0) {
      throw new Error(
        `Refusing to run: schema ${SPECIMEN_SCHEMA} already exists on this database.`,
      );
    }
    await tx.execute(sql.raw(`CREATE SCHEMA ${SPECIMEN_SCHEMA}`));
    for (const statement of statements) {
      await tx.execute(sql.raw(statement));
    }
  });

  schemaCreatedByThisRun = true;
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

async function readDraftBody(workbenchId: string, documentId: string): Promise<Buffer> {
  return database.withClient({ operationName: 'specimen.read' }, async (client) => {
    const result = await client.query<{ body: Buffer }>(
      `
      SELECT body FROM specimen_lib_wb_replacement.draft
      WHERE workbench_id = $1 AND document_id = $2
      `,
      [workbenchId, documentId],
    );
    return result.rows[0]!.body;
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

function installTransactionProbe(db: Database): {
  get callCount(): number;
  restore: () => void;
} {
  let callCount = 0;
  const original = db.transaction.bind(db);
  (db as Database & { transaction: Database['transaction'] }).transaction = (
    policy,
    run,
  ) => {
    callCount += 1;
    return original(policy, run);
  };
  return {
    get callCount() {
      return callCount;
    },
    restore() {
      (db as Database & { transaction: Database['transaction'] }).transaction = original;
    },
  };
}

before(async () => {
  await acquireSpecimenSchema();
  await installCounterFailureTrigger();
});

after(async () => {
  if (schemaCreatedByThisRun) {
    await database.withClient({ operationName: 'specimen.schema.cleanup' }, async (client) => {
      await client.query(`DROP SCHEMA ${SPECIMEN_SCHEMA} CASCADE`);
    });
    schemaCreatedByThisRun = false;
  }
  await database.close();
});

test('successful edit increments version and workbench counters', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, '# Title\n\nOriginal.');
  const requestId = randomUUID();
  const edited = '# Title\n\nEdited.';
  const result = await saveDraft(
    database,
    scope(fixture),
    buildInput(fixture, { requestId }, edited),
  );
  assert.equal(result.resultingVersion, 2);
  assert.equal(await readDraftVersion(fixture.workbenchId, fixture.documentId), 2);
  const counters = await readWorkbenchCounters(fixture.workbenchId);
  assert.equal(counters.editCount, 1);
  assert.equal(counters.acceptedBytes, Buffer.byteLength(edited, 'utf8'));
});

test('exact request replay returns prior version without charging again', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Body one.');
  const requestId = randomUUID();
  const payload = buildInput(fixture, { requestId }, 'Body two.');
  const first = await saveDraft(database, scope(fixture), payload);
  const countersAfterFirst = await readWorkbenchCounters(fixture.workbenchId);
  const replay = await saveDraft(database, scope(fixture), payload);
  assert.equal(replay.resultingVersion, first.resultingVersion);
  const countersAfterReplay = await readWorkbenchCounters(fixture.workbenchId);
  assert.equal(countersAfterReplay.editCount, countersAfterFirst.editCount);
  assert.equal(countersAfterReplay.acceptedBytes, countersAfterFirst.acceptedBytes);
});

test('exact replay after a later successful edit leaves counters unchanged', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Alpha.');
  const firstRequest = randomUUID();
  const firstPayload = buildInput(fixture, { requestId: firstRequest }, 'Beta.');
  await saveDraft(database, scope(fixture), firstPayload);
  await saveDraft(
    database,
    scope(fixture),
    buildInput(fixture, { requestId: randomUUID() }, 'Gamma.', 2),
  );
  const countersBeforeReplay = await readWorkbenchCounters(fixture.workbenchId);
  const replay = await saveDraft(database, scope(fixture), firstPayload);
  assert.equal(replay.resultingVersion, 2);
  const countersAfterReplay = await readWorkbenchCounters(fixture.workbenchId);
  assert.deepEqual(countersAfterReplay, countersBeforeReplay);
});

test('same request id with changed body returns replay conflict', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Alpha.');
  const requestId = randomUUID();
  await saveDraft(database, scope(fixture), buildInput(fixture, { requestId }, 'Beta.'));
  await assert.rejects(
    () => saveDraft(database, scope(fixture), buildInput(fixture, { requestId }, 'Gamma.')),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'replay-conflict',
  );
});

test('same request id with changed document id returns replay conflict', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Alpha.');
  const requestId = randomUUID();
  await saveDraft(database, scope(fixture), buildInput(fixture, { requestId }, 'Beta.'));
  await assert.rejects(
    () =>
      saveDraft(database, scope(fixture), {
        requestId,
        documentId: randomUUID(),
        expectedVersion: 1,
        body: Buffer.from('Beta.', 'utf8'),
      }),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'replay-conflict',
  );
});

test('same request id with changed expected version returns replay conflict', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Alpha.');
  const requestId = randomUUID();
  await saveDraft(database, scope(fixture), buildInput(fixture, { requestId }, 'Beta.'));
  await assert.rejects(
    () =>
      saveDraft(database, scope(fixture), {
        requestId,
        documentId: fixture.documentId,
        expectedVersion: 2,
        body: Buffer.from('Beta.', 'utf8'),
      }),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'replay-conflict',
  );
});

test('concurrent edits against the same expected version: one succeeds', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Concurrent base.');
  const firstRequest = randomUUID();
  const secondRequest = randomUUID();
  const outcomes = await Promise.allSettled([
    saveDraft(database, scope(fixture), buildInput(fixture, { requestId: firstRequest }, 'Winner A.')),
    saveDraft(database, scope(fixture), buildInput(fixture, { requestId: secondRequest }, 'Winner B.')),
  ]);
  const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
  const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  const failure = (rejected[0] as PromiseRejectedResult).reason;
  assert.ok(failure instanceof SaveDraftRefusal && failure.code === 'version-conflict');
  assert.equal(await readDraftVersion(fixture.workbenchId, fixture.documentId), 2);
  assert.equal(await receiptCount(fixture.workbenchId), 1);
  const counters = await readWorkbenchCounters(fixture.workbenchId);
  assert.equal(counters.editCount, 1);
  const storedBody = await readDraftBody(fixture.workbenchId, fixture.documentId);
  assert.equal(counters.acceptedBytes, storedBody.length);
});

test('cross-owner trusted scope is refused', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Owned.');
  await assert.rejects(
    () =>
      saveDraft(
        database,
        { ...scope(fixture), ownerId: 'foreign-owner' },
        buildInput(fixture, { requestId: randomUUID() }, 'Nope.'),
      ),
    (error: unknown) =>
      error instanceof SaveDraftRefusal && error.code === 'workbench-unavailable',
  );
});

test('cross-workbench id in trusted scope is refused', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Owned.');
  await assert.rejects(
    () =>
      saveDraft(
        database,
        { ...scope(fixture), workbenchId: randomUUID() },
        buildInput(fixture, { requestId: randomUUID() }, 'Nope.'),
      ),
    (error: unknown) =>
      error instanceof SaveDraftRefusal && error.code === 'workbench-unavailable',
  );
});

test('unknown document id is refused', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Known.');
  await assert.rejects(
    () =>
      saveDraft(database, scope(fixture), {
        requestId: randomUUID(),
        documentId: randomUUID(),
        expectedVersion: 1,
        body: Buffer.from('Unknown doc.', 'utf8'),
      }),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'draft-unavailable',
  );
});

test('closed workbench is refused', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Frozen.', 1, { status: 'closed' });
  await assert.rejects(
    () => saveDraft(database, scope(fixture), buildInput(fixture, { requestId: randomUUID() }, 'Edit.')),
    (error: unknown) =>
      error instanceof SaveDraftRefusal && error.code === 'workbench-unavailable',
  );
});

test('edit-count limit is refused', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Limited.', 1, { editCount: MAX_WORKBENCH_EDITS });
  await assert.rejects(
    () => saveDraft(database, scope(fixture), buildInput(fixture, { requestId: randomUUID() }, 'One more.')),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'edit-limit',
  );
});

test('defensive boundary: cumulative byte limit with counters pre-seeded near ceiling', async () => {
  const fixture = freshFixture();
  const nearLimit = MAX_WORKBENCH_ACCEPTED_EDIT_BYTES - 4;
  await seedOpenWorkbench(fixture, 'Tiny.', 1, { acceptedBytes: nearLimit });
  await assert.rejects(
    () =>
      saveDraft(database, scope(fixture), buildInput(fixture, { requestId: randomUUID() }, '12345', 1)),
    (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'byte-limit',
  );
});

test('multibyte UTF-8 byte accounting uses octets not code units', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'старт.');
  const text = 'Текст — ёжик.';
  const requestId = randomUUID();
  await saveDraft(database, scope(fixture), buildInput(fixture, { requestId }, text));
  const counters = await readWorkbenchCounters(fixture.workbenchId);
  assert.equal(counters.acceptedBytes, Buffer.byteLength(text, 'utf8'));
  assert.notEqual(counters.acceptedBytes, text.length);
});

test('invalid UTF-8 is refused before database access', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Valid seed.');
  const probe = installTransactionProbe(database);
  try {
    await assert.rejects(
      () =>
        saveDraft(database, scope(fixture), {
          requestId: randomUUID(),
          documentId: fixture.documentId,
          expectedVersion: 1,
          body: Buffer.from([0xc0, 0x80]),
        }),
      (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'invalid-input',
    );
    assert.equal(probe.callCount, 0);
  } finally {
    probe.restore();
  }
});

test('expected-version overflow is refused before database access', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Valid seed.');
  const probe = installTransactionProbe(database);
  try {
    await assert.rejects(
      () =>
        saveDraft(database, scope(fixture), {
          requestId: randomUUID(),
          documentId: fixture.documentId,
          expectedVersion: 2_147_483_647,
          body: Buffer.from('x', 'utf8'),
        }),
      (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'invalid-input',
    );
    assert.equal(probe.callCount, 0);
  } finally {
    probe.restore();
  }
});

test('caller mutation after invocation does not alter captured request', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Original.');
  const requestId = randomUUID();
  const body = Buffer.from('capture-me', 'utf8');
  const payload: SaveDraftInput = {
    requestId,
    documentId: fixture.documentId,
    expectedVersion: 1,
    body,
  };
  const pending = saveDraft(database, scope(fixture), payload);
  payload.requestId = randomUUID();
  payload.documentId = randomUUID();
  payload.expectedVersion = 99;
  body[0] = 'X'.charCodeAt(0);
  await pending;
  const stored = await readDraftBody(fixture.workbenchId, fixture.documentId);
  assert.equal(stored.toString('utf8'), 'capture-me');
});

test('oversized body is refused before database access', async () => {
  const fixture = freshFixture();
  await seedOpenWorkbench(fixture, 'Small.');
  const oversized = Buffer.alloc(MAX_DRAFT_BODY_BYTES + 1, 0x61);
  const probe = installTransactionProbe(database);
  try {
    await assert.rejects(
      () =>
        saveDraft(database, scope(fixture), {
          requestId: randomUUID(),
          documentId: fixture.documentId,
          expectedVersion: 1,
          body: oversized,
        }),
      (error: unknown) => error instanceof SaveDraftRefusal && error.code === 'invalid-input',
    );
    assert.equal(probe.callCount, 0);
  } finally {
    probe.restore();
  }
});

test('induced counter write failure rolls back draft and receipt', async () => {
  const fixture = freshFixture({
    ownerId: 'specimen-counter-failure',
  });
  await seedOpenWorkbench(fixture, 'Rollback.', 1, { ownerId: fixture.ownerId });
  await assert.rejects(
    () =>
      saveDraft(
        database,
        scope(fixture),
        buildInput(fixture, { requestId: randomUUID() }, 'Should rollback.'),
      ),
    (error: unknown) => error instanceof DatabaseTransactionError,
  );
  assert.equal(await readDraftVersion(fixture.workbenchId, fixture.documentId), 1);
  assert.equal(await receiptCount(fixture.workbenchId), 0);
  const counters = await readWorkbenchCounters(fixture.workbenchId);
  assert.equal(counters.editCount, 0);
  assert.equal(counters.acceptedBytes, 0);
});

</think>
Fixing the flawed concurrent test assertion and removing the dead `trackTransactionCalls` helper.
<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>
StrReplace