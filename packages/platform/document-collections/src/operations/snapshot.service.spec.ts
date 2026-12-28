import { expect, test, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { SnapshotService } from './snapshot.service.js';

/** A read that fails with each of the codes in turn, then answers. */
function makeRead(...codes: string[]): {
  readonly calls: () => number;
  readonly read: () => Promise<string>;
} {
  let calls = 0;
  return {
    calls: () => calls,
    read: () => {
      const code = codes[calls];
      calls += 1;
      return code === undefined
        ? Promise.resolve('answer')
        : Promise.reject(
            Object.assign(new Error('Failed query'), {
              cause: { code, severity: 'ERROR' },
            }),
          );
    },
  };
}

test('DC-77 a read whose snapshot could not be serialized runs once more, each time under repeatable read', async () => {
  const { db, statements } = scriptedDatabase();
  const { read, calls } = makeRead('40001');

  const answer = await new SnapshotService().readSnapshot(db, read);

  expect(answer).toBe('answer');
  expect(calls()).toBe(2);
  expect(
    statements
      .map(({ text }) => text.toLowerCase())
      .filter((text) => text.startsWith('begin')),
  ).toStrictEqual([
    expect.stringContaining('repeatable read'),
    expect.stringContaining('repeatable read'),
  ]);
});

test.each([
  {
    name: 'a second serialization failure',
    codes: ['40001', '40001'],
    runs: 2,
  },
  { name: 'any other failure', codes: ['23505'], runs: 1 },
])(
  'DC-77 $name reaches the caller after $runs run(s)',
  async ({ codes, runs }) => {
    const { db } = scriptedDatabase();
    const { read, calls } = makeRead(...codes);

    const reading = new SnapshotService().readSnapshot(db, read);

    await expect(reading).rejects.toThrow('Failed query');
    expect(calls()).toBe(runs);
  },
);

test('DC-77 an error that only carries the code, and not from the server, is not read again', async () => {
  const { db } = scriptedDatabase();
  const read = vi.fn(() =>
    Promise.reject(
      Object.assign(new Error('not the server'), { code: '40001' }),
    ),
  );

  const reading = new SnapshotService().readSnapshot(db, read);

  await expect(reading).rejects.toThrow('not the server');
  expect(read).toHaveBeenCalledOnce();
});
