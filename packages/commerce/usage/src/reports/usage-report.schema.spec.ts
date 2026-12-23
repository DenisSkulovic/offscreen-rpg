// The input bounds of one page of an account's scopes (USG-46, USG-62, USG-65). Pure parsing: no
// database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spendingInput } from './usage-report.schema.js';

const page = (over: Record<string, unknown> = {}) =>
  spendingInput.safeParse({
    userId: 'user-1',
    mode: 'live',
    after: null,
    limit: 1,
    ...over,
  }).success;

test('USG-65 a page asks for 1 to 100 whole scopes', () => {
  for (const [limit, accepted] of [
    [0, false],
    [1, true],
    [100, true],
    [101, false],
    [1.5, false],
  ] as const) {
    assert.equal(page({ limit }), accepted, String(limit));
  }
});

test('USG-46 USG-62 a page names a user within bounds and, to go on, a whole scope', () => {
  assert.equal(page({ userId: 'x'.repeat(256) }), true);
  assert.equal(page({ userId: 'x'.repeat(257) }), false);
  assert.equal(page({ userId: '' }), false);
  const scope = { source: 'llm', provider: 'openrouter', item: 'm' };
  assert.equal(page({ after: scope }), true);
  assert.equal(page({ after: { ...scope, source: null } }), false);
  assert.equal(page({ after: undefined }), false);
});
