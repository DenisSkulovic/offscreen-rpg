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

import { z } from 'zod';

const vitest = join(
  dirname(createRequire(import.meta.url).resolve('vitest/package.json')),
  'vitest.mjs',
);
// Inside the package, so that a workspace resolves `vitest`.
const parent = fileURLToPath(new URL('../../build/', import.meta.url));
mkdirSync(parent, { recursive: true });
const roots: string[] = [];
after(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const CONFIG = "export { default } from '../../vitest/server.ts';\n";
function passing(name: string) {
  return `import { test } from 'vitest';\ntest('${name}', () => {});\n`;
}

function workspace(files: Record<string, string>) {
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
function run(cwd: string, project: string, ...options: string[]) {
  return spawnSync(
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
}
const results = z.object({
  testResults: z.array(
    z.object({ assertionResults: z.array(z.object({ title: z.string() })) }),
  ),
});
function casesOf(root: string) {
  return results
    .parse(JSON.parse(readFileSync(join(root, 'result.json'), 'utf8')))
    .testResults.flatMap(({ assertionResults }) => assertionResults)
    .map(({ title }) => title)
    .sort();
}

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
  const report = (name: string): unknown =>
    JSON.parse(readFileSync(join(root, 'coverage', name), 'utf8'));
  const files = z.record(z.string(), z.unknown());
  assert.deepEqual(
    Object.keys(files.parse(report('coverage-final.json'))).sort(),
    [join(root, 'src/a.ts'), join(root, 'src/forgotten.ts')],
  );
  const summary = z.object({
    total: z.object({ lines: z.object({ total: z.number() }) }),
  });
  assert.equal(
    summary.parse(report('coverage-summary.json')).total.lines.total,
    2,
  );
});

const FOCUSED = `import { test } from 'vitest';
test.only('focused', () => {});
test('fails', () => { throw new Error('skipped unseen'); });
`;

for (const [kind, file] of [
  ['unit', 'src/a.spec.ts'],
  ['integration', 'test/a.integration.ts'],
] as const) {
  test(`CFG-23 a focused ${kind} case fails the run outside CI`, () => {
    const root = workspace({ [file]: FOCUSED });
    const { status, stdout, stderr } = run(root, kind);
    assert.equal(status, 1, stdout + stderr);
  });
}

test('CFG-23 the unit test command refuses a focused case whatever the configuration', () => {
  const root = workspace({
    'src/a.spec.ts': FOCUSED,
    'vitest.config.ts':
      "export default { test: { include: ['src/*.spec.ts'] } };\n",
  });
  const command = fileURLToPath(
    new URL('../../bin/unit-test-vitest.ts', import.meta.url),
  );
  const { status, stdout, stderr } = spawnSync(
    'timeout',
    ['--signal=KILL', '30', process.execPath, command],
    { cwd: root, env: workstation, encoding: 'utf8' },
  );
  assert.equal(status, 1, stdout + stderr);
});

test('CFG-44 a case that replaced the clock leaves the real one to the next case', () => {
  const root = workspace({
    'src/a.spec.ts': `import { expect, test, vi } from 'vitest';
test('replaces the clock', () => { vi.useFakeTimers({ now: 0 }); });
test('has the real clock', () => { expect(vi.isFakeTimers()).toBe(false); });
`,
  });
  const { status, stdout, stderr } = run(root, 'unit');
  assert.equal(status, 0, stdout + stderr);
});

test('CFG-46 a file named to serverWithOwnProcess runs in that project alone', () => {
  const root = workspace({
    'vitest.config.ts':
      "import { serverWithOwnProcess } from '../../vitest/server.ts';\nexport default serverWithOwnProcess(['src/own.spec.ts']);\n",
    'src/own.spec.ts': passing('own'),
    'src/other.spec.ts': passing('other'),
    'test/a.integration.ts': passing('integration'),
  });

  const projects = {
    'unit-own-process': 'own',
    unit: 'other',
    integration: 'integration',
  };
  for (const [project, title] of Object.entries(projects)) {
    const { status, stdout, stderr } = run(root, project);
    assert.equal(status, 0, stdout + stderr);
    assert.deepEqual(casesOf(root), [title]);
  }
});
