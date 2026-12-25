// Specification tests of the unit test limit (CFG-12 to CFG-16): throwaway test files run by the real
// runners, `node --test` and Vitest, through the two commands.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const command = fileURLToPath(
  new URL('../../bin/unit-test.ts', import.meta.url),
);
const vitest = fileURLToPath(
  new URL('../../bin/unit-test-vitest.ts', import.meta.url),
);
// Inside the package, so that a Vitest fixture resolves `vitest`.
const parent = fileURLToPath(new URL('../../build/', import.meta.url));
mkdirSync(parent, { recursive: true });
const roots: string[] = [];
after(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const NODE = `import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
`;
const VITEST = `import { afterAll as after, afterEach, beforeAll as before, beforeEach, describe, test, vi } from 'vitest';
import { setTimeout as wait } from 'node:timers/promises';
`;
const BLOCK =
  'const block = (ms) => { const end = Date.now() + ms; while (Date.now() < end); };\n';

function files(contents: Record<string, string>) {
  const root = mkdtempSync(join(parent, 'unit-test-'));
  roots.push(root);
  for (const [name, text] of Object.entries(contents)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}
// The runner's own variables would make a nested \`node --test\` report to this one.
const { NODE_TEST_CONTEXT: _, ...env } = process.env;
// Only the case about CI runs as in CI.
Reflect.deleteProperty(env, 'CI');
// The cases read the output as text. Vitest colours it in CI, though not in a coding agent's shell,
// and node ignores NO_COLOR beside FORCE_COLOR.
Reflect.deleteProperty(env, 'FORCE_COLOR');
env.NO_COLOR = '1';
// `timeout` ends the whole process group: a runner that is only killed itself leaves its files running.
function spawnNode(
  cwd: string,
  args: string[],
  added: Record<string, string> = {},
) {
  return spawnSync(
    'timeout',
    ['--signal=KILL', '30', process.execPath, ...args],
    { cwd, env: { ...env, ...added }, encoding: 'utf8' },
  );
}
function runNode(body: string, ...options: string[]) {
  return spawnNode(files({ 'a.test.mjs': NODE + BLOCK + body }), [
    command,
    ...options,
    'a.test.mjs',
  ]);
}
const CONFIG = "export default { test: { include: ['*.test.mjs'] } };\n";
const PROJECTS =
  "export default { test: { projects: [{ test: { include: ['*.test.mjs'] } }] } };\n";
function runVitest(body: string, config = CONFIG, ...options: string[]) {
  return spawnNode(
    files({
      'a.test.mjs': VITEST + BLOCK + body,
      'vitest.config.mjs': config,
    }),
    [vitest, ...options],
  );
}
type Run = ReturnType<typeof spawnNode>;
function refused(run: Run, ...named: string[]) {
  assert.equal(run.status, 1, run.stdout + run.stderr);
  for (const name of named) {
    const line = new RegExp(`a\\.test\\.mjs > ${name}: (\\d+) ms`);
    assert.match(run.stderr, line);
    assert.ok(Number(line.exec(run.stderr)?.at(-1)) >= 500);
  }
}
function accepted(run: Run) {
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.doesNotMatch(run.stderr, /over the 500 ms/iu);
}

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

test('CFG-12 CFG-29 a case over the limit fails the run and is named with its time, blocking, waiting or in its hooks', () => {
  const run = runNode(SLOW);
  refused(run, 'blocks', 'waits', 'slow around');
  assert.doesNotMatch(run.stderr, /quick/);
});

test('CFG-12 a slow import and a file of many quick cases are within the limit', () => {
  accepted(runNode(QUICK));
});

test('CFG-28 what a file spends outside its cases, in hooks or on timers left running, is held to the limit', () => {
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
    // The limit of the case around a subtest can end both, and then only that case is named.
    '(subtest|has subtests)',
  );
  refused(
    runNode("before(() => wait(600), { timeout: 5000 }); test('x', () => {});"),
    // node counts a waiting file hook in the case it delays.
    `(${OUTSIDE}|x)`,
  );
});

test('CFG-31 a file whose case leaves a handle open is ended and fails the run', () => {
  const run = runNode("test('ends', () => { setInterval(() => {}, 1000); });");
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout + run.stderr, /left a timer or handle open/u);
});

test('CFG-14 CFG-32 CFG-33 output, options and exit status are those of node --test', () => {
  const passing = runNode("test('quick', () => {});");
  accepted(passing);
  assert.match(passing.stdout, /✔ quick/);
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
  ]) {
    refused(runVitest(body, config), 'raised', 'raised by its file', OUTSIDE);
  }
});

