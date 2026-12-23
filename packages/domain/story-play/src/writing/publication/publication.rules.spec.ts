// Specification: the passage length and the lifetime spoiler bound of a publication (SP-96, SP-194).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { LiveDocument } from '../../library/library.types.js';
import type { Proposal } from '../../schemas/proposal.schema.js';
import {
  passageProblems,
  pastSpoilerLimit,
  spoilerProblems,
} from './publication.rules.js';

const document: LiveDocument = {
  documentId: 'document',
  versionId: 'version',
  digest: 'digest',
};

const publishing = (
  ...publish: readonly (readonly [path: string, spoiler: boolean])[]
): Proposal => ({
  passage: { text: 'The tide turns.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: publish.map(([path, spoiler]) => ({ file: path, path, spoiler })),
  remove: [],
  atHand: [],
});

it('SP-194 a passage is not empty and at most 100,000 UTF-16 code units', () => {
  assert.deepEqual(passageProblems(''), ['passage: the passage is empty']);
  assert.deepEqual(passageProblems('x'), []);
  assert.deepEqual(passageProblems('x'.repeat(100_000)), []);
  // An emoji is two units: 99,999 characters, 100,001 units.
  for (const over of ['x'.repeat(100_001), `${'x'.repeat(99_999)}\u{1F30A}`]) {
    assert.match(passageProblems(over).join(), /at most 100000 characters/);
  }
});

it('SP-96 a Library takes its 5,000th spoiler-sensitive document and not the next', () => {
  const one = publishing(['a.md', true]);
  assert.equal(pastSpoilerLimit(4999, one, new Map()), false);
  assert.equal(pastSpoilerLimit(5000, one, new Map()), true);
  assert.deepEqual(spoilerProblems(4999, one, new Map()), []);
  assert.match(
    spoilerProblems(5000, one, new Map()).join(),
    /^spoiler-limit: .*spoiler: false/,
  );
});

it('SP-96 only new spoiler-sensitive documents count against the bound', () => {
  const proposal = publishing(['new-ordinary.md', false], ['revised.md', true]);
  const live = new Map([['revised.md', document]]);
  assert.equal(pastSpoilerLimit(5000, proposal, live), false);
  const two = publishing(['a.md', true], ['b.md', true]);
  assert.equal(pastSpoilerLimit(4998, two, live), false);
  assert.equal(pastSpoilerLimit(4999, two, live), true);
});
