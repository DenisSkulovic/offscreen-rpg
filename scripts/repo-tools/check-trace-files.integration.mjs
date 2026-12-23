// Witness for trace rule 6: a set's file table and the unit's code name the same files.
// Run: node --test scripts/repo-tools/check-trace-files.integration.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const CHECK = new URL('./check-trace.mjs', import.meta.url).pathname;
const BASE = `# Demo requirements

Component requirements, ID prefix \`DM\`.

## Required behavior

- **DM-1** Works. (inspection)
`;
const table = (head, rows) =>
  `| ${head} |\n| --- | --- | --- |\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n`;
const SET = (folders, files) =>
  `${BASE}\n## Files\n\nThe files.\n\n${table('Folder | Holds | May import from', folders)}\n${table('File | Its job | Must not hold', files)}`;
const folder = (name, may = 'none') => [`\`${name}\``, 'Things', may];
const file = (name, mark = '') => [`\`${name}\`${mark}`, 'A job', 'The rest'];

const check = (root, ...args) => {
  const result = spawnSync('node', [CHECK, ...args, root], {
    encoding: 'utf8',
  });
  return { status: result.status, out: result.stdout };
};
// Builds a repository of workspaces, each with a set, a README and source files.
const build = (units) => {
  const root = mkdtempSync(join(tmpdir(), 'check-trace-'));
  const write = (path, body) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  write(
    'pnpm-workspace.yaml',
    'packages:\n  - packages/*\n  - apps/*\n  - tools/*\ncatalog:\n  a: 1\n',
  );
  for (const [unit, { set, src = {} }] of Object.entries(units)) {
    write(`${unit}/package.json`, '{}');
    write(
      `${unit}/README.md`,
      '# Demo\n\nRequirements: [REQUIREMENTS.md](REQUIREMENTS.md).\n',
    );
    write(`${unit}/REQUIREMENTS.md`, set);
    for (const [name, body] of Object.entries(src))
      write(`${unit}/src/${name}`, body);
  }
  return root;
};
const run = (units) => check(build(units));
const demo = (folders, files, src) =>
  run({ 'packages/demo': { set: SET(folders, files), src } });

const AGREE = /rule 6 FAIL: file list and code disagree: 0\n/;
const passes = (r) => {
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, AGREE);
};
const refuses = (r, ...findings) => {
  assert.equal(r.status, 1, r.out);
  for (const finding of findings) assert.match(r.out, finding);
};
const ONE = 'export const one = 1;\nexport type One = number;\n';
// Two folders, `b/` importing `a/` with no permission to.
const crossing = (body, may = 'none') =>
  demo(
    [folder('a/'), folder('b/', may)],
    [file('a/one.ts'), file('b/two.ts')],
    { 'a/one.ts': ONE, 'b/two.ts': body },
  );
const DISALLOWED =
  /b\/two\.ts imports a\/one\.ts, and the `b\/` row of .*REQUIREMENTS\.md does not allow `a\/`/;

test('rule 6 passes a file list and code that agree', () => {
  passes(
    demo(
      [folder('./', 'every folder'), folder('a/')],
      [file('index.ts'), file('a/one.ts'), file('a/two.mts')],
      {
        'index.ts': "export * from './a/one.js';\n",
        'a/one.ts': ONE,
        'a/two.mts': ONE,
      },
    ),
  );
});

test('rule 6 refuses a file that no row names', () => {
  refuses(
    demo([folder('a/')], [file('a/one.ts')], {
      'a/one.ts': ONE,
      'a/stray.ts': ONE,
    }),
    /a\/stray\.ts has no row in .*REQUIREMENTS\.md/,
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
    demo([folder('a/')], [file('a/one.ts'), file('a/one.ts')], {
      'a/one.ts': ONE,
    }),
    /REQUIREMENTS\.md names a\/one\.ts in more than one row/,
  );
});

test('rule 6 refuses a row with an empty cell, in either table', () => {
  refuses(
    demo(
      [['`a/`', '', 'none']],
      [
        ['`a/one.ts`', 'A job', ''],
        ['`a/two.ts`', 'A job'],
      ],
      { 'a/one.ts': ONE, 'a/two.ts': ONE },
    ),
    /row a\/ of .*REQUIREMENTS\.md has an empty cell/,
    /row a\/one\.ts of .*REQUIREMENTS\.md has an empty cell/,
    /row a\/two\.ts of .*REQUIREMENTS\.md has an empty cell/,
  );
});

