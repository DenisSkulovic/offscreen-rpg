import { expect, test } from 'vitest';
import {
  listQueryTerms,
  listQueryWords,
  localizeMatch,
  matchText,
  readQuery,
  validateQuery,
} from './query.rules.js';

test.each([
  { query: 'Dragon castle', words: ['dragon', 'castle'] },
  { query: 'dragon DRAGON dragon', words: ['dragon'] },
  {
    query: '"red dragon" -castle or',
    words: ['red', 'dragon', 'castle', 'or'],
  },
  { query: "a&!b|(c):*<->d'ee", words: ['a', 'b', 'c', 'd', 'ee'] },
  { query: 'well-known x_y', words: ['well', 'known', 'x', 'y'] },
  { query: 'МЕЧ и щит', words: ['меч', 'и', 'щит'] },
  { query: 'किताब', words: ['किताब'] },
  {
    query: 'pi 3.14. and/or a@b.io',
    words: ['pi', '3.14', 'and/or', 'a@b.io'],
  },
  { query: '!!! ???', words: [] },
])('DC-172 the query $query holds the words $words', ({ query, words }) => {
  expect(listQueryWords(query)).toStrictEqual(words);
});

test.each([
  { query: "Mira's sword", words: ['mira', 'sword'] },
  { query: 'Mira’s don’t', words: ['mira', 'don'] },
  { query: "l'épée o'clock x y", words: ['l', 'épée', 'o', 'clock', 'x', 'y'] },
  { query: "'s", words: ['s'] },
])(
  'DC-177 the query $query leaves out a one-letter ending after an apostrophe',
  ({ query, words }) => {
    expect(listQueryWords(query)).toStrictEqual(words);
  },
);

test('DC-178 a word of digits also asks for itself after a hyphen, as one word', () => {
  expect(listQueryTerms('03 2024 v2 3.14')).toStrictEqual([
    "'03' | '-03'",
    "'2024':* | '-2024':*",
    "'v2'",
    "'3.14':*",
  ]);
});

test.each([
  { name: 'without text', query: '', reason: 'empty' },
  { name: 'of spaces', query: '   ', reason: 'empty' },
  { name: 'of signs', query: '!!! ???', reason: 'no_words' },
  {
    name: 'of 33 different words',
    query: Array.from({ length: 33 }, (_, i) => `w${String(i)}`).join(' '),
    reason: 'too_many_words',
  },
  { name: 'over 1,000 units', query: 'x'.repeat(1001), reason: 'too_long' },
  {
    name: 'over 1,000 units by an emoji',
    query: `${'x'.repeat(999)}😀`,
    reason: 'too_long',
  },
  { name: 'with NUL', query: 'a\0b', reason: 'nul' },
  { name: 'with a lone surrogate', query: 'a\ud800', reason: 'nul' },
])(
  'DC-53 DC-88 a content query $name is refused as $reason',
  ({ query, reason }) => {
    expect(validateQuery(query, 'content')).toStrictEqual({
      kind: 'invalid_query',
      reason,
    });
  },
);

test.each([
  { name: 'of 1,000 units', query: 'x'.repeat(1000), mode: 'content' },
  {
    name: 'of 1,000 units that ends with an emoji',
    query: `${'x'.repeat(998)}😀`,
    mode: 'content',
  },
  { name: 'of 33 times one word', query: 'w '.repeat(33), mode: 'content' },
  {
    name: 'of 33 different words',
    query: Array.from({ length: 33 }, (_, i) => `w${String(i)}`).join(' '),
    mode: 'metadata',
  },
  { name: 'of signs', query: '-', mode: 'metadata' },
] as const)(
  'DC-53 DC-88 a $mode query $name is accepted',
  ({ query, mode }) => {
    expect(validateQuery(query, mode)).toBe(undefined);
  },
);

