// Specification tests of the unit test limit (CFG-12 to CFG-16): throwaway test files run by the real
// runners, `node --test` and Vitest, through the two commands.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const command = fileURLToPath(
  new URL('../../bin/unit-test.mjs', import.meta.url),
);
const vitest = fileURLToPath(
  new URL('../../bin/unit-test-vitest.mjs', import.meta.url),
);
// Inside the package, so that a Vitest fixture resolves `vitest`.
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
  spawnSync(process.execPath, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 20_000,
    killSignal: 'SIGKILL',
  });
const runNode = (body, ...options) =>
  spawnNode(files({ 'a.test.mjs': NODE + BLOCK + body }), [
    command,
    ...options,
    'a.test.mjs',
  ]);
const CONFIG = "export default { test: { include: ['*.test.mjs'] } };\n";
const runVitest = (body, config = CONFIG, ...options) =>
  spawnNode(
    files({
      'a.test.mjs': VITEST + BLOCK + body,
      'vitest.config.mjs': config,
    }),
    [vitest, ...options],
  );
const refused = (run, ...named) => {
  assert.equal(run.status, 1, run.stdout + run.stderr);
  for (const name of named) {
    const line = new RegExp(`a\\.test\\.mjs > ${name}: (\\d+) ms`);
    assert.match(run.stderr, line);
    assert.ok(Number(line.exec(run.stderr).at(-1)) >= 500);
  }
};
const refusedOption = (run, option) => {
  assert.equal(run.status, 1, option);
  assert.ok(run.stderr.includes(`refuses ${option.split(' ').at(-1)}`), option);
  assert.doesNotMatch(run.stdout, /quick/u);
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

test('CFG-13 neither a case, a hook nor a subtest raises the limit', () => {
  refused(
    runNode(
      `test('raised', { timeout: 5000 }, () => wait(600));
       test('has subtests', async (t) => { await t.test('subtest', { timeout: 5000 }, () => wait(600)); });`,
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

test('CFG-13 an option the commands do not name is refused before anything runs', () => {
  const quick = "test('quick', () => {});";
  for (const option of [
    '--test-timeout=5000',
    '--test-isolation=none',
    '--test-concurrency=8',
    '--import=./other.mjs',
  ])
    refusedOption(runNode(quick, option), option);
  for (const option of [
    '--testTimeout=5000',
    '--reporter=default',
    '--retry=2',
    '--config=other.config.mjs',
    '--coverage.enabled --pool=threads',
  ])
    refusedOption(runVitest(quick, CONFIG, ...option.split(' ')), option);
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

test('CFG-13 neither a Vitest case, hook, file nor configuration raises the limit', () => {
  const body = `vi.setConfig({ testTimeout: 5000 });
    before(() => wait(600), 5000);
    test('raised', { timeout: 5000 }, () => wait(600));
    test('raised by its file', () => wait(600));`;
  const settings = `include: ['*.test.mjs'], testTimeout: 5000, hookTimeout: 5000, retry: 2,
    maxWorkers: 8, reporters: ['dot']`;
  for (const config of [
    `export default { test: { ${settings} } };`,
    `export default { test: { projects: [{ test: { name: 'unit', ${settings} } }] } };`,
  ])
    refused(runVitest(body, config), 'raised', 'raised by its file', OUTSIDE);
});

test('CFG-15 a Vitest case that waits is stopped at the limit', () => {
  const started = Date.now();
  refused(
    runVitest(
      "test('waits', () => wait(60_000));",
      "export default { test: { include: ['*.test.mjs'], testTimeout: 60_000 } };",
    ),
    'waits',
  );
  assert.ok(Date.now() - started < 30_000);
});

test('CFG-15 a Vitest case that passed only when tried again fails the run', () => {
  const run = runVitest(
    `let tries = 0;
     test('flaky', { retry: 2 }, () => { if (++tries < 2) throw new Error('first'); });`,
  );
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stderr, /a\.test\.mjs > flaky: passed only on another try/u);
});

test('CFG-16 Vitest writes its coverage under the guard', () => {
  accepted(
    runVitest(
      "test('quick', () => {});",
      CONFIG,
      '--coverage.enabled',
      '--coverage.reporter=json-summary',
    ),
  );
});

/** One case for each effect a unit test may not have, with the operation the refusal names. */
const EFFECTS = {
  'createServer().listen(0).unref()': 'listen on a port (listen)',
  "connect(9, '127.0.0.1')": 'open a connection (connect)',
  "fetch('http://127.0.0.1:4599')": 'open a connection (connect)',
  "createSocket('udp4').unref().send('x', 9, '127.0.0.1')":
    'open a socket (send)',
  "dns.lookup('localhost', () => {})": 'look up a name (lookup)',
  "dns.promises.resolve4('localhost')": 'look up a name (resolve4)',
  'new dns.Resolver().resolve("localhost", () => {})':
    'look up a name (resolve)',
  "spawn(process.execPath, ['-e', ''])": 'start a process (spawn)',
  "execFileSync(process.execPath, ['-e', ''])":
    'start a process (execFileSync)',
  "new Worker('', { eval: true })": 'start a thread from text (Worker)',
  "fs.writeFileSync('written', 'x')": 'write a file (writeFileSync)',
  "fs.promises.mkdtemp('made-')": 'write a file (mkdtemp)',
  "fs.utimesSync('a.test.mjs', 1, 1)": 'write a file (utimesSync)',
  "fs.openSync('opened', 'w')": 'write a file (openSync)',
  "fs.openSync('opened', fs.constants.O_WRONLY | fs.constants.O_CREAT)":
    'write a file (openSync)',
  "fs.open('opened', 'r+', () => {})": 'write a file (open)',
  "fs.promises.open('opened', 'a')": 'write a file (open)',
};
const IMPORTS = `import { execFileSync, spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import dns from 'node:dns';
import fs from 'node:fs';
import { connect, createServer } from 'node:net';
import { Worker } from 'node:worker_threads';
`;

for (const [runner, run] of [
  ['node:test', runNode],
  ['Vitest', runVitest],
]) {
  test(`CFG-16 under ${runner} every effect outside the process is refused, and named even when caught`, () => {
    const cases = Object.keys(EFFECTS).map(
      (effect, at) => `test('effect ${at}', async () => {
  let refusal;
  try { await (${effect}); } catch (error) { refusal = error.cause ?? error; }
  if (!refusal?.message.startsWith('A unit test must not')) throw new Error('not refused');
});`,
    );
    const { status, stdout, stderr } = run(IMPORTS + cases.join('\n'));
    assert.equal(status, 1, stdout + stderr);
    assert.doesNotMatch(stdout + stderr, /Error: not refused/u);
    for (const operation of new Set(Object.values(EFFECTS)))
      assert.ok(
        stderr.includes(`a.test.mjs: must not ${operation}`),
        `${operation}\n${stderr}`,
      );
  });

  test(`CFG-16 under ${runner} an effect in a worker thread is refused, whatever the thread is started with`, () => {
    for (const options of ['{}', '{ env: {} }', '{ execArgv: [] }']) {
      const { status, stdout, stderr } = run(
        `${IMPORTS}test('threads', () => {
  const code = 'import net from "node:net"; try { net.createServer().listen(0); } catch {}';
  new Worker(new URL('data:text/javascript,' + encodeURIComponent(code)), ${options});
  return wait(200);
});`,
      );
      assert.equal(status, 1, stdout + stderr);
      assert.match(
        stderr,
        /a\.test\.mjs: must not listen on a port \(listen\)/u,
        options,
      );
    }
  });

  test(`CFG-16 under ${runner} an uncaught refusal fails its case`, () => {
    const { status, stdout, stderr } = run(
      `${IMPORTS}test('writes', () => fs.writeFileSync('written', 'x'));`,
    );
    assert.equal(status, 1);
    assert.match(
      stdout + stderr,
      /A unit test must not write a file \(writeFileSync\)/u,
    );
  });

  test(`CFG-16 under ${runner} a stub in place of the effect, and reading a file, are accepted`, () => {
    const stub =
      runner === 'Vitest'
        ? "vi.spyOn(childProcess, 'execFileSync').mockReturnValue('stub')"
        : "t.mock.method(childProcess, 'execFileSync', () => 'stub')";
    accepted(
      run(`import childProcess from 'node:child_process';
import fs from 'node:fs';
test('stubbed', async (t) => {
  ${stub};
  childProcess.execFileSync('anything');
  fs.readFileSync('a.test.mjs');
  fs.closeSync(fs.openSync('a.test.mjs'));
  await (await fs.promises.open('a.test.mjs', 'r')).close();
});`),
    );
  });
}
