import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import { isPgNarrowable, toCandidateSql } from './dialect.rules.js';

test('DC-54 subset patterns produce a newline-sensitive predicate and the exact matcher', () => {
  for (const p of [
    'foo',
    'a.b*c+d?',
    'x{2,3}y{2}z{1,}',
    '[a-z0-9_]+',
    '[^ab]',
    '^a|b$',
    '(ab|cd)',
    '(ab)+',
    '(ab)?',
    '(a+)?',
    '(a*){1}',
    '(a+){0,1}',
    '(ab){2,3}',
    'x{255}',
    '\\.\\(\\)\\\\',
    '',
  ]) {
    const sensitive = toCandidateSql(p, true);
    assert.equal(sensitive.source, `(?n)${p}`);
    assert.equal(sensitive.operator, '~');
    assert.equal(sensitive.regex.flags, 'g');
    const insensitive = toCandidateSql(p, false);
    assert.equal(insensitive.operator, '~*');
    assert.equal(insensitive.regex.flags, 'gi');
  }
});

test('DC-54 the predicate source is line-anchored, as the JS matcher sees lines', () => {
  assert.match(
    'a\nfoo',
    new RegExp(toCandidateSql('^foo', true).source.slice(4), 'm'),
  );
});

test('DC-55 unsupported or invalid patterns are refused', () => {
  const refused = [
    '\\w',
    '\\d+',
    '\\bfoo',
    '\\1',
    '(a)\\1',
    '(?=a)',
    '(?!a)',
    '(?<=a)',
    '(?<n>a)',
    '(?:a)',
    '(?i)a',
    'a*?',
    'a+?',
    'a??',
    'a{2}?',
    '(a',
    'a)',
    '[a',
    '[]a]',
    '[^]',
    '[\\w]',
    '[[:alpha:]]',
    '(a+)+b',
    '(a*)*',
    '(a|aa)+',
    '(a|b)*',
    '(a|aa){2,}',
    '((a+)b)*',
    '(a+){2}',
    '(x(y*))+',
    'a\0b',
    '\0',
    'a{',
    'a{,3}',
    'x{999}',
    'x{256}',
    'x{1,256}',
    '}',
    '*a',
    'a**',
    '\\u0041',
    '\\_',
    'a\\',
    '[z-a]',
  ];
  for (const p of refused) {
    assert.throws(
      () => toCandidateSql(p, true),
      UnsupportedGrepPatternError,
      p,
    );
  }
});

test('DC-54 astral-sensitive `.` or `[^` and non-ASCII case folding fall back to no narrowing', () => {
  for (const p of ['foo', 'a\\.b', '[.]x', '[a-z]+', '^a|b$', 'é']) {
    assert.equal(isPgNarrowable(p, true), true, p);
  }
  for (const p of ['a.b', '[^x]', 'a\\\\.b', '[unterminated']) {
    assert.equal(isPgNarrowable(p, true), false, p);
  }
  assert.equal(isPgNarrowable('é', false), false);
  assert.equal(isPgNarrowable('[🚀a]{2}', true), false);
  assert.equal(isPgNarrowable('abc', false), true);
});
