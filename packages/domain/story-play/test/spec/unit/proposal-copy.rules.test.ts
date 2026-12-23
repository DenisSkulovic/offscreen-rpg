// Specification: documents already in the Library are not published again (SP-62).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { calculateDigest } from '@offscreen/text-versioning';
import { publishedAgain } from '../../../src/writing/publication/proposal-problem.rules.js';

// Texts are compared by their digests: the check is given no way to read a document.
const library = new Map([
  [
    'world/a.md',
    { documentId: 'd', versionId: 'v', digest: calculateDigest('123456789') },
  ],
]);
const files = new Map([
  ['longer.md', 'A much longer text.'],
  ['other.md', 'abcdefghi'],
  ['same.md', '123456789'],
]);
const check = (file: string, path: string, remove: string[] = []) =>
  publishedAgain(
    library,
    {
      passage: { text: 'Fog.' },
      options: [],
      publish: [{ file, path, spoiler: false }],
      remove,
      atHand: [],
    },
    { passage: 'Fog.', files },
  );

it('SP-62: a missing file is named, with the Library document that has its path', () => {
  assert.deepEqual(check('n.md', 'world/new.md'), [
    'n.md: the workspace has no such file',
  ]);
  assert.deepEqual(check('n.md', 'world/a.md'), [
    'n.md: the workspace has no such file; the Library already holds world/a.md, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text',
  ]);
});

it('SP-62: a copy at another path is refused, naming its document', () => {
  assert.deepEqual(check('same.md', 'other/copy.md'), [
    'publish.0.path "other/copy.md": this text is identical to the Library document world/a.md, which stays as it is; publish only new or changed documents',
  ]);
});

it('SP-62: an unchanged document at its own path is accepted', () => {
  assert.deepEqual(check('same.md', 'world/a.md'), []);
});

it('SP-62: a changed text, a moved and a rolled over document are published', () => {
  assert.deepEqual(check('longer.md', 'world/a.md'), []);
  assert.deepEqual(check('other.md', 'world/a.md'), []);
  assert.deepEqual(check('same.md', 'other/a.md', ['world/a.md']), []);
  const rollover = publishedAgain(
    library,
    {
      passage: { text: 'Fog.' },
      options: [],
      publish: [
        { file: 'same.md', path: 'world/old.md', spoiler: false },
        { file: 'longer.md', path: 'world/a.md', spoiler: false },
      ],
      remove: [],
      atHand: [],
    },
    { passage: 'Fog.', files },
  );
  assert.deepEqual(rollover, []);
});

it('SP-62: the passage is not published as a Library document', () => {
  const problems = publishedAgain(
    library,
    {
      passage: { file: 'passage.md' },
      options: [],
      publish: [
        { file: 'passage.md', path: 'world/passage.md', spoiler: false },
        { file: 'copy.md', path: 'world/copy.md', spoiler: false },
      ],
      remove: [],
      atHand: [],
    },
    {
      passage: 'The tide turns.',
      files: new Map([
        ['passage.md', 'The tide turns.'],
        ['copy.md', 'The tide turns.'],
      ]),
    },
  );
  const refused = (entry: number, file: string) =>
    `publish.${String(entry)}.file "${file}": this is the passage; the passage is kept by itself and is not published. Remove this entry`;
  assert.deepEqual(problems, [refused(0, 'passage.md'), refused(1, 'copy.md')]);
});
