// The run that erases deleted accounts, on a real database. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { createAccountClosures } from '@offscreen/authn';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { afterEach, beforeEach, test } from 'vitest';
import { createAccountErasureServices } from '../../src/index.js';
import { account, close, share } from '../fixtures/accounts.js';
import {
  allRows,
  byteColumns,
  gone,
  placesOf,
  type Row,
} from '../fixtures/stored.js';

let fx: TestDatabase;

beforeEach(async () => {
  fx = await createTestDatabase();
});
afterEach(async () => {
  await fx.close();
});

const records: unknown[] = [];
const logger = {
  warn: () => undefined,
  error: (fields: unknown, message?: string) => {
    records.push([message, fields]);
  },
};

const erase = () =>
  createAccountErasureServices(
    fx.db,
    logger,
    Date.now,
  ).erasureRun.eraseDueAccounts();

const none = { count: 0, oldestAgeSeconds: 0 };

const mentions = (rows: readonly Row[], id: string) =>
  rows.filter(({ row }) => row.includes(id));

test('AE-1 AE-11 while no account is due, every row of an open one, of one closed 29 days 23 hours ago and of what they share stays, and a restore at that moment succeeds', async () => {
  const open = await account(fx);
  const closed = await account(fx);
  await share(fx, closed, open);
  await close(fx, closed, '29 days 23 hours');
  const before = await allRows(fx);

  assert.deepEqual(await erase(), { erased: 0, unfinished: 0, overdue: none });
  assert.deepEqual(await allRows(fx), before);

  const [, restored] = await Promise.all([
    erase(),
    createAccountClosures(fx.db).restore(closed.userId, closed.sessionId),
  ]);
  assert.equal(restored, 'restored');
  assert.deepEqual(
    gone(before, await allRows(fx)).map(({ table }) => table),
    ['public.account_closure'],
  );
});

test('AE-1 AE-2 AE-3 AE-4 of a due account the shared story and collection stay, but for its own memberships, and nothing of another account changes', async () => {
  const other = await account(fx);
  const ofOther = await allRows(fx);
  const due = await account(fx);
  const shared = await share(fx, due, other);
  await close(fx, due, '31 days');
  const before = await allRows(fx);

  assert.equal((await erase()).erased, 1);
  const after = await allRows(fx);
  const removed = gone(before, after);
  assert.deepEqual(gone(ofOther, after), []);

  // The membership of each names the account; nothing else of the shared things goes or changes.
  assert.deepEqual(
    [
      ...mentions(removed, shared.storyId),
      ...mentions(removed, shared.collectionId),
    ].map(({ table, row }) => [table, row.includes(due.userId)]),
    [
      ['public.story_member', true],
      ['public.collection_grant', true],
    ],
  );
});

test('AE-2 AE-3 AE-4 AE-5 no column of any table and no stored text holds a word of the details, story, pictures, collections and profiles of an erased account', async () => {
  const due = await account(fx);
  await close(fx, due, '31 days');
  assert.deepEqual(await byteColumns(fx), ['stored_text.payload']);
  const before = await placesOf(fx, due.mark);
  for (const table of [
    'public.user',
    'public.session',
    'public.account',
    'public.story_configuration',
    'public.story_passage',
    'public.story_illustration_offer',
    'public.storyteller_profile_revision',
    'public.collection_edition',
    'stored texts, decoded',
  ]) {
    assert.ok(before.includes(table), `${table} of ${before.join(', ')}`);
  }

  assert.equal((await erase()).erased, 1);
  assert.deepEqual(await placesOf(fx, due.mark), []);
  // The pictures go with the story, and their stored images are queued for disposal.
  const counts = await fx.admin.query<{ pictures: string; disposals: string }>(
    `select (select count(*) from story_illustration) as pictures,
       (select count(*) from model_image_job_disposal) as disposals`,
  );
  assert.deepEqual(counts.rows, [{ pictures: '0', disposals: '1' }]);
});

test('AE-6 AE-7 AE-12 AE-15 an account that fails keeps its details and holds up no other, and a later run finishes it', async () => {
  const stuck = await account(fx);
  const other = await account(fx);
  await close(fx, stuck, '40 days');
  await close(fx, other, '31 days 1 hour');
  await fx.admin.query(
    'create table consumer_reference (collection_id uuid references document_collection (id))',
  );
  await fx.admin.query('insert into consumer_reference values ($1)', [
    stuck.sparseId,
  ]);
  records.length = 0;

  const first = await erase();
  assert.deepEqual(
    [first.erased, first.unfinished, first.overdue.count],
    [1, 1, 1],
  );
  assert.deepEqual(records[0], [
    'account erasure step failed',
    { step: 'own-collections', failure: 'in_use' },
  ]);
  assert.match(JSON.stringify(records[1]), /^\["account erasure is late",/);
  assert.ok((await placesOf(fx, stuck.mark)).includes('public.user'));

  await fx.admin.query('drop table consumer_reference');
  // The account is handed out again only half an hour later.
  await fx.admin.query(
    `update account_closure set erasure_tried_at = now() - interval '1 hour'`,
  );
  assert.deepEqual(await erase(), { erased: 1, unfinished: 0, overdue: none });
  assert.deepEqual(await placesOf(fx, stuck.mark), []);
});
