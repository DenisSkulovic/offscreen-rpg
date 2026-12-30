// Specification: how the words of a proposal are mended before it is judged (SP-400, SP-401).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { tidyProposal } from './proposal-tidy.rules.js';

const broken = 'a\0b\ud800c';
const tidy = 'ab\ufffdc';

const titleOf = (title: string) =>
  Reflect.get(Object(tidyProposal({ title })), 'title') as unknown;

it('SP-400 removes NUL and replaces half of a character pair in the title, the options and a passage given as text', () => {
  assert.deepEqual(
    tidyProposal({
      title: broken,
      passage: { text: broken },
      options: [
        { label: broken, risk: `\udc00${broken}` },
        { label: 'Go', risk: 'a\0' },
      ],
    }),
    {
      title: tidy,
      passage: { text: tidy },
      options: [
        { label: tidy, risk: `\ufffd${tidy}` },
        { label: 'Go', risk: 'a' },
      ],
    },
  );
});

it('SP-400 leaves ordinary text of any script as it is', () => {
  const words = '\u6f6e\u6c50 \u05d2\u05d0\u05d5\u05ea \u{1F30A}\n\t*tide*';
  const input = {
    title: words,
    passage: { text: words },
    options: [{ label: words }, { label: 'Go', risk: words }],
  };
  assert.deepEqual(tidyProposal(input), input);
});

it('SP-400 SP-402 leaves every path as it came', () => {
  const input = {
    passage: { file: broken },
    publish: [{ file: broken, from: broken, path: broken }],
    remove: [broken],
    atHand: [broken],
  };
  assert.deepEqual(tidyProposal(input), input);
});

it.each([
  ['at its bound', 'x'.repeat(200), 'x'.repeat(200)],
  ['over its bound', 'x'.repeat(5_000), 'x'.repeat(200)],
  [
    'with a character across its bound',
    `${'x'.repeat(199)}\u{1F30A}y`,
    'x'.repeat(199),
  ],
  [
    'long only before the NUL characters go',
    `${'\0'.repeat(50)}${'x'.repeat(200)}`,
    'x'.repeat(200),
  ],
])('SP-401 SP-193 a title %s is cut at a character', (_, title, kept) => {
  assert.equal(titleOf(title), kept);
});

it.each([
  ['is empty', ''],
  ['holds only NUL characters', '\0\0'],
  ['holds only space', ' \n\t\u3000'],
  ['is space as far as its bound', `${' '.repeat(200)}Night`],
])('SP-401 a title that %s is none', (_, title) => {
  assert.deepEqual(tidyProposal({ title }), {});
});

it('SP-400 leaves what is no proposal to the check', () => {
  for (const input of [null, 'words', 7, { title: 7, options: 'none' }]) {
    assert.deepEqual(tidyProposal(input), input);
  }
});
