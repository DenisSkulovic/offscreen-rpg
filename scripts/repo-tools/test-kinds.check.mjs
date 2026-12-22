// Static check of docs/system/engineering-environment.md, invariants "The three kinds of test are
// never mixed" and "Unit tests are instant". It reads manifests, test configurations, workflows and
// file names; it runs no test. Run: node --test scripts/repo-tools/test-kinds.check.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { MISNAMED, ROOT_FILES, sourceOf } from './run-tests.mjs';

const KINDS = ['test:unit', 'test:integration', 'test:e2e'];
const UNIT_COMMAND = 'node node_modules/@offscreen/config/bin/unit-test.mjs';
const SUFFIX = /\.(test|integration|e2e|spec)\.[cm]?[jt]sx?$/u;
const DEFINES_TESTS = /^\s*(?:test|it|describe)(?:\.\w+)*\(/mu;
const TEST_LIBRARY = /from '(?:node:test|vitest|@playwright\/test)'/u;

// Tracked files and new ones, so the check sees a test before it is committed.
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
)
  .split('\n')
  // Throwaway prototypes are checked by nothing ("Every file is checked").
  .filter((file) => file && existsSync(file) && !file.includes('/prototypes/'));
const read = (file) => readFileSync(file, 'utf8');

/** The command that runs a file with this name, or undefined when the name claims no kind. */
function kindOf(file) {
  if (MISNAMED.includes(file)) return 'test:integration';
  const suffix = SUFFIX.exec(file)?.[1];
  if (suffix === 'test') return 'test:unit';
  if (suffix === 'integration') return 'test:integration';
  if (suffix === 'e2e') return 'test:e2e';
  if (suffix === 'spec' && /(^|\/)e2e\//u.test(file)) return 'test:e2e';
  return undefined;
}

const units = files
  .filter(
    (file) => path.basename(file) === 'package.json' && file.includes('/'),
  )
  .map((file) => ({
    unit: path.dirname(file),
    scripts: JSON.parse(read(file)).scripts ?? {},
  }));
const rootScripts = JSON.parse(read('package.json')).scripts;
const unitOf = (file) =>
  units
    .filter(({ unit }) => file.startsWith(`${unit}/`))
    .sort((a, b) => b.unit.length - a.unit.length)[0]?.unit;

/** File patterns of a script, as source paths: a compiled test in build/ is its source file. */
function scriptPatterns(unit, script) {
  return script
    .split(/[\s'"]+/u)
    .filter((word) => /\.[cm]?[jt]sx?$/u.test(word) && !word.startsWith('-'))
    .map((word) => path.join(unit, sourceOf(word)));
}

/** The patterns of the runner configuration a script uses (Vitest or Playwright). */
function configPatterns(unit, script, kind) {
  const named = /playwright test -c (\S+)/u.exec(script)?.[1];
  const config = script.includes('playwright test')
    ? path.join(unit, named ?? 'playwright.config.ts')
    : script.includes('vitest run') && path.join(unit, 'vitest.config.ts');
  if (!config) return [];
  const source = read(config);
  const base = /testDir: '([^']+)'/u.exec(source)?.[1];
  const dir = base ? path.join(path.dirname(config), base) : unit;
  const patterns = [
    ...source.matchAll(/'([^'\n]*\*[^'\n]*\.\{?[jt]sx?[^'\n]*)'/gu),
  ].map(([, pattern]) => path.join(dir, pattern));
  // Projects chosen by name share one configuration; elsewhere every pattern belongs to the script.
  return script.includes('--project')
    ? patterns.filter((pattern) => kindOf(sample(pattern)) === kind)
    : patterns;
}
const sample = (pattern) =>
  pattern
    .replaceAll('**/', '')
    .replaceAll('*', 'x')
    .replace(/\{([^,}]+)[^}]*\}/gu, '$1');

function patternsOf(unit, scripts, kind) {
  if (unit === '.') return ROOT_FILES[kind];
  const script = scripts[kind];
  if (!script) return [];
  return [
    ...scriptPatterns(unit, script),
    ...configPatterns(unit, script, kind),
  ];
}
const testFiles = files.filter((file) => SUFFIX.test(file));
const reached = (patterns) =>
  testFiles.filter((file) =>
    patterns.some((pattern) => path.matchesGlob(file, pattern)),
  );

test('no script is named test-something but the three', () => {
  const offending = [{ unit: '.', scripts: rootScripts }, ...units].flatMap(
    ({ unit, scripts }) =>
      Object.keys(scripts)
        .filter((name) => /^(?:pre|post)?test/u.test(name))
        .filter((name) => !KINDS.includes(name))
        .map((name) => `${unit}: ${name}`),
  );
  assert.deepEqual(offending, []);
  assert.deepEqual(
    KINDS.filter((kind) => !rootScripts[kind]),
    [],
  );
});

test('no turbo task is named test-something but the three', () => {
  const names = Object.keys(JSON.parse(read('turbo.json')).tasks)
    .map((name) => name.split('#').at(-1))
    .filter((name) => name.startsWith('test'));
  assert.deepEqual(
    [...new Set(names)].filter((name) => !KINDS.includes(name)),
    [],
  );
});

