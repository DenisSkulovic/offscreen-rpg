// Witness for trace rule 6: a set's file table and the unit's code name the same files.
// Run: node --test scripts/repo-tools/check-trace-files.integration.mjs
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  BASE,
  build,
  check,
  demo,
  file,
  folder,
  passes,
  refuses,
  SET,
} from './check-trace-fixtures.mjs';

const ONE = 'export const one = 1;\nexport type One = number;\n';
// Two folders, `b/` importing `a/` with no permission to.
const crossing = (body, may = 'none') =>
  demo(
    [folder('a/'), folder('b/', may)],
    [file('a/one.types.ts'), file('b/two.types.ts')],
    { 'a/one.types.ts': ONE, 'b/two.types.ts': body },
  );
const DISALLOWED =
  /b\/two\.types\.ts imports a\/one\.types\.ts, and the `b\/` row of .*REQUIREMENTS\.md does not allow `a\/`/;

test('rule 6 passes a file list and code that agree', () => {
  passes(
    demo(
      [folder('./', 'every folder'), folder('a/')],
      [file('index.ts'), file('a/one.types.ts'), file('a/two.types.mts')],
      {
        'index.ts': "export * from './a/one.types.js';\n",
        'a/one.types.ts': ONE,
        'a/two.types.mts': ONE,
      },
    ),
  );
});

test('rule 6 refuses a file that no row names', () => {
  refuses(
    demo([folder('a/')], [file('a/one.types.ts')], {
      'a/one.types.ts': ONE,
      'a/stray.types.ts': ONE,
    }),
    /a\/stray\.types\.ts has no row in .*REQUIREMENTS\.md/,
  );
});

test('rule 6 refuses a row whose file does not exist', () => {
  refuses(
    demo([folder('a/')], [file('a/ghost.ts')]),
    /REQUIREMENTS\.md names a\/ghost\.ts, which does not exist/,
  );
});

test('rule 6 refuses a file named by two rows', () => {
  refuses(
    demo([folder('a/')], [file('a/one.types.ts'), file('a/one.types.ts')], {
      'a/one.types.ts': ONE,
    }),
    /REQUIREMENTS\.md names a\/one\.types\.ts in more than one row/,
  );
});

test('rule 6 refuses a row with an empty cell, in either table', () => {
  refuses(
    demo(
      [['`a/`', '', 'none']],
      [
        ['`a/one.types.ts`', 'A job', ''],
        ['`a/two.types.ts`', 'A job'],
      ],
      { 'a/one.types.ts': ONE, 'a/two.types.ts': ONE },
    ),
    /row a\/ of .*REQUIREMENTS\.md has an empty cell/,
    /row a\/one\.types\.ts of .*REQUIREMENTS\.md has an empty cell/,
    /row a\/two\.types\.ts of .*REQUIREMENTS\.md has an empty cell/,
  );
});

test('rule 6 refuses a file in a folder the section does not describe', () => {
  refuses(
    demo([folder('a/')], [file('b/one.types.ts'), file('top.ts')], {
      'b/one.types.ts': ONE,
      'top.ts': ONE,
    }),
    /b\/one\.types\.ts is in no folder that .*REQUIREMENTS\.md describes/,
    /top\.ts is in no folder that .*REQUIREMENTS\.md describes/,
  );
});

test('rule 6 refuses a value import from a folder not allowed', () => {
  refuses(crossing("import { one } from '../a/one.types.js';\n"), DISALLOWED);
});

const SERVICES = `\n## Services\n\n| Service | Statements |\n| --- | --- |\n| \`OneService\` | DM-1 |\n`;
const SERVICE = 'export class OneService {}\n';

test('rule 7 refuses a candidate that removes a section', () => {
  const set = SET([folder('./')], [file('one.service.ts')]);
  const root = build({
    'packages/demo': {
      set: set + SERVICES,
      src: { 'one.service.ts': SERVICE },
    },
  });
  const git = (...a) =>
    spawnSync('git', ['-C', root, '-c', 'user.name=t', ...a], {
      env: { ...process.env, GIT_COMMITTER_EMAIL: 't@t', EMAIL: 't@t' },
    });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'target');
  const against = () => check(root, '--target', 'HEAD');
  passes(against());
  const path = join(root, 'packages/demo/REQUIREMENTS.md');
  writeFileSync(path, set);
  refuses(against(), /rule 7 packages\/demo: .* no `## Services` section/);
  writeFileSync(path, BASE + SERVICES);
  refuses(against(), /rule 7 packages\/demo: .* no `## Files` section/);
});
