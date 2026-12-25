// Specification tests of the build command (CFG-6 to CFG-9), against a throwaway workspace and the real compiler.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { afterAll, test } from 'vitest';

const command = fileURLToPath(
  new URL('../../bin/tsc-build.ts', import.meta.url),
);
const compiler = join(
  dirname(createRequire(import.meta.url).resolve('typescript/package.json')),
  'bin/tsc',
);
const roots: string[] = [];
afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

// A workspace with its own `tsc` on PATH, as `pnpm run` gives one.
function workspace(sources: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'tsc-build-'));
  roots.push(root);
  mkdirSync(join(root, 'bin'));
  symlinkSync(compiler, join(root, 'bin/tsc'));
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        rootDir: 'src',
        outDir: 'dist',
        module: 'nodenext',
        target: 'es2023',
        strict: true,
        noEmitOnError: true,
      },
      include: ['src'],
    }),
  );
  for (const [path, text] of Object.entries(sources)) {
    write(root, path, text);
  }
  return root;
}
function write(root: string, path: string, text: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
function env(root: string) {
  return {
    ...process.env,
    PATH: `${join(root, 'bin')}:${String(process.env.PATH)}`,
  };
}
function build(root: string) {
  return spawnSync(process.execPath, [command, '-p', 'tsconfig.json'], {
    cwd: root,
    env: env(root),
    encoding: 'utf8',
  });
}
function tree(dir: string, at = ''): string[] {
  return readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? [`${join(at, e.name)}/`, ...tree(dir, join(at, e.name))]
      : [join(at, e.name)],
  );
}
function staging(root: string) {
  return readdirSync(root).filter((name) => name.startsWith('dist.next'));
}

test('CFG-6 dist holds exactly what the compile emitted; a removed source leaves no output or empty folder', () => {
  const root = workspace({
    'src/a.ts': 'export const a = 1;\n',
    'src/old/b.ts': 'export const b = 2;\n',
  });
  assert.equal(build(root).status, 0);
  assert.deepEqual(tree(join(root, 'dist')).sort(), [
    'a.js',
    'old/',
    'old/b.js',
  ]);
  rmSync(join(root, 'src/old'), { recursive: true });
  assert.equal(build(root).status, 0);
  assert.deepEqual(tree(join(root, 'dist')), ['a.js']);
});

test('CFG-7 a failed compile leaves dist as it was and exits with the compiler status', () => {
  const root = workspace({ 'src/a.ts': 'export const a = 1;\n' });
  assert.equal(build(root).status, 0);
  write(root, 'src/broken.ts', 'export const broken: number = "x";\n');
  const failed = build(root);
  assert.notEqual(failed.status, 0);
  assert.deepEqual(tree(join(root, 'dist')), ['a.js']);
  assert.deepEqual(staging(root), []);
});

test('CFG-7 a compiler that cannot start is named, and the command exits 1', () => {
  const root = workspace({ 'src/a.ts': 'export const a = 1;\n' });
  const run = spawnSync(process.execPath, [command], {
    cwd: root,
    env: { ...process.env, PATH: '/nonexistent' },
    encoding: 'utf8',
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /cannot run tsc/);
  assert.deepEqual(staging(root), []);
});

test('CFG-8 dist is updated in place and an unchanged output is not rewritten', () => {
  const root = workspace({
    'src/a.ts': 'export const a = 1;\n',
    'src/b.ts': 'export const b = 2;\n',
  });
  assert.equal(build(root).status, 0);
  const before = statSync(join(root, 'dist'));
  const a = statSync(join(root, 'dist/a.js'));
  write(root, 'src/b.ts', 'export const b = 3;\n');
  assert.equal(build(root).status, 0);
  assert.equal(statSync(join(root, 'dist')).ino, before.ino);
  assert.equal(statSync(join(root, 'dist/a.js')).mtimeMs, a.mtimeMs);
});

test('CFG-9 two concurrent builds both finish with a complete dist and no staging folder', async () => {
  const root = workspace({
    'src/a.ts': 'export const a = 1;\n',
    'src/b.ts': 'export const b = 2;\n',
  });
  const run = () =>
    new Promise((resolve) => {
      spawn(process.execPath, [command, '-p', 'tsconfig.json'], {
        cwd: root,
        env: env(root),
        stdio: 'ignore',
      }).on('exit', resolve);
    });
  assert.deepEqual(await Promise.all([run(), run()]), [0, 0]);
  assert.deepEqual(tree(join(root, 'dist')).sort(), ['a.js', 'b.js']);
  assert.deepEqual(staging(root), []);
  assert.ok(existsSync(join(root, 'dist/a.js')));
});