test('CFG-34 a Vitest case that waits is stopped at the limit', () => {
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

test('CFG-35 no Vitest case is tried again, whatever the configuration says', () => {
  const run = runVitest(
    `let tries = 0;
     test('flaky', () => { if (++tries < 2) throw new Error('first'); });`,
    "export default { test: { include: ['*.test.mjs'], retry: 2 } };",
  );
  assert.equal(run.status, 1, run.stdout + run.stderr);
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
  "spawn(process.execPath, ['-e', ''])": 'start a process (spawn)',
  "execFileSync(process.execPath, ['-e', ''])":
    'start a process (execFileSync)',
  "fs.mkdtempSync('made-')": 'make a temporary folder (mkdtempSync)',
  "fs.promises.mkdtemp('made-')": 'make a temporary folder (mkdtemp)',
};
const IMPORTS = `import { execFileSync, spawn } from 'node:child_process';
import { createSocket } from 'node:dgram';
import fs from 'node:fs';
import { connect, createServer } from 'node:net';
`;

for (const [runner, run] of [
  ['node:test', runNode],
  ['Vitest', runVitest],
  // A project does not take the options of the command line that start its processes.
  ['Vitest with projects', (body: string) => runVitest(body, PROJECTS)],
] as const) {
  test(`CFG-16 CFG-37 under ${runner} every effect outside the process is refused, and named even when caught`, () => {
    const cases = Object.keys(EFFECTS).map(
      (effect, at) => `test('effect ${String(at)}', async () => {
  let refusal;
  try { await (${effect}); } catch (error) { refusal = error.cause ?? error; }
  if (!refusal?.message.startsWith('A unit test must not')) throw new Error('not refused');
});`,
    );
    const { status, stdout, stderr } = run(IMPORTS + cases.join('\n'));
    const output = stdout + stderr;
    assert.equal(status, 1, output);
    assert.doesNotMatch(output, /Error: not refused/u);
    for (const operation of new Set(Object.values(EFFECTS))) {
      assert.ok(
        output.includes(`A unit test must not ${operation}`),
        `${operation}\n${output}`,
      );
    }
  });

  test(`CFG-38 under ${runner} a stub in place of the effect, and reading a file, are accepted`, () => {
    const stub =
      runner !== 'node:test'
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

/** Shows how many files its process has run and how often it loaded the installed package. */
const NEIGHBOR = `import { metrics, trace } from '@opentelemetry/api';
import { expect, test, vi } from 'vitest';
import 'counted';
import { state } from './state.mjs';
test('starts clean', () => {
  expect(state.changed).toBe(false);
  expect(trace.getTracer('any').startSpan('any').isRecording()).toBe(false);
  expect(metrics.getMeter('any')).not.toBe('left');
  expect([globalThis.confirm, process.env.CFG_45]).toEqual([undefined, undefined]);
  expect(vi.isFakeTimers()).toBe(false);
  state.changed = true;
  trace.setGlobalTracerProvider({ getTracer: () => ({ startSpan: () => ({ isRecording: () => true }) }) });
  metrics.setGlobalMeterProvider({ getMeter: () => 'left' });
  vi.stubGlobal('confirm', 'left');
  vi.stubEnv('CFG_45', 'left');
  vi.useFakeTimers();
  globalThis.files = (globalThis.files ?? 0) + 1;
  console.log('files', globalThis.files, 'loads', globalThis.loads);
});
`;
const REPLACED = `import { expect, test, vi } from 'vitest';
import { state } from './state.mjs';
vi.mock('./state.mjs', () => ({ state: 'replaced' }));
test('sees its own replacement', () => { expect(state).toBe('replaced'); });
`;
/** More files than the two workers, so that some follow another in one process. */
function runNeighbors(
  name: string,
  added?: Record<string, string>,
  project = ['--project=unit'],
) {
  return spawnNode(
    files({
      'node_modules/counted/package.json':
        '{ "name": "counted", "type": "module", "exports": "./index.js" }',
      'node_modules/counted/index.js':
        'globalThis.loads = (globalThis.loads ?? 0) + 1;\n',
      'state.mjs': 'export const state = { changed: false };\n',
      'a.test.mjs': NEIGHBOR,
      'b.test.mjs': REPLACED,
      'c.test.mjs': NEIGHBOR,
      'd.test.mjs': NEIGHBOR,
      'e.test.mjs': REPLACED,
      'f.test.mjs': NEIGHBOR,
      'vitest.config.mjs': `export default { test: { projects: [{ test: { name: '${name}', include: ['*.test.mjs'] } }] } };\n`,
    }),
    [vitest, ...project],
    added,
  );
}

test('CFG-45 the files of a worker load a package once, and their own modules anew', () => {
  const run = runNeighbors('unit');

  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /files [2-4] loads 1/);
  assert.doesNotMatch(run.stdout, /loads [2-9]/);
});

test('CFG-46 each file of the project unit-own-process has a process of its own', () => {
  for (const project of [['--project=unit'], ['--project', 'unit']]) {
    const run = runNeighbors('unit-own-process', {}, project);

    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.deepEqual(
      run.stdout.match(/files \d+/g),
      Array.from({ length: 4 }, () => 'files 1'),
    );
  }
});

test('CFG-47 in CI the files run in a random order whose seed is printed', () => {
  assert.match(
    runNeighbors('unit', { CI: 'true' }).stdout,
    /tests with seed "\d+"/,
  );
  assert.doesNotMatch(runNeighbors('unit').stdout, /with seed/);
});

test('CFG-48 files of one environment follow each other, so a worker is not replaced for each file', () => {
  const file = (environment: string) =>
    `// @vitest-environment ${environment}
import { test } from 'vitest';
test('runs', () => { console.log('process', process.pid); });
`;
  const contents: Record<string, string> = {
    'node_modules/vitest-environment-other/package.json':
      '{ "name": "vitest-environment-other", "type": "module", "exports": "./index.js" }',
    'node_modules/vitest-environment-other/index.js':
      "export default { name: 'other', viteEnvironment: 'ssr', setup: () => ({ teardown: () => {} }) };\n",
    'vitest.config.mjs': CONFIG,
  };
  for (const name of 'abcdefghijkl') {
    contents[`${name}.test.mjs`] = file(
      'acegik'.includes(name) ? 'node ' : 'other',
    );
  }

  for (const added of [{}, { CI: 'true' }]) {
    const run = spawnNode(files(contents), [vitest], added);

    assert.equal(run.status, 0, run.stdout + run.stderr);
    const processes = run.stdout.match(/process \d+/g) ?? [];
    assert.equal(processes.length, 12);
    // At most the two workers for each of the two environments.
    assert.ok(new Set(processes).size <= 4, run.stdout);
  }
});
