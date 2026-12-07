import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { checkModuleGraph } from './module-graph.mjs';

const script = fileURLToPath(new URL('./module-graph.mjs', import.meta.url));

const pkg = (short, manifest = {}) => ({
  directory: `packages/${short}`,
  name: `@offscreen/${short}`,
  manifest: { name: `@offscreen/${short}`, ...manifest },
});
const on = (short) => ({ [`@offscreen/${short}`]: 'workspace:*' });
const source = (file, text) => ({ path: `packages/${file}`, text });
const IMPORT_B = "import '@offscreen/b';\n";

function check(aManifest, file, text = IMPORT_B) {
  return checkModuleGraph({
    packages: [pkg('a', aManifest), pkg('b')],
    sources: [source(file, text)],
  });
}

test('production source accepts dependencies and peerDependencies only', () => {
  for (const field of ['dependencies', 'peerDependencies']) {
    assert.deepEqual(
      check({ [field]: on('b') }, 'a/src/x.ts').errors,
      [],
      field,
    );
  }
  for (const manifest of [
    {},
    { devDependencies: on('b') },
    { optionalDependencies: on('b') },
  ]) {
    assert.deepEqual(check(manifest, 'a/src/x.ts').errors, [
      'undeclared-production-import packages/a/src/x.ts:1 @offscreen/b',
    ]);
  }
});

test('type-only, re-export, dynamic and subpath specifiers all need a declaration', () => {
  for (const text of [
    "import type { T } from '@offscreen/b';\n",
    "export * from '@offscreen/b';\n",
    "export const load = () => import('@offscreen/b');\n",
    "import '@offscreen/b/schemas';\n",
  ]) {
    assert.equal(check({}, 'a/src/x.ts', text).errors.length, 1, text);
  }
});

test('test files may use devDependencies; an undeclared test import warns', () => {
  for (const file of ['a/src/x.test.ts', 'a/src/test/helper.ts']) {
    assert.deepEqual(check({ devDependencies: on('b') }, file), {
      errors: [],
      warnings: [],
    });
    assert.deepEqual(check({}, file), {
      errors: [],
      warnings: [`undeclared-test-import packages/${file}:1 @offscreen/b`],
    });
  }
});

test('a cross-package runtime cycle through distinct files fails; type-only does not', () => {
  const run = (back) =>
    checkModuleGraph({
      packages: [
        pkg('a', { peerDependencies: on('b') }),
        pkg('b', { peerDependencies: on('a') }),
      ],
      sources: [source('a/src/one.ts', IMPORT_B), source('b/src/two.ts', back)],
    }).errors;
  assert.deepEqual(run("export * from '@offscreen/a';\n"), [
    'package-source-cycle @offscreen/a → @offscreen/b',
  ]);
  assert.deepEqual(run("import type { T } from '@offscreen/a';\n"), []);
});

test('a manifest dependency cycle fails; a devDependency edge does not close one', () => {
  const run = (field) =>
    checkModuleGraph({
      packages: [
        pkg('a', { dependencies: on('b') }),
        pkg('b', { dependencies: on('c') }),
        pkg('c', { [field]: on('a') }),
      ],
      sources: [],
    }).errors;
  assert.deepEqual(run('dependencies'), [
    'package-dependency-cycle @offscreen/a → @offscreen/b → @offscreen/c',
  ]);
  assert.deepEqual(run('devDependencies'), []);
});

test('the retired contracts package is refused in every manifest field', () => {
  for (const field of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    assert.deepEqual(
      checkModuleGraph({
        packages: [pkg('a', { [field]: on('contracts') })],
        sources: [],
      }).errors,
      [
        `forbidden-retired-contracts-dependency @offscreen/a depends on @offscreen/contracts (${field})`,
      ],
    );
  }
});

test('the command passes a clean workspace and fails closed', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'module-graph-'));
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  const run = () =>
    spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' });
  try {
    write('pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n");
    write('packages/a/package.json', '{"name":"@offscreen/a"}\n');
    assert.notEqual(run().status, 0, 'no Git repository');
    assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
    assert.equal(run().status, 0, run().stderr);
    write('pnpm-workspace.yaml', "packages:\n  - 'packages/*/*'\n");
    assert.notEqual(run().status, 0, 'nested workspace pattern');
    write('pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n");
    write('packages/a/package.json', '{"name":');
    assert.notEqual(run().status, 0, 'malformed manifest');
    write('packages/a/package.json', '{}\n');
    assert.notEqual(run().status, 0, 'nameless manifest');
    write('packages/a/package.json', '{"name":"@offscreen/a"}\n');
    write('packages/b/package.json', '{"name":"@offscreen/b"}\n');
    write('packages/a/src/x.ts', IMPORT_B);
    const violation = run();
    assert.equal(violation.status, 1);
    assert.match(violation.stdout, /error undeclared-production-import/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
