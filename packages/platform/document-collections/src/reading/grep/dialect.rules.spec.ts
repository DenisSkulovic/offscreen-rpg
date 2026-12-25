import { expect, test } from 'vitest';
import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import { isPgNarrowable, toCandidateSql } from './dialect.rules.js';

test.each([
  { pattern: 'foo' },
  { pattern: 'a.b*c+d?' },
  { pattern: 'x{2,3}y{2}z{1,}' },
  { pattern: '[a-z0-9_]+' },
  { pattern: '[^ab]' },
  { pattern: '^a|b$' },
  { pattern: '(ab|cd)' },
  { pattern: '(ab)+' },
  { pattern: '(ab)?' },
  { pattern: '(a+)?' },
  { pattern: '(a*){1}' },
  { pattern: '(a+){0,1}' },
  { pattern: '(ab){2,3}' },
  { pattern: 'x{255}' },
  { pattern: '\\.\\(\\)\\\\' },
  { pattern: '' },
])(
  'DC-54 the pattern /$pattern/ narrows line by line in PostgreSQL and matches in JavaScript',
  ({ pattern }) => {
    expect(toCandidateSql(pattern, true)).toStrictEqual({
      source: `(?n)${pattern}`,
      operator: '~',
      regex: new RegExp(pattern, 'g'),
    });
    expect(toCandidateSql(pattern, false)).toStrictEqual({
      source: `(?n)${pattern}`,
      operator: '~*',
      regex: new RegExp(pattern, 'gi'),
    });
  },
);

test.each([
  { pattern: '\\w' },
  { pattern: '\\d+' },
  { pattern: '\\bfoo' },
  { pattern: '\\1' },
  { pattern: '(a)\\1' },
  { pattern: '(?=a)' },
  { pattern: '(?!a)' },
  { pattern: '(?<=a)' },
  { pattern: '(?<n>a)' },
  { pattern: '(?:a)' },
  { pattern: '(?i)a' },
  { pattern: 'a*?' },
  { pattern: 'a+?' },
  { pattern: 'a??' },
  { pattern: 'a{2}?' },
  { pattern: '(a' },
  { pattern: 'a)' },
  { pattern: '[a' },
  { pattern: '[]a]' },
  { pattern: '[^]' },
  { pattern: '[\\w]' },
  { pattern: '[[:alpha:]]' },
  { pattern: '(a+)+b' },
  { pattern: '(a*)*' },
  { pattern: '(a|aa)+' },
  { pattern: '(a|b)*' },
  { pattern: '(a|aa){2,}' },
  { pattern: '((a+)b)*' },
  { pattern: '(a+){2}' },
  { pattern: '(x(y*))+' },
  { pattern: 'a\0b' },
  { pattern: '\0' },
  { pattern: 'a{' },
  { pattern: 'a{,3}' },
  { pattern: 'x{999}' },
  { pattern: 'x{256}' },
  { pattern: 'x{1,256}' },
  { pattern: '}' },
  { pattern: '*a' },
  { pattern: 'a**' },
  { pattern: '\\u0041' },
  { pattern: '\\_' },
  { pattern: 'a\\' },
  { pattern: '[z-a]' },
])('DC-55 the pattern /$pattern/ is refused', ({ pattern }) => {
  expect(() => toCandidateSql(pattern, true)).toThrow(
    UnsupportedGrepPatternError,
  );
});

test.each([
  { pattern: 'foo', caseSensitive: true, narrows: true },
  { pattern: 'a\\.b', caseSensitive: true, narrows: true },
  { pattern: '[.]x', caseSensitive: true, narrows: true },
  { pattern: '[a-z]+', caseSensitive: true, narrows: true },
  { pattern: '^a|b$', caseSensitive: true, narrows: true },
  { pattern: 'é', caseSensitive: true, narrows: true },
  { pattern: 'abc', caseSensitive: false, narrows: true },
  { pattern: 'a.b', caseSensitive: true, narrows: false },
  { pattern: '[^x]', caseSensitive: true, narrows: false },
  { pattern: 'a\\\\.b', caseSensitive: true, narrows: false },
  { pattern: '[unterminated', caseSensitive: true, narrows: false },
  { pattern: '[🚀a]{2}', caseSensitive: true, narrows: false },
  { pattern: 'é', caseSensitive: false, narrows: false },
])(
  'DC-54 whether PostgreSQL may narrow by /$pattern/, case sensitive $caseSensitive, is $narrows',
  ({ pattern, caseSensitive, narrows }) => {
    expect(isPgNarrowable(pattern, caseSensitive)).toBe(narrows);
  },
);
