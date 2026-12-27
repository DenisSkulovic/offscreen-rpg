// Specification: SP-140 (differences), SP-336 (their order), SP-148 (change stream), SP-149 (preview batches).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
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

  it('SP-336 lists a changed line in the middle as removed, then added', () => {
    assert.deepEqual(lineDiff('a\nb\nc', 'a\nx\nc'), [
      { kind: 'same', line: 'a' },
      { kind: 'removed', line: 'b' },
      { kind: 'added', line: 'x' },
      { kind: 'same', line: 'c' },
    ]);
  });

  it('SP-140 shows a trailing newline that was added or removed as an empty line', () => {
    assert.deepEqual(lineDiff('a', 'a\n'), [
      { kind: 'same', line: 'a' },
      { kind: 'added', line: '' },
    ]);
    assert.deepEqual(lineDiff('a\n', 'a'), [
      { kind: 'same', line: 'a' },
      { kind: 'removed', line: '' },
    ]);
  });

  it('SP-140 holds the earlier text without the added lines and the later one without the removed lines', () => {
    const before = 'one\ntwo\n\nthree\nfour\n';
    const after = 'zero\none\n\n2\nthree\nthree';
    const diff = lineDiff(before, after) ?? [];
    const without = (kind: 'added' | 'removed') =>
      diff
        .filter((d) => d.kind !== kind)
        .map((d) => d.line)
        .join('\n');
    assert.equal(without('added'), before);
    assert.equal(without('removed'), after);
  });

  it('SP-140 reports null for a text too long to compare', () => {
    assert.equal(lineDiff('a\n'.repeat(2500), 'b'), null);
  });
});
