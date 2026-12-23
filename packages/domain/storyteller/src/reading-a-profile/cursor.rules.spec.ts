import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cataloguePage,
  decodeCatalogueCursor,
  decodeHistoryCursor,
  encodeHistoryCursor,
  readPageInput,
} from './cursor.rules.js';

const b64 = (text: string) => Buffer.from(text).toString('base64url');
const id = '00000000-0000-4000-8000-000000000001';
const at = '2026-12-09 10:00:00+00';

test('STL-18 catalogue cursors are refused unless they are in the exact form', () => {
  const position: [string, string] = ['2026-12-09 10:00:00.5+05:30', id];
  const valid = b64(JSON.stringify(position));
  assert.deepEqual(decodeCatalogueCursor(valid), position);
  assert.deepEqual(readPageInput({ cursor: valid, limit: 7 }), {
    limit: 7,
    after: position,
  });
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
    b64(JSON.stringify(['2026-12-09 10:60:00+00', id])),
    b64(JSON.stringify(['2026-12-09 10:00:60+00', id])),
    b64(JSON.stringify(['2026-12-09 10:00:00+16', id])),
    b64(JSON.stringify(['2026-12-09 10:00:00+05:60', id])),
    b64(JSON.stringify(['0000-12-09 10:00:00+00', id])),
    b64(JSON.stringify(['2026-12-09T10:00:00.000Z', id])),
    b64(JSON.stringify(['2026-12-09 10:00:00.1234567+00', id])),
    b64(JSON.stringify([at, 'not-a-uuid'])),
    b64(JSON.stringify([1, id])),
    b64(`\uFEFF${JSON.stringify([at, id])}`),
  ]) {
    assert.equal(
      readPageInput({ cursor }),
      undefined,
      `${cursor.slice(0, 40)} ${Buffer.from(cursor, 'base64url').toString().slice(0, 40)}`,
    );
  }
});

test('STL-13 STL-18 a page is 50 entries unless asked, and never more', () => {
  assert.deepEqual(readPageInput({}), { limit: 50, after: undefined });
  for (const limit of [0, 51, 2.5, -1]) {
    assert.throws(() => readPageInput({ limit }), String(limit));
  }
});

test('STL-13 history cursors are the canonical decimal of a revision', () => {
  assert.equal(decodeHistoryCursor(b64('2')), 2);
  assert.equal(decodeHistoryCursor(b64('2147483647')), 2_147_483_647);
  assert.equal(encodeHistoryCursor(2), b64('2'));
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
    assert.equal(decodeHistoryCursor(cursor), undefined, cursor);
  }
});

test('STL-13 STL-18 a page names a next cursor only when another row exists', () => {
  const rows = [1, 2, 3].map((n) => ({
    createdAt: at,
    id: `${id}${String(n)}`,
  }));
  assert.deepEqual(cataloguePage(rows, 3), { rows });
  assert.deepEqual(cataloguePage([], 3), { rows: [] });
  assert.deepEqual(cataloguePage(rows, 2), {
    rows: rows.slice(0, 2),
    nextCursor: b64(JSON.stringify([at, `${id}2`])),
  });
});
