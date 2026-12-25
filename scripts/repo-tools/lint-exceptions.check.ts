// Static check of code-quality.md, "Lint": an exception covers the next line and names its rule as the
// configuration does, and nothing but the root configuration decides what is linted. Oxlint obeys the
// comments and files below before any rule can report them, so this search refuses them.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

import { expect, test } from 'vitest';

import config from '../../oxlint.config.ts';

const DIRECTIVE =
  /(?:\/\/|\/\*)[\s*]*((?:oxlint|eslint)-(?:disable|enable)[^\n]*)/gu;
const EXCEPTION =
  /^eslint-disable-next-line (?<rules>[^\s,]+(?:, [^\s,]+)*) -- \S/u;
/** The lint cases hold such comments as text. */
const CASES = /^scripts\/repo-tools\/lint-[a-z-]+\.(?:integration|check)\.ts$/u;
const CODE = /\.[cm]?[jt]sx?$/u;
/** Files that would change what lint sees, wherever they stand. */
const HIDING =
  /(?:^|\/)(?:\.oxlintrc[^/]*|\.eslintignore|eslint\.config\.[^/]+)$|\/oxlint\.config\.[^/]+$/u;
/** The configured names. Oxlint also obeys others, which the list of forbidden exceptions misses. */
const RULES = new Set(
  (config.overrides ?? []).flatMap(({ rules }) => Object.keys(rules ?? {})),
);

/** The comments in `text` that are no exception for the next line with a configured rule and a reason. */
function refusedComments(text: string): string[] {
  return [...text.matchAll(DIRECTIVE)]
    .map(([, comment = '']) => comment)
    .filter((comment) => {
      const rules = EXCEPTION.exec(comment)?.groups?.rules?.split(', ');
      return rules?.every((rule) => RULES.has(rule)) !== true;
    });
}

function list(...options: readonly string[]): string[] {
  return execFileSync('git', ['ls-files', '-z', ...options], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter((file) => file !== '' && !file.startsWith('work/'));
}

const FILES = list('--cached', '--others', '--exclude-standard');

test.each([
  '// eslint-disable-next-line no-console -- a reason',
  '{/* eslint-disable-next-line no-console, no-debugger -- a reason */}',
])('an exception for the next line is accepted: %s', (comment) => {
  expect(refusedComments(comment)).toStrictEqual([]);
});

test.each([
  '/* eslint-disable */',
  '/*\n eslint-disable\n*/',
  '/**\n * eslint-disable no-console -- a\n */',
  '/* eslint-enable */',
  'a(); // eslint-disable-line no-console -- a',
  '// oxlint-disable-next-line no-console -- a',
  '/* oxlint-disable */',
  '// eslint-disable-next-line',
  '// eslint-disable-next-line no-console',
  '// eslint-disable-next-line no-explicit-any -- a',
  '// eslint-disable-next-line typescript/no-explicit-any -- a',
  '// eslint-disable-next-line typescript-eslint/no-explicit-any -- a',
  '// eslint-disable-next-line typescript/ban-ts-comment -- a',
  '// eslint-disable-next-line react/exhaustive-deps -- a',
])('any other comment is refused: %j', (comment) => {
  expect(refusedComments(comment)).toHaveLength(1);
});

test('no comment of the repository switches lint off another way', () => {
  const refused = FILES.filter(
    (file) => CODE.test(file) && !CASES.test(file) && existsSync(file),
  ).flatMap((file) =>
    refusedComments(readFileSync(file, 'utf8')).map((text) => [file, text]),
  );

  expect(refused).toStrictEqual([]);
});

test('no other file decides what is linted', () => {
  expect(FILES.filter((file) => HIDING.test(file))).toStrictEqual([]);
});

test('no ignore file hides code of the repository from lint', () => {
  const ignored = list('--cached', '--ignored', '--exclude-standard');

  expect(ignored.filter((file) => CODE.test(file))).toStrictEqual([]);
});
