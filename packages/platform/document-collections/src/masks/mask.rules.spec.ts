import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_MASKED_DOCUMENTS, normalizeMaskedIds } from './mask.rules.js';

const ids = (count: number) =>
  new Set(
    Array.from(
      { length: count },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    ),
  );

test('DC-58 DC-88 at most 5,000 ids are accepted; 5,001 or a non-UUID refuse the whole set', () => {
  assert.equal(MAX_MASKED_DOCUMENTS, 5000);
  const atLimit = normalizeMaskedIds(ids(5000));
  assert.ok(atLimit.ok);
  assert.equal(atLimit.ids.size, 5000);
  assert.deepEqual(normalizeMaskedIds(ids(5001)), {
    ok: false,
    reason: 'too-many-masked',
  });
  for (const bad of ['not-a-uuid', 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6cx']) {
    assert.deepEqual(normalizeMaskedIds(new Set([...ids(2), bad])), {
      ok: false,
      reason: 'invalid-masked-id',
    });
  }
});

test('DC-58 ids are compared in lower case; no set is an empty mask', () => {
  const upper = 'AAAAAAAA-5B7D-4E8A-9C3B-1D2E3F4A5B6C';
  const mixed = normalizeMaskedIds(new Set([upper]));
  assert.ok(mixed.ok);
  assert.deepEqual([...mixed.ids], [upper.toLowerCase()]);
  for (const none of [undefined, new Set<string>()]) {
    const empty = normalizeMaskedIds(none);
    assert.ok(empty.ok);
    assert.equal(empty.ids.size, 0);
  }
});
