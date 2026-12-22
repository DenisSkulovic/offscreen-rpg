// Specification: documents already in the Library are not published again (SP-62).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { publishedAgain } from '../../../src/publication/unchanged.js';

const document = { documentId: 'd', versionId: 'v', utf8Bytes: 9 };
const library = {
  live: new Map([['world/a.md', document]]),
  textOf: () => Promise.resolve('123456789'),
};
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

it('SP-62: a missing file is named, with the Library document that has its path', async () => {
  assert.deepEqual(await check('n.md', 'world/new.md'), [
    'n.md: the workspace has no such file',
  ]);
  assert.match(
    (await check('n.md', 'world/a.md'))[0] ?? '',
    /the Library already holds world\/a\.md/,
  );
});

it('SP-62: a copy at another path is refused, naming its document', async () => {
  assert.match(
    (await check('same.md', 'other/copy.md'))[0] ?? '',
    /identical to the Library document world\/a\.md/,
  );
});

it('SP-62: an unchanged document at its own path is accepted', async () => {
  assert.deepEqual(await check('same.md', 'world/a.md'), []);
});

it('SP-62: a changed text, a moved and a rolled over document are published', async () => {
  assert.deepEqual(await check('longer.md', 'world/a.md'), []);
  assert.deepEqual(await check('other.md', 'world/a.md'), []);
  assert.deepEqual(await check('same.md', 'other/a.md', ['world/a.md']), []);
  const rollover = await publishedAgain(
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

it('SP-62: the passage is not published as a Library document', async () => {
  const problems = await publishedAgain(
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
  assert.equal(problems.length, 2);
  for (const problem of problems) {
    assert.match(problem, /the passage is kept by itself and is not published/);
  }
});
