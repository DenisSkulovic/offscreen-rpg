import { expect, test } from 'vitest';
import { MAX_TEXT_BYTES } from '@offscreen/text-versioning';
import { MAX_STORED_BODY_BYTES } from '../db/search.table.js';
import { chunkBounds, chunkTexts, prepareBody } from './body.rules.js';

test('DC-19 DC-67 a body keeps its BOM, CRLF and final newline, its size is in UTF-8 bytes', () => {
  const text = '\uFEFFline\r\nlast\r\n';

  const checked = prepareBody(text);

  expect(checked).toMatchObject({ kind: 'ok', body: { text, utf8Bytes: 15 } });
});

test('DC-67 the digest of a body is the SHA-256 of its UTF-8 bytes', () => {
  expect(prepareBody('')).toStrictEqual({
    kind: 'ok',
    body: {
      text: '',
      utf8Bytes: 0,
      sha256:
        'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    },
  });
});

test.each([
  { name: 'with a lone surrogate', text: 'ok\ud800', reason: 'ill_formed' },
  { name: 'with NUL', text: 'a\0b', reason: 'nul' },
  {
    name: 'over 512 KiB',
    text: 'a'.repeat(524_289),
    reason: 'too_large',
  },
  {
    name: 'over 512 KiB in bytes alone',
    text: '世'.repeat(174_763),
    reason: 'too_large',
  },
])(
  'DC-19 DC-84 DC-129 a body $name is refused as $reason',
  ({ text, reason }) => {
    expect(prepareBody(text)).toStrictEqual({ kind: 'invalid', reason });
  },
);

test('DC-84 a body of exactly 512 KiB is admitted whole', () => {
  const checked = prepareBody('a'.repeat(524_288));

  expect.assert(checked.kind === 'ok');
  expect(checked.body.text.length).toBe(524_288);
});

test('DC-170 TV-20 the text store holds every body that may stand stored', () => {
  expect(MAX_TEXT_BYTES).toBeGreaterThanOrEqual(MAX_STORED_BODY_BYTES);
});

test.each([
  { name: 'an empty body', text: '', ends: [] },
  { name: 'a short body', text: 'hello', ends: [5] },
  {
    name: 'a paragraph break before a later line break',
    text: `${'a'.repeat(10)}\n\n${'b'.repeat(3000)}\n${'c'.repeat(2000)}`,
    ends: [12, 3013, 5013],
  },
  {
    name: 'a line break before a later space',
    text: `${'a'.repeat(100)}\n${'b'.repeat(100)} ${'c'.repeat(5000)}`,
    ends: [101, 202, 4298, 5202],
  },
  {
    name: 'a space',
    text: `${'a'.repeat(100)} ${'b'.repeat(5000)}`,
    ends: [101, 4197, 5101],
  },
  {
    name: 'one unbroken line',
    text: 'x'.repeat(10_000),
    ends: [4096, 8192, 10_000],
  },
  {
    name: 'emoji, each one code point',
    text: '😀'.repeat(5000),
    ends: [4096, 5000],
  },
  {
    name: 'a line break as the last character of the window',
    text: `${'a'.repeat(4095)}\n${'b'.repeat(10)}`,
    ends: [4096, 4106],
  },
  {
    name: 'a paragraph break that ends the window',
    text: `${'a'.repeat(4094)}\n\n${'b'.repeat(10)}`,
    ends: [4096, 4106],
  },
  {
    name: 'a paragraph break across the edge of the window',
    text: `${'a'.repeat(4095)}\n\n${'b'.repeat(10)}`,
    ends: [4096, 4107],
  },
])(
  'DC-50 the search chunks of a text with $name cover it and end at $ends',
  ({ text, ends }) => {
    expect(chunkBounds(text)).toStrictEqual(
      ends.map((endCp, index) => ({ startCp: ends[index - 1] ?? 0, endCp })),
    );
  },
);

test('DC-50 a chunk is cut by code points, as PostgreSQL cuts it', () => {
  const text = `${'😀'.repeat(3000)}\n\n${'é'.repeat(3000)}`;

  const chunks = chunkTexts(text, chunkBounds(text));

  expect(chunks).toStrictEqual([`${'😀'.repeat(3000)}\n\n`, 'é'.repeat(3000)]);
});
