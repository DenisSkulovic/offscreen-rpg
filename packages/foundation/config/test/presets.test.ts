import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import server from '../vitest/server.ts';

// The presets are read through the package's own export map, as a workspace extends them.
const presetSchema = z.object({
  extends: z.string().optional(),
  compilerOptions: z.record(z.string(), z.unknown()),
});
const manifestSchema = z.object({
  exports: z.record(z.string(), z.string()),
});
async function preset(name: string) {
  const file = fileURLToPath(
    import.meta.resolve(`@offscreen/config/typescript/${name}`),
  );
  return presetSchema.parse(JSON.parse(await readFile(file, 'utf8')));
}

async function baseOptions() {
  return (await preset('base')).compilerOptions;
}

test('CFG-1 the base preset targets ES2023 and is strict', async () => {
  const options = await baseOptions();
  assert.equal(options.target, 'ES2023');
  for (const name of [
    'strict',
    'noUncheckedIndexedAccess',
    'exactOptionalPropertyTypes',
    'noImplicitOverride',
    'noEmitOnError',
    'forceConsistentCasingInFileNames',
  ]) {
    assert.equal(options[name], true, name);
  }
});

test('CFG-2 node and web extend base and loosen none of its settings', async () => {
  const base = await baseOptions();
  for (const name of ['node', 'web']) {
    const { extends: parent, compilerOptions } = await preset(name);
    assert.equal(parent, './base.json', name);
    for (const [option, value] of Object.entries(base)) {
      // `web` replaces the library list; every other baseline setting stays as set.
      if (option !== 'lib' && option in compilerOptions) {
        assert.deepEqual(compilerOptions[option], value, `${name} ${option}`);
      }
    }
  }
});

test('CFG-3 the node preset uses NodeNext, declarations and source maps', async () => {
  const { compilerOptions } = await preset('node');
  assert.equal(compilerOptions.module, 'NodeNext');
  assert.equal(compilerOptions.moduleResolution, 'NodeNext');
  assert.equal(compilerOptions.declaration, true);
  assert.equal(compilerOptions.sourceMap, true);
});

test('CFG-4 the web preset uses the DOM, bundler resolution and no emit', async () => {
  const { compilerOptions } = await preset('web');
  assert.ok(z.array(z.string()).parse(compilerOptions.lib).includes('dom'));
  assert.equal(compilerOptions.module, 'esnext');
  assert.equal(compilerOptions.moduleResolution, 'bundler');
  assert.equal(compilerOptions.isolatedModules, true);
  assert.equal(compilerOptions.noEmit, true);
});

test('CFG-24 the scripts preset keeps the node preset and accepts only what Node runs itself', async () => {
  const { extends: parent, compilerOptions } = await preset('scripts');
  assert.equal(parent, './node.json');
  assert.deepEqual(compilerOptions, {
    noEmit: true,
    allowImportingTsExtensions: true,
    erasableSyntaxOnly: true,
    verbatimModuleSyntax: true,
  });
});

test('CFG-5 CFG-30 the package exports exactly the presets, the commands and what they load', async () => {
  const { exports } = manifestSchema.parse(
    JSON.parse(
      await readFile(new URL('../package.json', import.meta.url), 'utf8'),
    ),
  );
  assert.deepEqual(Object.keys(exports).sort(), [
    './case-end',
    './edited-files',
    './lint-deps',
    './tsc-build',
    './typescript/base',
    './typescript/node',
    './typescript/scripts',
    './typescript/web',
    './unit-test',
    './unit-test-vitest',
    './unit-test/guard',
    './unit-test/reporter',
    './unit-test/vitest-reporter',
    './vitest/server',
  ]);
  for (const name of [
    'tsc-build',
    'lint-deps',
    'unit-test',
    'unit-test-vitest',
  ]) {
    assert.equal(exports[`./${name}`], `./bin/${name}.ts`);
  }
  for (const name of ['base', 'node', 'scripts', 'web']) {
    assert.match(exports[`./typescript/${name}`] ?? '', /\.json$/);
  }
});

test('CFG-19 an integration case may take 10 s and its hooks 30 s, and a unit case sets no time of its own', () => {
  const times = server.test.projects.map(({ test: project }) => [
    project.name,
    project.testTimeout,
    project.hookTimeout,
  ]);
  assert.deepEqual(times, [
    ['unit', undefined, undefined],
    ['integration', 10_000, 30_000],
  ]);
});
