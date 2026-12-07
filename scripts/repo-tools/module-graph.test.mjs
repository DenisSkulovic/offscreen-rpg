import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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

function fixture(run) {
  const root = mkdtempSync(path.join(tmpdir(), 'module-graph-'));
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  const command = (env = process.env) =>
    spawnSync(process.execPath, [script, '--root', root], {
      encoding: 'utf8',
      env,
    });
  try {
    write('package.json', '{"name":"root","private":true}\n');
    write(
      'pnpm-workspace.yaml',
      "packages:\n  - 'apps/*'\n  - 'packages/*/*'\n",
    );
    run({ root, write, command });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const A = 'apps/a/package.json';
const B = 'packages/family/b/package.json';
const NAMED_A = '{"name":"@offscreen/a"}\n';
const NAMED_B = '{"name":"@offscreen/b"}\n';

test('the command discovers ordinary and nested workspaces and reports violations', () => {
  fixture(({ root, write, command }) => {
    write(A, NAMED_A);
    write(B, NAMED_B);
    assert.notEqual(command().status, 0, 'no Git repository');
    assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
    const clean = command();
    assert.equal(clean.status, 0, clean.stderr);
    assert.match(clean.stdout, /0 errors, 0 warnings, 2 packages/);

    write(
      B,
      '{"name":"@offscreen/b","devDependencies":{"@offscreen/contracts":"1"}}\n',
    );
    write('apps/a/src/x.ts', IMPORT_B);
    const violation = command();
    assert.equal(violation.status, 1, violation.stderr);
    assert.match(
      violation.stdout,
      /error forbidden-retired-contracts-dependency @offscreen\/b/,
    );
    assert.match(
      violation.stdout,
      /error undeclared-production-import apps\/a\/src\/x\.ts:1/,
    );
  });
});

test('the command refuses an empty, malformed or ambiguous inventory', () => {
  fixture(({ root, write, command }) => {
    assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
    const refused = (reason) => {
      const result = command();
      assert.notEqual(result.status, 0, String(reason));
      assert.match(result.stderr, reason);
    };
    refused(/no workspaces found/);
    write(A, '{"name":');
    refused(/ERR_PNPM_JSON_PARSE|Command failed/);
    write(A, '{}\n');
    refused(/no consistent package name/);
    write(A, NAMED_A);
    write(B, NAMED_A);
    refused(/duplicate package name/);
  });
});

test('the command refuses unavailable or untrustworthy enumeration', () => {
  fixture(({ root, write, command }) => {
    write(A, NAMED_A);
    const withPnpm = (body) => {
      write('bin/pnpm', `#!/bin/sh\n${body}\n`);
      chmodSync(path.join(root, 'bin/pnpm'), 0o755);
      return command({ ...process.env, PATH: path.join(root, 'bin') });
    };
    const record = { name: '@offscreen/a', path: path.join(root, 'apps/a') };
    const emit = (value) => `echo '${JSON.stringify(value)}'`;
    for (const [body, reason] of [
      ['exit 1', /Command failed/],
      [':', /JSON/],
      ['echo not-json', /JSON/],
      [emit({}), /not a list/],
      [emit([{ name: '@offscreen/a' }]), /no absolute path/],
      [emit([{ ...record, path: tmpdir() }]), /outside the root/],
      [emit([{ ...record, path: path.join(root, 'gone') }]), /ENOENT/],
      [emit([record, { ...record, name: '@offscreen/c' }]), /consistent/],
      [emit([record, record]), /duplicate/],
    ]) {
      const result = withPnpm(body);
      assert.notEqual(result.status, 0, body);
      assert.match(result.stderr, reason, body);
    }
    const missing = command({ ...process.env, PATH: path.join(root, 'empty') });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /spawnSync pnpm ENOENT/);
  });
});
