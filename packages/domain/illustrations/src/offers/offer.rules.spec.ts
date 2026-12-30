// Specification: what is read of the pictures that the Storyteller gave for a passage, and the pixels
// of each shape (IL-22 to IL-25, IL-27).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { checkImageSize } from '@offscreen/images';
import { readOffers, SHAPE_SIZES } from './offer.rules.js';

const read = (given: unknown, paragraphs = 3) => readOffers(given, paragraphs);
const one = (values: object) =>
  read([
    { prompt: 'a lighthouse', title: 'T', description: 'D', ...values },
  ])[0];

it('IL-22 a picture is read with its place, shape, title, description and prompt, and nothing else', () => {
  assert.deepEqual(
    read([
      {
        place: 1,
        shape: 'portrait',
        title: 'The keeper',
        description: 'An old man with a lamp',
        prompt: 'An old man holds a lamp on a stair.',
        width: 4000,
      },
    ]),
    [
      {
        number: 1,
        place: 1,
        shape: 'portrait',
        title: 'The keeper',
        description: 'An old man with a lamp',
        prompt: 'An old man holds a lamp on a stair.',
      },
    ],
  );
});

it.each([
  ['the paragraph it stands behind', 2, 2],
  ['before the text', 0, 0],
  ['below the text', -7, 0],
  ['beyond the text', 12, 3],
  ['a fraction', 1.9, 1],
  ['endlessly far', Number.POSITIVE_INFINITY, 3],
  ['no number', '1', 3],
  ['not a number', Number.NaN, 3],
  ['nothing', undefined, 3],
])('IL-22 a place that is %s is read as a paragraph', (_name, given, place) => {
  assert.equal(one({ place: given })?.place, place);
});

it.each([
  ['landscape', 'landscape'],
  ['portrait', 'portrait'],
  ['square', 'square'],
  ['round', 'landscape'],
  [undefined, 'landscape'],
])('IL-22 the shape %s is read as %s', (given, shape) => {
  assert.equal(one({ shape: given })?.shape, shape);
});

it.each([undefined, null, 'pictures', 4, { prompt: 'a lighthouse' }])(
  'IL-22 %j, which is no list, gives no offer and refuses nothing',
  (given) => {
    assert.deepEqual(read(given), []);
  },
);

it('IL-23 a picture without a prompt, or with one that is blank after it was fitted, is left out', () => {
  const read3 = read([
    null,
    'a lighthouse',
    { title: 'no prompt' },
    { prompt: 7 },
    { prompt: '  \n ' },
    { prompt: '\u0000\u0001\u007f' },
    { prompt: 'drawn' },
  ]);
  assert.deepEqual(
    read3.map(({ number, prompt }) => [number, prompt]),
    [[1, 'drawn']],
  );
});

it('IL-23 IL-25 a prompt is fitted, and half of a character pair is replaced', () => {
  assert.equal(one({ prompt: 'a\u0000b\ud800' })?.prompt, 'a b\ufffd');
  assert.equal(one({ prompt: 'x'.repeat(5000) })?.prompt, 'x'.repeat(2000));
});

it('IL-24 the first eight usable pictures become offers, numbered in the order they were given', () => {
  const given = Array.from({ length: 12 }, (_, i) => ({
    prompt: i === 0 ? '' : `picture ${String(i)}`,
  }));
  assert.deepEqual(
    read(given).map(({ number, prompt }) => [number, prompt]),
    Array.from({ length: 8 }, (_, i) => [i + 1, `picture ${String(i + 1)}`]),
  );
});

it.each([
  [
    'every NUL is lost and a broken pair replaced',
    { title: 'a\u0000b\udc00', description: '\ud800c\u0000' },
    ['ab\ufffd', '\ufffdc'],
  ],
  [
    'both are cut to their bounds, never through a character',
    { title: '😀'.repeat(121), description: 'd'.repeat(501) },
    ['😀'.repeat(120), 'd'.repeat(500)],
  ],
  [
    'a missing title is the description, cut to the bound of a title',
    { description: 'd'.repeat(300) },
    ['d'.repeat(120), 'd'.repeat(300)],
  ],
  [
    'a blank description is the title, cut to the bound of a description',
    { title: 't'.repeat(600), description: ' \u0000 ' },
    ['t'.repeat(120), 't'.repeat(500)],
  ],
  ['without both, each is "Picture"', { title: 9 }, ['Picture', 'Picture']],
])('IL-25 %s', (_name, words, [title, description]) => {
  const offer = one({ title: undefined, description: undefined, ...words });
  assert.deepEqual([offer?.title, offer?.description], [title, description]);
});

it.each([
  ['landscape', 1024, 768],
  ['portrait', 768, 1024],
  ['square', 992, 992],
] as const)(
  'IL-27 a %s picture is %i by %i pixels, which a generator makes and which counts as one megapixel',
  (shape, width, height) => {
    const size = SHAPE_SIZES[shape];
    assert.deepEqual(size, { width, height });
    checkImageSize(size);
    assert.equal(Math.ceil((width * height) / 1_000_000), 1);
  },
);
