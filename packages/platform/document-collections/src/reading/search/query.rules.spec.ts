import { expect, test } from 'vitest';
import { localizeLine, positiveTerms, validateQuery } from './query.rules.js';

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
  },
  {
    name: 'a term taken literally',
    query: 'x_y',
    chunk: 'xzy\nx_y',
    before: 0,
    line: 2,
  },
  {
    name: 'only an excluded term',
    query: 'dragon -castle',
    chunk: 'castle only',
    before: 0,
    line: null,
  },
  {
    name: 'nothing asked for',
    query: '-dragon',
    chunk: 'dragon',
    before: 0,
    line: null,
  },
  { name: 'no text', query: 'dragon', chunk: null, before: 0, line: null },
])(
  'DC-50 DC-114 the line in the document of a chunk with $name is $line',
  ({ query, chunk, before, line }) => {
    expect(localizeLine(query, chunk, before)).toBe(line);
  },
);
