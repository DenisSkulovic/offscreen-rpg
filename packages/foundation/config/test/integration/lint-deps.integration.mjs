// Specification tests of the dependency rules command (CFG-10, CFG-11), against throwaway
// repositories with their own rules and the real dependency-cruiser.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const command = fileURLToPath(
  new URL('../../bin/lint-deps.mjs', import.meta.url),
);
const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

// A repository whose only rule refuses an import of any file named forbidden.ts.
function repository(files) {
  const root = mkdtempSync(join(tmpdir(), 'lint-deps-'));
  roots.push(root);
  files['pnpm-workspace.yaml'] ??=
    "packages:\n  - 'apps/*'\n  - 'packages/*/*'\n  - 'tools/*'\n";
  files['.dependency-cruiser.cjs'] ??= `module.exports = {
  forbidden: [{ name: 'no-forbidden', severity: 'error', from: {}, to: { path: 'forbidden\\\\.ts$' } }],
  options: { doNotFollow: { path: 'node_modules' } },
};
`;
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
const importing = "import './forbidden.js';\nexport const x = 1;\n";
const run = (cwd, ...args) =>
  spawnSync(process.execPath, [command, ...args], { cwd, encoding: 'utf8' });

test('CFG-10 a workspace without a broken rule passes', () => {
  const root = repository({
    'packages/a/one/package.json': '{}',
    'packages/a/one/src/index.ts': 'export const x = 1;\n',
  });
  const result = run(join(root, 'packages/a/one'));
  assert.equal(result.status, 0, result.stderr);
});

test('CFG-10 it checks each folder of its kind and its top-level files, with paths from the repository root', () => {
  const cases = {
    'apps/web': ['app', 'src', 'test', 'e2e'],
    'packages/a/one': ['src', 'test', 'stories', 'scripts', '.storybook'],
    'tools/t': ['src', 'test', 'scripts', 'runner', 'suites'],
  };
  for (const [unit, folders] of Object.entries(cases)) {
    for (const folder of [...folders, '']) {
      const at = folder ? `${unit}/${folder}` : unit;
      const root = repository({
        [`${unit}/package.json`]: '{}',
        [`${at}/importer.mjs`]: importing,
        [`${at}/forbidden.ts`]: 'export {};\n',
      });
      const result = run(join(root, unit));
      assert.equal(result.status, 1, `${at}: ${result.stdout}${result.stderr}`);
      assert.match(
        result.stdout,
        new RegExp(`no-forbidden: ${at}/importer\\.mjs → ${at}/forbidden\\.ts`),
      );
    }
  }
});

test('CFG-10 it checks only its own workspace; --all checks every workspace', () => {
  const root = repository({
    'packages/a/one/package.json': '{}',
    'packages/a/one/src/index.ts': 'export const x = 1;\n',
    'packages/a/two/package.json': '{}',
    'packages/a/two/src/importer.ts': importing,
    'packages/a/two/src/forbidden.ts': 'export {};\n',
    'packages/README.md': '# packages\n',
    'packages/a/README.md': '# a\n',
  });
  assert.equal(run(join(root, 'packages/a/one')).status, 0);
  const all = run(join(root, 'packages/a/one'), '--all');
  assert.equal(all.status, 1);
  assert.match(all.stdout, /no-forbidden: packages\/a\/two\/src\/importer\.ts/);
});

test('CFG-11 it refuses whatever the number of violations, 256 included', () => {
  const files = {
    'packages/a/one/package.json': '{}',
    'packages/a/one/src/forbidden.ts': 'export {};\n',
  };
  for (let i = 0; i < 256; i += 1)
    files[`packages/a/one/src/f${i}.ts`] = importing;
  const result = run(join(repository(files), 'packages/a/one'));
  assert.equal(result.status, 1);
  assert.equal(result.stdout.match(/no-forbidden: /gu)?.length, 256);
});

test('CFG-11 when the checker cannot run it names the cause and exits 1', () => {
  const root = repository({
    '.dependency-cruiser.cjs': 'module.exports = {{ not javascript',
    'packages/a/one/package.json': '{}',
    'packages/a/one/src/index.ts': 'export const x = 1;\n',
  });
  const result = run(join(root, 'packages/a/one'));
  assert.equal(result.status, 1);
  assert.notEqual(result.stderr.trim(), '');
});
