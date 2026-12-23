import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  likeContains,
  localizeLine,
  MAX_QUERY_LENGTH,
  positiveTerms,
  validateQuery,
} from './query.rules.js';

test('DC-50 positive terms follow websearch syntax', () => {
  assert.deepEqual(positiveTerms('dragon castle'), ['dragon', 'castle']);
  assert.deepEqual(positiveTerms('dragon -castle'), ['dragon']);
  assert.deepEqual(positiveTerms('-castle dragon'), ['dragon']);
  assert.deepEqual(positiveTerms('dragon or castle'), ['dragon', 'castle']);
  assert.deepEqual(positiveTerms('"red dragon" hoard'), [
    'red',
    'dragon',
    'hoard',
  ]);
  assert.deepEqual(positiveTerms('-"red dragon" hoard'), ['hoard']);
  assert.deepEqual(positiveTerms('"open ended'), ['open', 'ended']);
  assert.deepEqual(positiveTerms('well-known'), ['well', 'known']);
  assert.deepEqual(positiveTerms('OR'), []);
});

test('DC-53 DC-88 an empty, too-long, NUL, ill-formed or no-positive-term query is refused', () => {
  assert.equal(MAX_QUERY_LENGTH, 1000);
  for (const [query, reason] of [
    ['', 'empty'],
    ['   ', 'empty'],
    ['-castle', 'no-positive-terms'],
    ['-a -b', 'no-positive-terms'],
    ['!!! ???', 'no-positive-terms'],
    ['-"red dragon"', 'no-positive-terms'],
    ['or', 'no-positive-terms'],
    ['x'.repeat(1001), 'too-long'],
    ['x'.repeat(999) + '😀', 'too-long'],
    ['a\0b', 'nul'],
    ['a\ud800', 'nul'],
  ] as const) {
    assert.deepEqual(
      validateQuery(query, 'content'),
      { kind: 'invalid-query', reason },
      JSON.stringify(query.slice(0, 20)),
    );
  }
});

test('DC-53 DC-88 a query of exactly the limit, and a negation-only metadata query, are accepted', () => {
  assert.equal(validateQuery('x'.repeat(1000), 'content'), undefined);
  assert.equal(validateQuery('x'.repeat(998) + '😀', 'content'), undefined);
  assert.equal(validateQuery('-castle', 'metadata'), undefined);
});

test('DC-51 LIKE metacharacters are escaped', () => {
  assert.equal(likeContains('100%_a\\b'), '%100\\%\\_a\\\\b%');
  assert.equal(likeContains('plain'), '%plain%');
});

test('DC-50 line localization is document-relative and null when absent', () => {
  assert.equal(localizeLine('Dragon', 'one\ntwo dragon\nthree', 10), 12);
  assert.equal(localizeLine('dragon -castle', 'castle only', 0), null);
  assert.equal(
    localizeLine('x_y', 'xzy\nx_y', 0),
    2,
    'underscore is a literal word character',
  );
  assert.equal(localizeLine('dragon', null, 0), null);
  assert.equal(localizeLine('-dragon', 'dragon', 0), null);
});
