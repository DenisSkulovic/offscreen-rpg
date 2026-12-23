// Specification: SP-140 (differences), SP-148 (change stream), SP-149 (preview batches).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lineDiff } from './line-diff.rules.js';

describe('workspace differences', () => {
  it('SP-140 marks added, removed and unchanged lines against the previous revision', () => {
    assert.deepEqual(lineDiff('a\nb\nc', 'a\nc\nd'), [
      { kind: 'same', line: 'a' },
      { kind: 'removed', line: 'b' },
      { kind: 'same', line: 'c' },
      { kind: 'added', line: 'd' },
    ]);
  });

  it('SP-140 a first revision is all added, and an unchanged one all same', () => {
    assert.deepEqual(lineDiff('', 'x'), [{ kind: 'added', line: 'x' }]);
    assert.deepEqual(lineDiff('x', 'x'), [{ kind: 'same', line: 'x' }]);
  });

  it('SP-140 reports null for a text too long to compare', () => {
    assert.equal(lineDiff('a\n'.repeat(2500), 'b'), null);
  });
});
