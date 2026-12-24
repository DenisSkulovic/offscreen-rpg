// Specification tests of the end of a case (CFG-21, CFG-22): throwaway test files run by the real
// runners, `node --test` and Vitest.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
const roots: string[] = [];
after(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});
// The runner's own variables would make a nested `node --test` report to this one.
const { NODE_TEST_CONTEXT: _, ...env } = process.env;

const SHARED = "export { default } from '../../vitest/server.ts';\n";
const PLAIN = "export default { test: { include: ['src/*.spec.ts'] } };\n";
// A stub is compiled code that a runner does not transform, so it loads the function as Node does.
const STUB = `const { atCaseEnd } = require('@offscreen/config/case-end');
exports.failing = (name) => atCaseEnd(() => { throw new Error('missed ' + name); });
`;

function run(runner: string, body: string, config = SHARED) {
  const root = mkdtempSync(join(parent, 'case-end-'));
  roots.push(root);
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src/stub.cjs'), STUB);
  writeFileSync(join(root, 'vitest.config.ts'), config);
  const [names, args] =
    runner === 'vitest'
      ? [
          "import { beforeAll, beforeEach, describe, test } from 'vitest';",
          [vitest, 'run'],
        ]
      : [
          "import { before as beforeAll, beforeEach, describe, test } from 'node:test';",
          ['--test', '--test-reporter=tap', 'src/a.spec.ts'],
        ];
  writeFileSync(
    join(root, 'src/a.spec.ts'),
    `${names}
import { createRequire } from 'node:module';
const load = createRequire(import.meta.url);
const stub = load('./stub.cjs');
${body}`,
  );
  // `timeout` ends the whole process group, the workers included.
  const { status, stdout, stderr } = spawnSync(
    'timeout',
    ['--signal=KILL', '30', process.execPath, ...args],
    { cwd: root, env, encoding: 'utf8' },
  );
  return { status, out: stdout + stderr };
}

const WHERE = {
  'in a case': "test('one', () => { stub.failing('it'); });",
  'before each case':
    "beforeEach(() => { stub.failing('it'); });\ntest('one', () => {});",
  'while the file loads': "stub.failing('it');\ntest('one', () => {});",
};
for (const runner of ['node', 'vitest']) {
  for (const [where, body] of Object.entries(WHERE)) {
    test(`CFG-21 under ${runner}, a check registered ${where} fails the run with its error`, () => {
      const { status, out } = run(runner, body);
      assert.equal(status, 1, out);
      assert.match(out, /missed it/u);
    });
  }
}

for (const runner of ['node', 'vitest']) {
  test(`CFG-21 under ${runner}, a check runs once, after its own case and before the next`, () => {
    const { status, out } = run(
      runner,
      `const seen: string[] = [];
const { atCaseEnd } = load('@offscreen/config/case-end');
test('one', () => { atCaseEnd(() => { seen.push('end of one'); }); seen.push('one'); });
test('two', () => { if (seen.join() !== 'one,end of one') throw new Error(seen.join()); });
`,
    );
    assert.equal(status, 0, out);
  });
}

test('CFG-22 under Vitest, a check in a hook that runs once before the cases is refused', () => {
  const { status, out } = run(
    'vitest',
    "describe('all', () => { beforeAll(() => { stub.failing('it'); }); test('one', () => {}); });",
  );
  assert.equal(status, 1, out);
  assert.match(out, /atCaseEnd: .*beforeAll/u);
});

test('CFG-22 under Vitest without the shared configuration, a check is refused', () => {
  const { status, out } = run('vitest', WHERE['in a case'], PLAIN);
  assert.equal(status, 1, out);
  assert.match(out, /atCaseEnd: .*@offscreen\/config\/vitest\/server/u);
});