test('every file that defines tests is named after its kind', () => {
  const offending = files.filter(
    (file) =>
      /\.[cm]?[jt]sx?$/u.test(file) &&
      !file.includes('/fixtures/') &&
      !file.includes('.check.') &&
      kindOf(file) === undefined &&
      TEST_LIBRARY.test(read(file)) &&
      DEFINES_TESTS.test(read(file)),
  );
  assert.deepEqual(offending, []);
});

test('each test script runs files of its own kind only', () => {
  const offending = [{ unit: '.', scripts: rootScripts }, ...units].flatMap(
    ({ unit, scripts }) =>
      KINDS.flatMap((kind) =>
        reached(patternsOf(unit, scripts, kind))
          .filter((file) => kind !== 'test:unit' || !MISNAMED.includes(file))
          .filter((file) => kindOf(file) !== kind)
          .map((file) => `${unit} ${kind}: ${file}`),
      ),
  );
  assert.deepEqual(offending, []);
});

test('no other script runs a test file', () => {
  const offending = [{ unit: '.', scripts: rootScripts }, ...units].flatMap(
    ({ unit, scripts }) =>
      Object.entries(scripts)
        .filter(([name]) => !KINDS.includes(name))
        .flatMap(([name, script]) =>
          reached(scriptPatterns(unit, script)).map(
            (file) => `${unit} ${name}: ${file}`,
          ),
        ),
  );
  assert.deepEqual(offending, []);
});

test('every test file is run by the script of its kind in its unit', () => {
  const run = new Set(
    [{ unit: '.', scripts: rootScripts }, ...units].flatMap(
      ({ unit, scripts }) =>
        KINDS.flatMap((kind) =>
          reached(patternsOf(unit, scripts, kind)).map(
            (file) => `${kind} ${file}`,
          ),
        ),
    ),
  );
  assert.ok(testFiles.length > 300, `found ${testFiles.length} test files`);
  assert.deepEqual(
    testFiles
      .filter((file) => !run.has(`${kindOf(file)} ${file}`))
      .map((file) => `${unitOf(file) ?? 'root'}: ${file}`),
    [],
  );
});

for (const { unit, scripts } of units.filter((u) => u.scripts['test:unit'])) {
  test(`the unit tests of ${unit} run under the limit`, () => {
    const run = scripts['test:unit'];
    assert.doesNotMatch(run, /node --test/u);
    if (run.includes('vitest'))
      assert.match(
        read(path.join(unit, 'vitest.config.ts')),
        /\.\.\.unitTests/u,
      );
    else if (unit !== 'packages/foundation/config')
      assert.ok(run.includes(UNIT_COMMAND), run);
  });
}

/** The kinds a shell text runs; `pnpm check` stands for its own script. */
function kindsRun(text) {
  const expanded = text.replaceAll(
    /pnpm (?:-s )?check(?=\s|$)/gu,
    rootScripts.check,
  );
  return KINDS.filter((kind) =>
    new RegExp(`${kind}(?![\\w:-])`, 'u').test(expanded),
  );
}
// A test runner called directly escapes the three commands.
const DIRECT =
  /node --test(?! \S*\.check\.)|unit-test\.mjs|(?:vitest|playwright test)\b/u;

test('admission and pnpm check run unit tests and no other kind', () => {
  for (const text of [rootScripts.check, read('.githooks/pre-push')]) {
    assert.deepEqual(kindsRun(text), ['test:unit']);
    assert.doesNotMatch(text, DIRECT);
  }
});

const jobs = files
  .filter((file) => file.startsWith('.github/workflows/'))
  .flatMap((file) =>
    Object.entries(parse(read(file)).jobs).map(([id, job]) => ({
      name: `${path.basename(file)} ${id}`,
      title: job.name ?? id,
      runs: (job.steps ?? []).map((step) => step.run ?? '').join('\n'),
    })),
  );

test('a CI job runs at most one kind of test, through its command', () => {
  assert.deepEqual(
    jobs
      .filter(({ runs }) => kindsRun(runs).length > 1 || DIRECT.test(runs))
      .map(
        ({ name, runs }) =>
          `${name}: ${kindsRun(runs).join(', ') || 'direct runner'}`,
      ),
    [],
  );
});

test('CI runs each kind in the job named after it', () => {
  const titles = {
    'test:unit': 'Unit tests',
    'test:integration': 'Integration tests',
    'test:e2e': 'End-to-end tests',
  };
  for (const { name, title, runs } of jobs)
    for (const kind of kindsRun(runs))
      assert.ok(
        title.startsWith(titles[kind]),
        `${name} "${title}" runs ${kind}`,
      );
  assert.ok(jobs.some(({ title }) => title.startsWith('Static checks')));
  for (const kind of ['test:unit', 'test:integration'])
    assert.ok(
      jobs.some(({ runs }) => kindsRun(runs).includes(kind)),
      `no CI job runs ${kind}`,
    );
});
