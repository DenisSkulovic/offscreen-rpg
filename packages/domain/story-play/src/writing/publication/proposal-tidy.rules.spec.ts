// Specification: how the words of a proposal are mended before it is judged (SP-400, SP-401), and how a
// look is taken and what is counted of it (SP-395, SP-396, SP-398).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { tidyLook, tidyProposal } from './proposal-tidy.rules.js';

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

const colors = { base: '#111111', second: '#222222', light: '#333333' };
const words = {
  direction: 'above',
  spread: 'soft',
  haze: 'none',
  texture: 'smooth',
};
const option = (more: object) => ({ options: [{ label: 'Go', ...more }] });

it.each<[string, object, number]>([
  ['nothing given', option({}), 0],
  ['a neutral scene', { scene: 'neutral' }, 0],
  ['a sound scene', { scene: { ...colors, ...words } }, 0],
  ['a sound style, in part', option({ style: { tone: 'red' } }), 0],
  ['seven missing values but one', { scene: { base: '#111111' } }, 6],
  ['a wrong word', { scene: { ...colors, ...words, haze: 'thick' } }, 1],
  ['an unknown field', { scene: { ...colors, ...words, wind: 1 } }, 1],
  ['a scene that is not taken', { scene: { haze: 'none' } }, 1],
  ['a number for the scene', { scene: 7 }, 1],
  ['a number for a style', option({ style: 7 }), 1],
  ['wrong values of a style', option({ style: { tone: 1, size: 2 } }), 2],
  ['an unknown field of an option', option({ tone: 'red', hue: 1 }), 2],
])('SP-398 counts what was not taken as given: %s', (_, input, count) => {
  assert.equal(tidyLook(input).replaced, count);
});
