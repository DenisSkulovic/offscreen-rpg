import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { z } from 'zod';

import server from '../../vitest/server.ts';

const presetSchema = z.object({
  extends: z.string().optional(),
  compilerOptions: z.record(z.string(), z.unknown()),
});
const manifestSchema = z.object({
  exports: z.record(z.string(), z.string()),
});

function readJson(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8'),
  );
}

function readPreset(name: string) {
  return presetSchema.parse(readJson(`typescript/${name}.json`));
}

test('CFG-1 the base preset targets ES2023 and is strict', () => {
  const { compilerOptions } = readPreset('base');

  expect(compilerOptions).toMatchObject({
    target: 'ES2023',
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    noImplicitOverride: true,
    noEmitOnError: true,
    forceConsistentCasingInFileNames: true,
  });
});

test.each([{ name: 'node' }, { name: 'web' }])(
  'CFG-2 the $name preset extends base and loosens none of its settings',
  ({ name }) => {
    const base = readPreset('base').compilerOptions;

    const { extends: parent, compilerOptions } = readPreset(name);

    // `web` replaces the library list; every other baseline setting stays as set.
    expect(parent).toBe('./base.json');
    expect({ ...base, ...compilerOptions, lib: base.lib }).toMatchObject(base);
  },
);

test('CFG-3 the node preset uses NodeNext, declarations and source maps', () => {
  const { compilerOptions } = readPreset('node');

  expect(compilerOptions).toMatchObject({
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    declaration: true,
    sourceMap: true,
  });
});

test('CFG-4 the web preset uses the DOM, bundler resolution and no emit', () => {
  const { compilerOptions } = readPreset('web');

  expect(compilerOptions.lib).toContain('dom');
  expect(compilerOptions).toMatchObject({
    module: 'esnext',
    moduleResolution: 'bundler',
    isolatedModules: true,
    noEmit: true,
  });
});

test('CFG-24 the scripts preset keeps the node preset and accepts only what Node runs itself', () => {
  const preset = readPreset('scripts');

  expect(preset).toStrictEqual({
    extends: './node.json',
    compilerOptions: {
      noEmit: true,
      allowImportingTsExtensions: true,
      erasableSyntaxOnly: true,
      verbatimModuleSyntax: true,
    },
  });
});

test('CFG-5 the package exports exactly the presets, the commands and what they load', () => {
  const { exports } = manifestSchema.parse(readJson('package.json'));

  expect(exports).toStrictEqual({
    './typescript/base': './typescript/base.json',
    './typescript/node': './typescript/node.json',
    './typescript/scripts': './typescript/scripts.json',
    './typescript/web': './typescript/web.json',
    './tsc-build': './bin/tsc-build.ts',
    './lint-deps': './bin/lint-deps.ts',
    './unit-test-vitest': './bin/unit-test-vitest.ts',
    './unit-test/vitest-reporter': './unit-test/vitest-reporter.ts',
    './unit-test/guard': './unit-test/guard.ts',
    './vitest/server': './vitest/server.ts',
    './free-port': './vitest/free-port.ts',
    './case-end': './unit-test/case-end.ts',
  });
});

test('CFG-19 an integration case may take 10 s and its hooks 30 s, and a unit case sets no time of its own', () => {
  const times = server.test.projects.map(({ test: project }) => [
    project.name,
    project.testTimeout,
    project.hookTimeout,
  ]);

  expect(times).toStrictEqual([
    ['unit', undefined, undefined],
    ['integration', 10_000, 30_000],
  ]);
});
