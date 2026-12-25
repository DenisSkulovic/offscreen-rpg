import { expect, test } from 'vitest';
import { localizeMatch, positiveTerms, validateQuery } from './query.rules.js';

test.each([
  { query: 'dragon castle', terms: ['dragon', 'castle'] },
  { query: 'dragon -castle', terms: ['dragon'] },
  { query: '-castle dragon', terms: ['dragon'] },
  { query: 'dragon or castle', terms: ['dragon', 'castle'] },
  { query: '"red dragon" hoard', terms: ['red', 'dragon', 'hoard'] },
  { query: '-"red dragon" hoard', terms: ['hoard'] },
  { query: '"open ended', terms: ['open', 'ended'] },
  { query: 'well-known', terms: ['well', 'known'] },
  { query: 'OR', terms: [] },
])('DC-50 the query $query asks for $terms', ({ query, terms }) => {
  expect(positiveTerms(query)).toStrictEqual(terms);
});

test.each([
  { name: 'without text', query: '', reason: 'empty' },
  { name: 'of spaces', query: '   ', reason: 'empty' },
  { name: 'that only excludes', query: '-a -b', reason: 'no_positive_terms' },
  {
    name: 'that excludes a phrase',
    query: '-"red dragon"',
    reason: 'no_positive_terms',
  },
  { name: 'of signs', query: '!!! ???', reason: 'no_positive_terms' },
  { name: 'of an operator', query: 'or', reason: 'no_positive_terms' },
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
  { name: 'that only excludes', query: '-castle', mode: 'metadata' },
] as const)(
  'DC-53 DC-88 a $mode query $name is accepted',
  ({ query, mode }) => {
    expect(validateQuery(query, mode)).toBe(undefined);
  },
);

test.each([
  {
    name: 'a term in another case',
    query: 'Dragon',
    chunk: 'one\ntwo dragon\nthree',
    before: 10,
    line: 12,
    excerpt: 'two dragon',
  },
  {
    name: 'a term taken literally',
    query: 'x_y',
    chunk: 'xzy\nx_y',
    before: 0,
    line: 2,
    excerpt: 'x_y',
  },
  {
    name: 'only an excluded term',
    query: 'dragon -castle',
    chunk: '\n \ncastle only',
    before: 0,
    line: null,
    excerpt: 'castle only',
  },
  {
    name: 'nothing asked for',
    query: '-dragon',
    chunk: 'dragon',
    before: 0,
    line: null,
    excerpt: 'dragon',
  },
  {
    name: 'a term in a long line',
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
  'DC-50 DC-114 DC-157 a chunk with $name gives line $line and its excerpt',
  ({ query, chunk, before, line, excerpt }) => {
    expect(localizeMatch(query, chunk, before)).toStrictEqual({
      line,
      excerpt,
    });
  },
);
