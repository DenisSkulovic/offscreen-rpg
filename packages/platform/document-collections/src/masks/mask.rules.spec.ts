import { expect, test } from 'vitest';
import { MAX_MASKED_DOCUMENTS, normalizeMaskedIds } from './mask.rules.js';

function makeIds(count: number): string[] {
  return Array.from(
    { length: count },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  );
}

test('DC-58 DC-88 DC-118 a set of 5,000 ids is accepted', () => {
  const ids = new Set(makeIds(5000));

  const mask = normalizeMaskedIds(ids);

  expect(MAX_MASKED_DOCUMENTS).toBe(5000);
  expect(mask).toStrictEqual({ ok: true, ids });
});

test.each([
  {
    name: 'of 5,001 ids',
    ids: makeIds(5001),
    reason: 'too_many_masked',
  },
  {
    name: 'with an id that is no UUID',
    ids: [...makeIds(2), 'not-a-uuid'],
    reason: 'invalid_masked_id',
  },
  {
    name: 'with a UUID that goes on',
    ids: [...makeIds(2), 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6cx'],
    reason: 'invalid_masked_id',
  },
])(
  'DC-58 DC-118 DC-136 a set $name is refused whole as $reason',
  ({ ids, reason }) => {
    expect(normalizeMaskedIds(new Set(ids))).toStrictEqual({
      ok: false,
      reason,
    });
  },
);

test.each([
  {
    name: 'in capitals is held in lower case',
    ids: ['AAAAAAAA-5B7D-4E8A-9C3B-1D2E3F4A5B6C'],
    held: ['aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c'],
  },
  { name: 'without ids excludes nothing', ids: [], held: [] },
])('DC-58 a set $name', ({ ids, held }) => {
  expect(normalizeMaskedIds(new Set(ids))).toStrictEqual({
    ok: true,
    ids: new Set(held),
  });
});

test('DC-58 a read that names no set excludes nothing', () => {
  expect(normalizeMaskedIds(undefined)).toStrictEqual({
    ok: true,
    ids: new Set(),
  });
});
