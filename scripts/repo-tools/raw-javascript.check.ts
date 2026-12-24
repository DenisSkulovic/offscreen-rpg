// Static check of docs/system/engineering-environment.md, "Every script is TypeScript": a tracked
// JavaScript file is one of those listed here, each with its reason.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

import { expect, test } from 'vitest';

/** Files whose tool or runner asks for JavaScript by name. */
const REQUIRED = [
  'eslint.config.mjs',
  'eslint.quality.config.mjs',
  '.dependency-cruiser.cjs',
  'packages/web/design-system/postcss.config.mjs',
  'apps/web/postcss.config.mjs',
  // The structure gate runs from the target revision through standard input, by this name.
  'scripts/repo-tools/check-structure.mjs',
  // Imported by infra/environments/release/, which only the owner releases changes to.
  'infra/images/release/verify-production-rewrite.mjs',
];
/** Source that INFRA-REQ-01 replaces and deletes; it is not converted first. */
const RETIRING =
  /^(?:infra\/(?:platform|clusters|environments|verification|images\/distribution)\/|scripts\/repo-tools\/(?:stack|offscreen)[-.])/u;
/** The development observability group, which stays, lives among them. */
const DEVELOPMENT =
  /^infra\/platform\/observability\/(?:(?:dev|phoenix)\/|tests\/(?:dev-group|phoenix))/u;
/** Records of work, not code that anything runs. */
const RECORDS = /^work\/(?:archive|.*\/prototypes)\//u;

test('every script is TypeScript, except the files listed with a reason', () => {
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '*.js',
      '*.mjs',
      '*.cjs',
      '*.jsx',
    ],
    { encoding: 'utf8' },
  )
    .split('\n')
    .filter((file) => file !== '' && existsSync(file));
  expect(
    files.filter(
      (file) =>
        !REQUIRED.includes(file) &&
        !RECORDS.test(file) &&
        (!RETIRING.test(file) || DEVELOPMENT.test(file)),
    ),
  ).toEqual([]);
});
