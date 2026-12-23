import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { UserDirectoryService } from './user-directory.service.js';
import { UserRepository } from './user.repository.js';

const row = { id: 'u1', name: 'Ada', createdAt: '2026-01-02 03:04:05.000' };
const directory = (db: ReturnType<typeof scriptedDatabase>['db']) =>
  new UserDirectoryService(new UserRepository(db));
const users = (rows: Record<string, unknown>[], values: string[] = []) =>
  directory(
    scriptedDatabase([{ statement: 'from "user"', values, answer: rows }]).db,
  );

test('AN-31 an empty id list returns nothing without reading the store', async () => {
  const { db, statements } = scriptedDatabase();
  assert.deepEqual(await directory(db).readSummaries([]), []);
  assert.deepEqual(statements, []);
});

test('AN-34 a store failure rejects each administration read with the store error', async () => {
  const failure = new Error('the store cannot answer');
  const down = () =>
    directory(
      scriptedDatabase([{ statement: 'from "user"', answer: failure }]).db,
    );
  for (const read of [
    down().readSummaries(['u1']),
    down().readSummary('u1'),
    down().findUserIdByEmail('a@example.test'),
  ]) {
    await assert.rejects(read, (error: Error) => error.cause === failure);
  }
});

test('AN-32 a summary carries exactly the id, the name and the sign-up time', async () => {
  const summary = {
    userId: 'u1',
    name: 'Ada',
    createdAt: new Date('2026-01-02T03:04:05.000Z').toISOString(),
  };
  assert.deepEqual(await users([row]).readSummaries(['u1']), [summary]);
  assert.deepEqual(await users([row]).readSummary('u1'), summary);
  assert.equal(await users([]).readSummary('u2'), undefined);
});

test('AN-31 AN-32 the reads ask for exactly the given users', async () => {
  const listed = await users(
    [row, { ...row, id: 'u2' }],
    ['u1', 'u2', 'gone'],
  ).readSummaries(['u1', 'u2', 'gone']);
  assert.deepEqual(
    listed.map((summary) => summary.userId),
    ['u1', 'u2'],
  );
  assert.ok(await users([row], ['u1']).readSummary('u1'));
});

test('AN-33 an email names a user only when exactly one has it', async () => {
  assert.equal(
    await users([{ id: 'u1' }], ['a@b.test']).findUserIdByEmail('a@b.test'),
    'u1',
  );
  assert.equal(await users([]).findUserIdByEmail('a@b.test'), undefined);
  assert.equal(
    await users([{ id: 'u1' }, { id: 'u2' }]).findUserIdByEmail('a@b.test'),
    undefined,
  );
});