test('rule 6 refuses a file in a folder the section does not describe', () => {
  refuses(
    demo([folder('a/')], [file('b/one.ts'), file('top.ts')], {
      'b/one.ts': ONE,
      'top.ts': ONE,
    }),
    /b\/one\.ts is in no folder that .*REQUIREMENTS\.md describes/,
    /top\.ts is in no folder that .*REQUIREMENTS\.md describes/,
  );
});

test('rule 6 refuses a value import from a folder not allowed', () => {
  refuses(crossing("import { one } from '../a/one.js';\n"), DISALLOWED);
});

test('rule 6 refuses a type-only import from a folder not allowed', () => {
  refuses(crossing("import type { One } from '../a/one.js';\n"), DISALLOWED);
  refuses(crossing("export type T = import('../a/one.js').One;\n"), DISALLOWED);
});

test('rule 6 refuses a re-export from a folder not allowed', () => {
  refuses(crossing("export * from '../a/one';\n"), DISALLOWED);
  refuses(crossing("export type { One } from '../a/one.js';\n"), DISALLOWED);
});

test('rule 6 refuses a dynamic import from a folder not allowed', () => {
  refuses(
    crossing("export const load = () => import('../a/one.js');\n"),
    DISALLOWED,
  );
});

test('rule 6 resolves a folder import to its index', () => {
  refuses(
    demo([folder('a/'), folder('b/')], [file('a/index.ts'), file('b/two.ts')], {
      'a/index.ts': ONE,
      'b/two.ts': "import '../a';\n",
    }),
    /b\/two\.ts imports a\/index\.ts, and the `b\/` row/,
  );
});

test('rule 6 passes an import from a listed folder', () => {
  passes(crossing("import { one } from '../a/one.js';\n", '`a/`'));
});

test('rule 6 passes a row marked (not built) that has no file', () => {
  passes(demo([folder('a/')], [file('a/later.ts', ' (not built)')]));
});

test('rule 6 lets a folder of every folder import any, and none import itself', () => {
  passes(crossing("import { one } from '../a/one.js';\n", 'every folder'));
  passes(
    demo([folder('a/', 'none')], [file('a/one.ts'), file('a/two.ts')], {
      'a/one.ts': ONE,
      'a/two.ts': "import { one } from './one.js';\n",
    }),
  );
});

test('rule 6 gives a file to the longest listed folder that contains it', () => {
  const nested = (may) =>
    demo(
      [folder('a/'), folder('db/', '`a/`'), folder('db/tables/', may)],
      [file('a/one.ts'), file('db/tables/deep/t.ts')],
      {
        'a/one.ts': ONE,
        'db/tables/deep/t.ts': "import '../../../a/one.js';\n",
      },
    );
  refuses(nested('none'), /the `db\/tables\/` row .* does not allow `a\/`/);
  passes(nested('`a/`'));
});

test('rule 6 ignores test files and declaration files', () => {
  passes(
    demo([folder('a/')], [file('a/one.ts')], {
      'a/one.ts': ONE,
      'a/one.test.ts': "import '../b/x.js';\n",
      'a/one.spec.tsx': ONE,
      'a/one.integration.ts': ONE,
      'a/shim.d.ts': ONE,
    }),
  );
});

test('rule 6 counts .tsx files', () => {
  refuses(
    demo([folder('a/')], [], { 'a/view.tsx': 'export const v = <p />;\n' }),
    /a\/view\.tsx has no row/,
  );
  passes(
    demo([folder('a/')], [file('a/view.tsx'), file('a/use.ts')], {
      'a/view.tsx': "export const v = <p>don't</p>;\n",
      'a/use.ts': "import { v } from './view.jsx';\n",
    }),
  );
});

test('rule 6 ignores imports of packages', () => {
  passes(
    demo([folder('a/')], [file('a/one.ts')], {
      'a/one.ts': "import 'node:fs';\nimport '@offscreen/db';\n",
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
    /rule 7 REPORT: [^\n]*: 3\n {2}apps\/bare: 1\n {2}packages\/bare: 2\nuntraced/,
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
