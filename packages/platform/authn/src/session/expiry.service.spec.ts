import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

import { ExpiryService } from './expiry.service.js';
import { SessionRepository } from './session.repository.js';

const NOW = new Date('2026-12-01T00:00:00Z');

/** The service over a store whose removals delete these numbers of rows, one after the other. */
function setup(deleted: { sessions: number[]; states: number[] }) {
  const answer = (counts: number[]) => () => ({
    rows: [],
    rowCount: counts.shift() ?? 0,
  });
  const { db, queries } = scriptedDatabase([
    { statement: 'DELETE FROM session ', answer: answer(deleted.sessions) },
    { statement: 'DELETE FROM verification ', answer: answer(deleted.states) },
  ]);
  let read = 0;
  const clock = () => {
    read += 1;
    return NOW;
  };
  const expiry = new ExpiryService(new SessionRepository(db), clock);
  return { expiry, queries, readings: () => read };
}

test('AN-51 AN-52 AN-109 a removal repeats batches until one deletes nothing, as of the time it began', async () => {
  const { expiry, queries, readings } = setup({
    sessions: [100, 7],
    states: [3],
  });

  await expect(expiry.removeExpired()).resolves.toStrictEqual({
    sessions: 107,
    states: 3,
  });

  const statements = queries();
  expect(statements).toHaveLength(5);
  expect(statements.map(({ values }) => values)).toStrictEqual(
    statements.map(() => ['2026-12-01T00:00:00.000Z', 100]),
  );
  const bounded: unknown = expect.stringContaining(
    'LIMIT $2 FOR UPDATE SKIP LOCKED',
  );
  expect(statements.map(({ text }) => text.replace(/\s+/g, ' '))).toStrictEqual(
    statements.map(() => bounded),
  );
  expect(readings()).toBe(1);
});
