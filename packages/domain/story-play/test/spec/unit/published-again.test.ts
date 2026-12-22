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
    files,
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

it('SP-62: an identical text is refused at any path, naming its document', async () => {
  for (const path of ['other/copy.md', 'world/a.md']) {
    assert.match(
      (await check('same.md', path))[0] ?? '',
      /identical to the Library document world\/a\.md/,
    );
  }
});

it('SP-62: a changed text and a moved document are published', async () => {
  assert.deepEqual(await check('longer.md', 'world/a.md'), []);
  assert.deepEqual(await check('other.md', 'world/a.md'), []);
  assert.deepEqual(await check('same.md', 'other/a.md', ['world/a.md']), []);
});
