import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { SnapshotService } from './snapshot.service.js';

const snapshots = new SnapshotService();

const failure = (code: string) =>
  Object.assign(new Error('Failed query'), { cause: { code } });

test('DC-77 a read snapshot is repeatable read, retried once on a serialization failure', async () => {
  const { db, statements } = scriptedDatabase();
  let calls = 0;
  assert.equal(
    await snapshots.readSnapshot(db, () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(failure('40001'))
        : Promise.resolve('ok');
    }),
    'ok',
  );
  assert.equal(calls, 2);
  assert.deepEqual(
    statements
      .filter(({ text }) => /^begin/i.test(text))
      .map(({ text }) => /repeatable read/i.test(text)),
    [true, true],
  );
});

test('DC-77 a second serialization failure and any other error are thrown', async () => {
  const { db } = scriptedDatabase();
  for (const [code, attempts] of [
    ['40001', 2],
    ['23505', 1],
  ] as const) {
    let calls = 0;
    await assert.rejects(
      snapshots.readSnapshot(db, () => {
        calls += 1;
        return Promise.reject(failure(code));
      }),
      /Failed query/,
    );
    assert.equal(calls, attempts, code);
  }
});
