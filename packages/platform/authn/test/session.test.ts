// What a real store cannot produce: an unexpected SDK failure, a user that does not fit the
// projection, and a read that must not touch the store at all. Reads against a real store are in
// test/integration.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  deriveOwnerTag,
  deriveOwnerTagKey,
  findUserIdByEmailForAdminSetup,
  readUserSummaryForAdmin,
  readUserSummariesForAdmin,
  resolveSession,
} from '../src/index.js';
import { currentUserSchema } from '../src/schemas.js';

const key = deriveOwnerTagKey('session-test-placeholder-secret-1234567');
const headers = new Headers({ cookie: 'session=1' });
type SessionSource = Parameters<typeof resolveSession>[0];
const authReturning = (
  getSession: SessionSource['api']['getSession'],
): SessionSource => ({ api: { getSession }, ownerTagKey: key });

test('AN-20 an unexpected failure or a user that does not fit the projection rejects', async () => {
  await assert.rejects(
    resolveSession(
      authReturning(async () => Promise.reject(new Error('boom'))),
      headers,
    ),
    { message: 'boom' },
  );
  await assert.rejects(
    resolveSession(
      authReturning(() =>
        Promise.resolve({
          user: { id: '', name: 'n', email: 'e' },
          session: { id: 's' },
        }),
      ),
      headers,
    ),
  );
});

test('AN-22 the projection is exactly id, name, email and tag', async () => {
  const result = await resolveSession(
    authReturning(() =>
      Promise.resolve({
        user: { id: 'u1', name: 'Ada', email: 'ada@example.com', image: 'x' },
        session: { id: 's1', token: 'secret-token' },
      }),
    ),
    headers,
  );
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
  assert.deepEqual(await readUserSummariesForAdmin(db, []), []);
  assert.deepEqual(statements, []);
});

// (not built) Display settings: the projection carries them, and Authn stores and updates them.
test(
  'AN-22 AN-54 the projection carries the user display settings',
  { todo: 'AN-54 is not built' },
  async () => {
    const result = await resolveSession(
      authReturning(() =>
        Promise.resolve({
          user: { id: 'u1', name: 'Ada', email: 'ada@example.com' },
          session: { id: 's1', token: 'secret-token' },
        }),
      ),
      headers,
    );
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
    readUserSummariesForAdmin(down(), ['u1']),
    readUserSummaryForAdmin(down(), 'u1'),
    findUserIdByEmailForAdminSetup(down(), 'a@example.test'),
  ]) {
    await assert.rejects(read, (error: Error) => error.cause === failure);
  }
});
