// Witness for trace rule 6: a set's file table and the unit's code name the same files.
// Run: node --test scripts/repo-tools/check-trace-files.integration.mjs
import assert from 'node:assert/strict';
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
  listAgrees,
  passes,
  refuses,
  run,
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

test('rule 6 refuses a type-only import from a folder not allowed', () => {
  refuses(
    crossing("import type { One } from '../a/one.types.js';\n"),
    DISALLOWED,
  );
  refuses(
    crossing("export type T = import('../a/one.types.js').One;\n"),
    DISALLOWED,
  );
});

test('rule 6 refuses a re-export from a folder not allowed', () => {
  refuses(crossing("export * from '../a/one.types';\n"), DISALLOWED);
  refuses(
    crossing("export type { One } from '../a/one.types.js';\n"),
    DISALLOWED,
  );
});

test('rule 6 refuses a dynamic import from a folder not allowed', () => {
  refuses(
    crossing("export const load = () => import('../a/one.types.js');\n"),
    DISALLOWED,
  );
});

test('rule 6 resolves a folder import to its index', () => {
  refuses(
    demo(
      [folder('a/'), folder('b/')],
      [file('a/index.ts'), file('b/two.types.ts')],
      {
        'a/index.ts': ONE,
        'b/two.types.ts': "import '../a';\n",
      },
    ),
    /b\/two\.types\.ts imports a\/index\.ts, and the `b\/` row/,
  );
});

test('rule 6 passes an import from a listed folder', () => {
  passes(crossing("import { one } from '../a/one.types.js';\n", '`a/`'));
});

test('rule 6 passes a row marked (not built) that has no file', () => {
  passes(demo([folder('a/')], [file('a/later.types.ts', ' (not built)')]));
});

test('rule 6 lets a folder of every folder import any, and none import itself', () => {
  passes(
    crossing("import { one } from '../a/one.types.js';\n", 'every folder'),
  );
  passes(
    demo(
      [folder('a/', 'none')],
      [file('a/one.types.ts'), file('a/two.types.ts')],
      {
        'a/one.types.ts': ONE,
        'a/two.types.ts': "import { one } from './one.types.js';\n",
      },
    ),
  );
});

test('rule 6 gives a file to the longest listed folder that contains it', () => {
  const nested = (may) =>
    demo(
      [folder('a/'), folder('db/', '`a/`'), folder('db/tables/', may)],
      [file('a/one.types.ts'), file('db/tables/deep/t.table.ts')],
      {
        'a/one.types.ts': ONE,
        'db/tables/deep/t.table.ts': "import '../../../a/one.types.js';\n",
      },
    );
  refuses(nested('none'), /the `db\/tables\/` row .* does not allow `a\/`/);
  passes(nested('`a/`'));
});

test('rule 6 ignores test files and declaration files', () => {
  listAgrees(
    demo([folder('a/')], [file('a/one.types.ts')], {
      'a/one.types.ts': ONE,
      'a/one.test.ts': "import '../b/x.js';\n",
      'a/one.spec.tsx': ONE,
      'a/one.integration.ts': ONE,
      'a/shim.d.ts': ONE,
    }),
  );
});

test('rule 6 counts .tsx files', () => {
  refuses(
    demo([folder('a/')], [], {
      'a/view.types.tsx': 'export const v = <p />;\n',
    }),
    /a\/view\.types\.tsx has no row/,
  );
  passes(
    demo([folder('a/')], [file('a/view.types.tsx'), file('a/use.types.ts')], {
      'a/view.types.tsx': "export const v = <p>don't</p>;\n",
      'a/use.types.ts': "import { v } from './view.types.jsx';\n",
    }),
  );
});

test('rule 6 ignores imports of packages', () => {
  passes(
    demo([folder('a/')], [file('a/one.types.ts')], {
      'a/one.types.ts': "import 'node:fs';\nimport '@offscreen/db';\n",
    }),
  );
});

const SERVICES = `\n## Services\n\n| Service | Statements |\n| --- | --- |\n| \`OneService\` | DM-1 |\n`;
const SERVICE = 'export class OneService {}\n';

test('rule 7 names a package or app without a section and does not fail', () => {
  const r = run({
    'packages/bare': { set: BASE, src: { 'a.service.ts': SERVICE } },
    'apps/bare': { set: BASE.replaceAll('DM', 'AP') },
    'packages/fake': {
      set: SET([folder('testing/')], [file('testing/x.service.ts')]).replaceAll(
        'DM',
        'FK',
      ),
      src: { 'testing/x.service.ts': SERVICE },
    },
    'tools/bare': { set: BASE.replaceAll('DM', 'TL') },
  });
  passes(r);
  assert.match(
    r.out,
    /rule 7 REPORT: [^\n]*: 3\n {2}apps\/bare: 1\n {2}packages\/bare: 2\nrule 8/,
  );
});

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