test.each([
  {
    name: 'a word in another case',
    query: 'Dragon',
    chunk: 'one\ntwo dragon\nthree',
    before: 10,
    line: 12,
    excerpt: 'two dragon',
  },
  {
    name: 'a longer form of a word',
    query: 'меч',
    chunk: 'щит\nМечом и щитом',
    before: 0,
    line: 2,
    excerpt: 'Мечом и щитом',
  },
  {
    name: 'a short word inside a longer one first',
    query: 'an',
    chunk: 'anvil\nan ox',
    before: 0,
    line: 2,
    excerpt: 'an ox',
  },
  {
    name: 'the most of the words on a later line',
    query: 'dragon castle',
    chunk: 'dragon\ncastle of the dragon',
    before: 0,
    line: 2,
    excerpt: 'castle of the dragon',
  },
  {
    name: 'none of the words',
    query: 'dragon',
    chunk: '\n \ncastle only',
    before: 0,
    line: null,
    excerpt: 'castle only',
  },
  {
    name: 'a number after a hyphen',
    query: '03',
    chunk: 'chapter\non 2024-03-05',
    before: 0,
    line: 2,
    excerpt: 'on 2024-03-05',
  },
  {
    name: 'a word in a long line',
    query: 'dragon',
    chunk: `dragon${'x'.repeat(300)}`,
    before: 0,
    line: 1,
    excerpt: `dragon${'x'.repeat(194)}`,
  },
  {
    name: 'no text',
    query: 'dragon',
    chunk: null,
    before: 0,
    line: null,
    excerpt: '',
  },
])(
  'DC-114 DC-174 a chunk with $name gives line $line and its excerpt',
  ({ query, chunk, before, line, excerpt }) => {
    expect(localizeMatch(query, chunk, before)).toStrictEqual({
      line,
      excerpt,
    });
  },
);

test('DC-179 a query is read as its different words', () => {
  expect(readQuery('Dragon castle, DRAGON')).toStrictEqual({
    kind: 'ok',
    words: ['dragon', 'castle'],
  });
});

test.each([
  { name: 'without text', query: ' ', reason: 'empty' },
  { name: 'of signs', query: '!!!', reason: 'no_words' },
  {
    name: 'of 33 different words',
    query: Array.from({ length: 33 }, (_, i) => `w${String(i)}`).join(' '),
    reason: 'too_many_words',
  },
  { name: 'over 1,000 units', query: 'x'.repeat(1001), reason: 'too_long' },
  { name: 'with a lone surrogate', query: 'a\ud800', reason: 'nul' },
])('DC-179 a query $name is refused as $reason', ({ query, reason }) => {
  expect(readQuery(query)).toStrictEqual({ kind: 'invalid_query', reason });
});

test.each([
  {
    name: 'words on different lines',
    words: ['dragon', 'castle'],
    text: 'a dragon\nthe old castle',
    match: {
      held: 2,
      line: { index: 0, start: 0, held: 1, wordStart: 2 },
    },
  },
  {
    name: 'the most on a later line, as longer forms in another case',
    words: ['dragon', 'castle'],
    text: 'Dragon.\n\nIn the CASTLES of dragons',
    match: {
      held: 2,
      line: { index: 2, start: 9, held: 2, wordStart: 16 },
    },
  },
  {
    name: 'a short word only inside a longer one and then alone',
    words: ['an'],
    text: 'anvil\nof an ox',
    match: { held: 1, line: { index: 1, start: 6, held: 1, wordStart: 9 } },
  },
  {
    name: 'a number after a hyphen',
    words: ['03'],
    text: 'on 2024-03-05',
    match: { held: 1, line: { index: 0, start: 0, held: 1, wordStart: 8 } },
  },
  {
    name: 'none of the words',
    words: ['dragon'],
    text: 'castle only',
    match: { held: 0, line: null },
  },
])('DC-180 a text with $name', ({ words, text, match }) => {
  expect(matchText(words, text)).toStrictEqual(match);
});
