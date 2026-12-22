// Specification tests of the unit test limit (CFG-12 to CFG-16): throwaway test files run by the real
// runners, `node --test` through the command and Vitest under the shared settings.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const command = fileURLToPath(
  new URL('../../bin/unit-test.mjs', import.meta.url),
);
const vitest = join(
  dirname(fileURLToPath(import.meta.resolve('vitest/package.json'))),
  'vitest.mjs',
);
// Inside the package, so that a Vitest fixture resolves `vitest` and `@offscreen/config/vitest`.
const parent = fileURLToPath(new URL('../../build/', import.meta.url));
mkdirSync(parent, { recursive: true });
const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const NODE = `import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
`;
const VITEST = `import { afterAll as after, afterEach, beforeAll as before, beforeEach, describe, test, vi } from 'vitest';
import { setTimeout as wait } from 'node:timers/promises';
`;
const BLOCK =
  'const block = (ms) => { const end = Date.now() + ms; while (Date.now() < end); };\n';

function files(contents) {
  const root = mkdtempSync(join(parent, 'unit-test-'));
  roots.push(root);
  for (const [name, text] of Object.entries(contents))
    writeFileSync(join(root, name), text);
  return root;
}
// The runner's own variables would make a nested \`node --test\` report to this one.
const { NODE_TEST_CONTEXT: _, ...env } = process.env;
const spawnNode = (cwd, args) =>
  spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8' });
const runNode = (body, ...options) =>
  spawnNode(files({ 'a.test.mjs': NODE + BLOCK + body }), [
    command,
    ...options,
    'a.test.mjs',
  ]);
const CONFIG = `import { unitTests } from '@offscreen/config/vitest';
export default { test: { ...unitTests, include: ['*.test.mjs'] } };
`;
const runVitest = (body, config = CONFIG, ...options) =>
  spawnNode(
    files({
      'a.test.mjs': VITEST + BLOCK + body,
      'vitest.config.mjs': config,
    }),
    [vitest, 'run', ...options],
  );
const refused = (run, ...named) => {
  assert.equal(run.status, 1, run.stdout + run.stderr);
  for (const name of named) {
    const line = new RegExp(`a\\.test\\.mjs > ${name}: (\\d+) ms`);
    assert.match(run.stderr, line);
    assert.ok(Number(line.exec(run.stderr).at(-1)) >= 500);
  }
};
const accepted = (run) => {
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.doesNotMatch(run.stderr, /over the 500 ms/iu);
};

// Every case that is too slow, whatever it does and whatever it sets, with cases that are not.
const SLOW = `
test('blocks', () => block(600));
test('waits', () => wait(600));
describe('hooks', () => {
  beforeEach(() => block(300));
  afterEach(() => block(300));
  test('slow around', () => {});
});
test('quick', () => {});
`;
// Many quick cases, a slow import and hooks within the limit.
const QUICK = `
block(600);
before(() => block(100));
describe('many', () => {
  for (const name of ['a', 'b', 'c', 'd']) test(name, () => wait(200));
});
`;
const FILE_HOOKS = `
describe('suite', () => { before(() => block(600)); test('in suite', () => {}); });
`;

const OUTSIDE = 'outside its cases';

test('CFG-12 a case over the limit fails the run and is named with its time, blocking, waiting or in its hooks', () => {
  const run = runNode(SLOW);
  refused(run, 'blocks', 'waits', 'slow around');
  assert.doesNotMatch(run.stderr, /quick/);
});

test('CFG-12 a slow import and a file of many quick cases are within the limit', () => {
  accepted(runNode(QUICK));
});

test('CFG-12 what a file spends outside its cases, in hooks or on timers left running, is held to the limit', () => {
  refused(runNode(FILE_HOOKS), OUTSIDE);
  refused(runNode("before(() => block(600)); test('x', () => {});"), OUTSIDE);
  refused(
    runNode("test('leaves a timer', () => { setTimeout(() => {}, 700); });"),
    OUTSIDE,
  );
});

