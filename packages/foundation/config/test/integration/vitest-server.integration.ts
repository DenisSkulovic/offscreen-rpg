// Specification tests of the server test configuration (CFG-18, CFG-20): throwaway workspaces run
// by the real Vitest.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const vitest = join(
  dirname(createRequire(import.meta.url).resolve('vitest/package.json')),
  'vitest.mjs',
);
// Inside the package, so that a workspace resolves `vitest`.
const parent = fileURLToPath(new URL('../../build/', import.meta.url));
mkdirSync(parent, { recursive: true });
const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const CONFIG = "export { default } from '../../vitest/server.mjs';\n";
const passing = (name) =>
  `import { test } from 'vitest';\ntest('${name}', () => {});\n`;

function workspace(files) {
  const root = mkdtempSync(join(parent, 'vitest-server-'));
  roots.push(root);
  for (const [name, text] of Object.entries({
    'vitest.config.ts': CONFIG,
    ...files,
  })) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}
// Vitest refuses a focused case by itself in CI (CFG-23), so no run here looks like one.
const { CI: _, ...workstation } = process.env;
// `timeout` ends the whole process group, the workers included.
const run = (cwd, project, ...options) =>
  spawnSync(
    'timeout',
    [
      '--signal=KILL',
      '30',
      process.execPath,
      vitest,
      'run',
      `--project=${project}`,
      '--reporter=json',
      '--outputFile=result.json',
      ...options,
    ],
    { cwd, env: workstation, encoding: 'utf8' },
  );
const casesOf = (root) =>
  JSON.parse(readFileSync(join(root, 'result.json'), 'utf8'))
    .testResults.flatMap(({ assertionResults }) => assertionResults)
    .map(({ title }) => title)
    .sort();

test('CFG-18 each project runs its own files and none of the other', () => {
  const root = workspace({
    'src/a.spec.ts': passing('spec'),
    'scripts/b.spec.ts': passing('script'),
    'test/public/c.test.ts': passing('public'),
    'test/integration/d.integration.ts': passing('integration'),
    'src/e.integration.ts': passing('beside'),
    'scripts/f.integration.ts': passing('command'),
    'test/fixtures/g.ts': "throw new Error('a helper is no test');\n",
  });
  const unit = run(root, 'unit');
  assert.equal(unit.status, 0, unit.stdout + unit.stderr);
  assert.deepEqual(casesOf(root), ['public', 'script', 'spec']);
  const integration = run(root, 'integration');
  assert.equal(integration.status, 0, integration.stdout + integration.stderr);
  assert.deepEqual(casesOf(root), ['beside', 'command', 'integration']);
});

test('CFG-18 a mock, a global and a variable that a case replaced are back in the next one', () => {
  const root = workspace({
    'src/a.spec.ts': `import { expect, test, vi } from 'vitest';
test('replaces', () => {
  vi.spyOn(Math, 'max').mockReturnValue(-1);
  vi.stubGlobal('fetch', 'replaced');
  vi.stubEnv('CFG_18', 'replaced');
  expect([Math.max(1), fetch, process.env.CFG_18]).toEqual([-1, 'replaced', 'replaced']);
});
test('finds them back', () => {
  expect(Math.max(1)).toBe(1);
  expect(fetch).toBeTypeOf('function');
  expect(process.env.CFG_18).toBeUndefined();
});
`,
  });
  const unit = run(root, 'unit');
  assert.equal(unit.status, 0, unit.stdout + unit.stderr);
});

test('CFG-20 coverage counts a source file no test loads, and no spec', () => {
  const root = workspace({
    'src/a.ts': 'export const a = 1;\n',
    'src/forgotten.ts': 'export const forgotten = 1;\n',
    'src/a.spec.ts': `import { a } from './a';\n${passing('spec')}void a;\n`,
  });
  const unit = run(root, 'unit', '--coverage.enabled');
  assert.equal(unit.status, 0, unit.stdout + unit.stderr);
  const report = (name) =>
    JSON.parse(readFileSync(join(root, 'coverage', name), 'utf8'));
  assert.deepEqual(Object.keys(report('coverage-final.json')).sort(), [
    join(root, 'src/a.ts'),
    join(root, 'src/forgotten.ts'),
  ]);
  assert.equal(report('coverage-summary.json').total.lines.total, 2);
});

const FOCUSED = `import { test } from 'vitest';
test.only('focused', () => {});
test('fails', () => { throw new Error('skipped unseen'); });
`;

for (const [kind, file] of [
  ['unit', 'src/a.spec.ts'],
  ['integration', 'test/a.integration.ts'],
])
  test(`CFG-23 a focused ${kind} case fails the run outside CI`, () => {
    const root = workspace({ [file]: FOCUSED });
    const { status, stdout, stderr } = run(root, kind);
    assert.equal(status, 1, stdout + stderr);
  });

test('CFG-23 the unit test command refuses a focused case whatever the configuration', () => {
  const root = workspace({
    'src/a.spec.ts': FOCUSED,
    'vitest.config.ts':
      "export default { test: { include: ['src/*.spec.ts'] } };\n",
  });
  const command = fileURLToPath(
    new URL('../../bin/unit-test-vitest.mjs', import.meta.url),
  );
  const { status, stdout, stderr } = spawnSync(
    'timeout',
    ['--signal=KILL', '30', process.execPath, command],
    { cwd: root, env: workstation, encoding: 'utf8' },
  );
  assert.equal(status, 1, stdout + stderr);
});
