// What a real store cannot produce: an unexpected SDK failure, a user that does not fit the
// projection, and a read that must not touch the store at all. Reads against a real store are in
// test/integration.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  deriveOwnerTag,
  deriveOwnerTagKey,
  SessionService,
  createUserDirectory,
} from '../src/index.js';
import { currentUserSchema } from '../src/schemas/current-user.schema.js';
import { SessionRepository } from '../src/session/session.repository.js';
import type { SessionSource } from '../src/session/session.types.js';

const key = deriveOwnerTagKey('session-test-placeholder-secret-1234567');
const headers = new Headers({ cookie: 'session=1' });
const sessionsReturning = (getSession: SessionSource['api']['getSession']) =>
  new SessionService(
    () => ({
      api: {
        getSession,
        revokeSession: () => Promise.resolve({ status: false }),
      },
      ownerTagKey: key,
    }),
    new SessionRepository(scriptedDatabase().db),
  );

test('AN-20 an unexpected failure or a user that does not fit the projection rejects', async () => {
  await assert.rejects(
    sessionsReturning(async () =>
      Promise.reject(new Error('boom')),
    ).resolveSession(headers),
    { message: 'boom' },
  );
  await assert.rejects(
    sessionsReturning(() =>
      Promise.resolve({
        user: { id: '', name: 'n', email: 'e' },
        session: { id: 's', token: 't' },
      }),
    ).resolveSession(headers),
  );
});

test('AN-22 the projection is exactly id, name, email and tag', async () => {
  const result = await sessionsReturning(() =>
    Promise.resolve({
      user: { id: 'u1', name: 'Ada', email: 'ada@example.com', image: 'x' },
      session: { id: 's1', token: 'secret-token' },
    }),
  ).resolveSession(headers);
  assert.ok(result.status === 'authenticated');
  assert.deepEqual(result.user, {
    id: 'u1',
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag: deriveOwnerTag(key, 'u1', 's1'),
  });
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes('secret-token'));
  assert.ok(!serialized.includes('"s1"'));
  assert.equal(
    currentUserSchema.safeParse({ ...result.user, x: 1 }).success,
    false,
  );
});

test('AN-31 an empty id list returns nothing without reading the store', async () => {
  const { db, statements } = scriptedDatabase();
  assert.deepEqual(await createUserDirectory(db).readSummaries([]), []);
  assert.deepEqual(statements, []);
});

// (not built) Display settings: the projection carries them, and Authn stores and updates them.
test(
  'AN-22 AN-54 the projection carries the user display settings',
  { todo: 'AN-54 is not built' },
  async () => {
    const result = await sessionsReturning(() =>
      Promise.resolve({
        user: { id: 'u1', name: 'Ada', email: 'ada@example.com' },
        session: { id: 's1', token: 'secret-token' },
      }),
    ).resolveSession(headers);
    assert.ok(result.status === 'authenticated');
    assert.ok('settings' in result.user);
  },
);
test('AN-55 an update stores exactly the given settings for the actor only', {
  todo: 'AN-55 is not built',
});
test('AN-56 an update outside the allowed settings changes nothing', {
  todo: 'AN-56 is not built',
});
test('AN-57 display settings are removed with their user', {
  todo: 'AN-57 is not built',
});

test('AN-34 a store failure rejects each administration read with the store error', async () => {
  const failure = new Error('the store cannot answer');
  const down = () =>
    scriptedDatabase([{ statement: 'from "user"', answer: failure }]).db;
  for (const read of [
    createUserDirectory(down()).readSummaries(['u1']),
    createUserDirectory(down()).readSummary('u1'),
    createUserDirectory(down()).findUserIdByEmail('a@example.test'),
  ]) {
    await assert.rejects(read, (error: Error) => error.cause === failure);
  }
});

test('AN-32 a summary carries exactly the id, the name and the sign-up time', async () => {
  const row = { id: 'u1', name: 'Ada', createdAt: '2026-01-02 03:04:05.000' };
  const users = (rows: Record<string, unknown>[]) =>
    createUserDirectory(
      scriptedDatabase([{ statement: 'from "user"', answer: rows }]).db,
    );
  const summary = {
    userId: 'u1',
    name: 'Ada',
    createdAt: new Date('2026-01-02T03:04:05.000Z').toISOString(),
  };
  assert.deepEqual(await users([row]).readSummaries(['u1']), [summary]);
  assert.deepEqual(await users([row]).readSummary('u1'), summary);
  assert.equal(await users([]).readSummary('u2'), undefined);
});

test('AN-33 an email names a user only when exactly one has it', async () => {
  const users = (rows: Record<string, unknown>[]) =>
    createUserDirectory(
      scriptedDatabase([{ statement: 'from "user"', answer: rows }]).db,
    );
  assert.equal(await users([{ id: 'u1' }]).findUserIdByEmail('a@b.test'), 'u1');
  assert.equal(await users([]).findUserIdByEmail('a@b.test'), undefined);
  assert.equal(
    await users([{ id: 'u1' }, { id: 'u2' }]).findUserIdByEmail('a@b.test'),
    undefined,
  );
});
