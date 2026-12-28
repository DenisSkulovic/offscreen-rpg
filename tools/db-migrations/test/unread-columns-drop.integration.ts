// Specification test of the removal of the unread columns (migration 0054) on a real PostgreSQL. The
// database before it is the history through 0053, holding a call with its result and a job whose image
// can be queued for deletion. The call keeps what it recorded, and a deletion queued before the migration
// is still carried out, from the job's record.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createStoredImageServices } from '@offscreen/image-jobs';
import { afterAll, beforeAll, test } from 'vitest';
import {
  HISTORY,
  clone,
  createBase,
  databaseMessage,
  insert,
  legacy,
  migrate,
  scalar,
  teardown,
  type Clone,
} from './text-store-fixture.ts';

type Setup = Parameters<typeof createStoredImageServices>[0];

const COLUMNS = `SELECT string_agg(table_name || '.' || column_name, ', ' ORDER BY table_name, column_name) AS v
  FROM information_schema.columns
  WHERE table_name = 'model_image_job_disposal'
    OR (table_name = 'model_call' AND column_name LIKE 'result%')`;
const BEFORE =
  'model_call.result_digest, model_call.result_text_id, ' +
  'model_image_job_disposal.attempted_at, model_image_job_disposal.created_at, ' +
  'model_image_job_disposal.id, model_image_job_disposal.request_id, model_image_job_disposal.route';
const AFTER =
  'model_call.result_text_id, model_image_job_disposal.attempted_at, ' +
  'model_image_job_disposal.created_at, model_image_job_disposal.id';
const APPLIED = `SELECT count(*) AS v FROM drizzle.__drizzle_migrations`;
const CALLS = `SELECT string_agg(id::text || ' ' || state || ' ' || result_text_id::text, ', ') AS v FROM model_call`;
const QUEUED = 'SELECT count(*) AS v FROM model_image_job_disposal';

const job = randomUUID();
const call = randomUUID();
const resultText = randomUUID();

/** A deletion of the job's image as code before 0054 queues it, with a copy of the number and the route. */
const queue = (target: Clone, requestId: string) =>
  legacy(target, (client) =>
    insert(client, 'model_image_job_disposal', {
      id: job,
      request_id: requestId,
      route: 'scripted',
    }),
  );

/** One drain over storage and a generator that only record what they are asked to delete. */
async function drain(target: Clone) {
  const asked: string[] = [];
  const storage: Setup['storage'] = {
    putIfAbsent: () => Promise.reject(new Error('nothing is stored here')),
    get: () => Promise.reject(new Error('nothing is read here')),
    delete: (key) => {
      asked.push(key);
      return Promise.resolve();
    },
  };
  const unused = () => Promise.reject(new Error('a drain only disposes'));
  const generator: Setup['generators'][string] = {
    supplier: 'scripted',
    model: 'scripted',
    prepare: () => {
      throw new Error('a drain only disposes');
    },
    submit: unused,
    status: unused,
    result: unused,
    cancel: unused,
    acquire: unused,
    dispose: (requestId) => {
      asked.push(requestId);
      return Promise.resolve({ kind: 'disposed' });
    },
  };
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: target.runtimeUrl }),
    () => undefined,
  );
  try {
    await createStoredImageServices({
      db: database.db,
      storage,
      generators: { scripted: generator },
    }).images.drain(
      { rows: 10, budgetMs: 10_000 },
      new AbortController().signal,
    );
  } finally {
    await database.close();
  }
  return asked;
}

beforeAll(async () => {
  await createBase('0053_drop_receipt_request_text', async (client) => {
    await client.query('SET session_replication_role = replica');
    await insert(client, 'model_image_job', {
      id: job,
      operation_id: randomUUID(),
      consumer: 'tests',
      subject: 'subject-a',
      route: 'scripted',
      request_id: 'req-1',
      deadline: new Date().toISOString(),
    });
    await insert(client, 'model_call', {
      id: call,
      operation_id: randomUUID(),
      ordinal: 1,
      scope_id: randomUUID(),
      deadline: new Date().toISOString(),
      input_text_id: randomUUID(),
      reservation_key: `model-call/${call}/1`,
      state: 'accepted',
      result_text_id: resultText,
      result_digest: 'a'.repeat(64),
    });
  });
});

afterAll(teardown);

test('MIG-17 an upgrade from the version before drops the unread columns, and every call stays', async () => {
  const target = await clone('unread_kept');

  await migrate(target, HISTORY);

  assert.equal(await scalar(target.superUrl, COLUMNS), AFTER);
  assert.equal(
    await scalar(target.superUrl, CALLS),
    `${call} accepted ${resultText}`,
  );
});

test('MIG-17 a deletion queued before the migration is still carried out after it', async () => {
  const target = await clone('unread_queued');
  await queue(target, 'req-1');
  await migrate(target, HISTORY);
  assert.equal(await scalar(target.superUrl, COLUMNS), AFTER);

  assert.deepEqual(await drain(target), [`image-jobs/${job}`, 'req-1']);

  assert.equal(await scalar(target.superUrl, QUEUED), '0');
});

test('MIG-18 a queued deletion that names another number than its job stops the migration, and nothing changes', async () => {
  const target = await clone('unread_differs');
  await queue(target, 'req-2');
  const applied = await scalar(target.superUrl, APPLIED);

  await assert.rejects(migrate(target, HISTORY), (error: unknown) => {
    assert.match(databaseMessage(error), /0054: 1 queued deletions/);
    return true;
  });

  assert.equal(await scalar(target.superUrl, COLUMNS), BEFORE);
  assert.equal(await scalar(target.superUrl, APPLIED), applied);
});
