// Specification: the passage length and the refusal past the spoiler bound, in words, (SP-96, SP-193).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Proposal } from '../../schemas/proposal.schema.js';
import { passageProblems, spoilerProblems } from './publication.rules.js';

const publishing = (
  ...publish: readonly (readonly [path: string, spoiler: boolean])[]
): Proposal => ({
  passage: { text: 'The tide turns.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: publish.map(([path, spoiler]) => ({ file: path, path, spoiler })),
  remove: [],
  atHand: [],
});

it('SP-193 a passage is not empty and at most 100,000 UTF-16 code units', () => {
  assert.deepEqual(passageProblems(''), ['passage: the passage is empty']);
  assert.deepEqual(passageProblems('x'), []);
  assert.deepEqual(passageProblems('x'.repeat(100_000)), []);
  // An emoji is two units: 99,999 characters, 100,001 units.
  for (const over of ['x'.repeat(100_001), `${'x'.repeat(99_999)}\u{1F30A}`]) {
    assert.match(passageProblems(over).join(), /at most 100000 characters/);
  }
});

it('SP-330 the publication past the spoiler bound is told to publish no more spoilers', () => {
  const one = publishing(['a.md', true]).publish;
  assert.deepEqual(spoilerProblems(4999, one, new Map()), []);
  assert.match(
    spoilerProblems(5000, one, new Map()).join(),
    /^spoiler-limit: .*spoiler: false/,
  );
});
