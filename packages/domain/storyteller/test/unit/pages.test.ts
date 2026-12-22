import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  listProfileHistory,
  listProfiles,
  listSelectableProfiles,
} from '../../src/index.js';
import {
  decodeCatalogueCursor,
  decodeHistoryCursor,
} from '../../src/profiles/pages.js';

const b64 = (text: string) => Buffer.from(text).toString('base64url');
const id = '00000000-0000-4000-8000-000000000001';
const at = '2026-12-09 10:00:00+00';

test('catalogue cursors and page sizes are refused before any query unless they are in the exact form', async () => {
  const position = ['2026-12-09 10:00:00.5+05:30', id];
  const valid = b64(JSON.stringify(position));
  assert.deepEqual(decodeCatalogueCursor(valid), position);
  const { db } = scriptedDatabase();
  for (const list of [listProfiles, listSelectableProfiles]) {
    for (const cursor of [
      '',
      '!!',
      'YR',
      'A'.repeat(513),
      `${valid}=`,
      Buffer.from([0xff]).toString('base64url'),
      b64('x'),
      b64('{}'),
      b64(JSON.stringify([at])),
      b64(JSON.stringify([at, id, 'x'])),
      b64(`[ "${at}", "${id}" ]`),
      b64(JSON.stringify(['2026-13-01 10:00:00+00', id])),
      b64(JSON.stringify(['2026-02-30 10:00:00+00', id])),
      b64(JSON.stringify(['2026-12-09 24:00:00+00', id])),
      b64(JSON.stringify(['2026-12-09T10:00:00.000Z', id])),
      b64(JSON.stringify(['2026-12-09 10:00:00.1234567+00', id])),
      b64(JSON.stringify([at, 'not-a-uuid'])),
      b64(JSON.stringify([1, id])),
      b64(`\uFEFF${JSON.stringify([at, id])}`),
    ]) {
      assert.deepEqual(
        await list(db, 'alice', { cursor }),
        { status: 'invalid-cursor' },
        cursor.slice(0, 40),
      );
    }
    for (const limit of [0, 51, 2.5, -1]) {
      await assert.rejects(list(db, 'alice', { limit }), String(limit));
    }
  }
});

test('history cursors are the canonical decimal of a revision, and others and page sizes are refused before any query', async () => {
  assert.equal(decodeHistoryCursor(b64('2')), 2);
  assert.equal(decodeHistoryCursor(b64('2147483647')), 2_147_483_647);
  const { db } = scriptedDatabase();
  for (const cursor of [
    '',
    '!!',
    'MR',
    'MQ==',
    'A'.repeat(15),
    b64('0'),
    b64('01'),
    b64(' 1'),
    b64('\uFEFF1'),
    b64('abc'),
    b64('1e3'),
    b64('-4'),
    b64('2147483648'),
    b64('99999999999'),
  ]) {
    assert.deepEqual(
      await listProfileHistory(db, 'alice', id, { cursor }),
      { status: 'invalid-cursor' },
      cursor,
    );
  }
  for (const limit of [0, 51, 2.5]) {
    await assert.rejects(listProfileHistory(db, 'alice', id, { limit }));
  }
});