test('CFG-13 neither a case, a hook, a subtest nor the command line raises the limit', () => {
  refused(
    runNode(
      `test('raised', { timeout: 5000 }, () => wait(600));
       test('has subtests', async (t) => { await t.test('subtest', { timeout: 5000 }, () => wait(600)); });`,
      '--test-timeout=5000',
    ),
    'raised',
    'subtest',
  );
  refused(
    runNode("before(() => wait(600), { timeout: 5000 }); test('x', () => {});"),
    // node counts a waiting file hook in the case it delays.
    `(${OUTSIDE}|x)`,
  );
});

test('CFG-14 output, options and exit status are those of node --test', () => {
  const passing = runNode("test('quick', () => {});");
  accepted(passing);
  assert.match(passing.stdout, /✔ quick/);
  const tap = runNode("test('quick', () => {});", '--test-reporter=tap');
  accepted(tap);
  assert.match(tap.stdout, /^ok 1 - quick/mu);
  assert.doesNotMatch(tap.stdout, /✔/);
  const failing = runNode("test('broken', () => { throw new Error('no'); });");
  assert.equal(failing.status, 1);
  assert.match(failing.stdout, /✖ broken/);
  const selected = runNode(SLOW, '--test-name-pattern=quick');
  accepted(selected);
});

test('CFG-12 CFG-15 Vitest refuses the same cases', () => {
  const run = runVitest(SLOW);
  refused(run, 'blocks', 'waits', 'hooks > slow around');
  assert.doesNotMatch(run.stderr, /quick: /);
  accepted(runVitest(QUICK));
  refused(runVitest(FILE_HOOKS), OUTSIDE);
});

test('CFG-13 a Vitest case, hook, file or option does not raise the limit', () => {
  refused(
    runVitest(
      `vi.setConfig({ testTimeout: 5000 });
       before(() => wait(600), 5000);
       test('raised', { timeout: 5000 }, () => wait(600));
       test('raised by its file', () => wait(600));`,
      CONFIG,
      '--testTimeout=5000',
    ),
    'raised',
    'raised by its file',
    OUTSIDE,
  );
});

test('CFG-15 a Vitest case that waits is stopped at the limit and is not retried', () => {
  const run = runVitest(
    "test('waits', () => { console.log('attempt'); return wait(60_000); });",
    CONFIG,
    // Vitest passes a worker's console on in batches, and can end before the last one.
    '--disableConsoleIntercept',
  );
  refused(run, 'waits');
  assert.equal(run.stdout.match(/^attempt$/gmu)?.length, 1);
});

test('CFG-16 a network, process or file system effect fails the case and is named', () => {
  const run = runNode(`
import { execFileSync, spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { connect, createServer } from 'node:net';
test('listens', () => { createServer().listen(0).unref(); });
test('connects', () => { connect(9, '127.0.0.1').on('error', () => {}); });
test('fetches', async () => {
  await fetch('http://127.0.0.1:9').catch((error) => { throw error.cause ?? error; });
});
test('sends', () => { createSocket('udp4').unref().send('x', 9, '127.0.0.1'); });
test('spawns', () => { spawn(process.execPath, ['-e', '']); });
test('runs', () => { execFileSync(process.execPath, ['-e', '']); });
test('writes', () => { writeFileSync('written', 'x'); });
test('creates', () => mkdtemp('made-'));
`);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  for (const operation of [
    'listen on a port (listen)',
    'open a connection (connect)',
    'open a socket (send)',
    'start a process (spawn)',
    'start a process (execFileSync)',
    'write a file (writeFileSync)',
    'write a file (mkdtemp)',
  ])
    assert.ok(run.stdout.includes(`must not ${operation}`), operation);
  assert.doesNotMatch(run.stdout, /✔/u);
});

test('CFG-16 a stub in place of the effect, and reading a file, are accepted', () => {
  accepted(
    runNode(`
import childProcess from 'node:child_process';
import { readFileSync } from 'node:fs';
test('stubbed', (t) => {
  t.mock.method(childProcess, 'execFileSync', () => 'stub');
  childProcess.execFileSync('anything');
  readFileSync('a.test.mjs');
});
`),
  );
});
