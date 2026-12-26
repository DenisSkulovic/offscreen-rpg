import type { ScriptedAnswer } from '@offscreen/db/testing';
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

import { UserRepository } from './user.repository.js';
import { UserDirectoryService } from './user-directory.service.js';

const LOST = new Error('connection lost');
const ADA = {
  userId: 'user-1',
  name: 'Ada',
  createdAt: '2026-01-02T03:04:05.000Z',
};

/** A user, as the database returns it. */
function makeUserRow(changes: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    name: 'Ada',
    createdAt: '2026-01-02 03:04:05.000',
    ...changes,
  };
}

/** A directory whose store is asked once, for `values`. */
function setup(given: { values: string[]; answer: ScriptedAnswer }) {
  const { db } = scriptedDatabase([{ statement: 'from "user"', ...given }]);
  return { directory: new UserDirectoryService(new UserRepository(db)) };
}

test('AN-31 the summaries are those of the users that exist', async () => {
  const { directory } = setup({
    values: ['user-1', 'gone', 'user-2'],
    answer: [makeUserRow(), makeUserRow({ id: 'user-2' })],
  });

  const summaries = await directory.listSummaries(['user-1', 'gone', 'user-2']);

  expect(summaries).toStrictEqual([ADA, { ...ADA, userId: 'user-2' }]);
});

test('AN-77 no id gives no summary, and the store is not read', async () => {
  const { db, queries } = scriptedDatabase();
  const directory = new UserDirectoryService(new UserRepository(db));

  const summaries = await directory.listSummaries([]);

  expect(summaries).toStrictEqual([]);
  expect(queries()).toStrictEqual([]);
});

test.each([
  { found: 'an existing', answer: [makeUserRow()], summary: ADA },
  { found: 'an unknown', answer: [], summary: undefined },
])('AN-32 the summary of $found user', async ({ answer, summary }) => {
  const { directory } = setup({ values: ['user-1'], answer });

  const found = await directory.findSummary('user-1');

  expect(found).toStrictEqual(summary);
});

test.each([
  { found: 'one user has', answer: [{ id: 'user-1' }], userId: 'user-1' },
  { found: 'nobody has', answer: [], userId: undefined },
])('AN-33 the id for an email that $found', async ({ answer, userId }) => {
  const { directory } = setup({ values: ['ada@example.com'], answer });

  const found = await directory.findUserIdByEmail('ada@example.com');

  expect(found).toBe(userId);
});

test('AN-34 a failed store rejects the list with its error', async () => {
  const { directory } = setup({ values: ['user-1'], answer: LOST });

  await expect(directory.listSummaries(['user-1'])).rejects.toMatchObject({
    cause: LOST,
  });
});

test('AN-34 a failed store rejects the search by id with its error', async () => {
  const { directory } = setup({ values: ['user-1'], answer: LOST });

  await expect(directory.findSummary('user-1')).rejects.toMatchObject({
    cause: LOST,
  });
});

test('AN-34 a failed store rejects the search by email with its error', async () => {
  const { directory } = setup({ values: ['ada@example.com'], answer: LOST });

  await expect(
    directory.findUserIdByEmail('ada@example.com'),
  ).rejects.toMatchObject({ cause: LOST });
});

// (not built) `pnpm dev:play provision-live` reads the table of users itself.
test.todo('AN-36 the local tools ask this package for a user');
