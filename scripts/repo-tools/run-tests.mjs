// The root test commands: `pnpm test:unit`, `pnpm test:integration` and `pnpm test:e2e`
// (docs/system/engineering-environment.md, "The three kinds of test are never mixed").
//
//   pnpm test:unit                          every unit, and the files outside a unit's own script
//   pnpm test:unit root                     only those files: infra/, scripts/, work/test/ and .cursor/
//   pnpm test:unit @offscreen/usage         one package
//   pnpm test:unit apps/api/test/x.test.mjs one file, with its package built and without coverage
//   pnpm test:unit --filter=<turbo filter>  a Turborepo selection
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/** Integration tests still called .test: only the owner releases changes to that folder. */
export const MISNAMED = [
  'infra/environments/release/web-artifact-fixture.test.mjs',
  'infra/environments/release/web-e1-artifact-qualification.test.mjs',
];

const ALONE = 'infra/platform/observability/';

/** Test files the root commands run themselves, by kind. */
export const ROOT_FILES = {
  'test:unit': ['{infra,scripts,work/test,.cursor}/**/*.test.mjs'],
  'test:integration': [
    '{infra,scripts,work/test,.cursor}/**/*.integration.mjs',
    ...MISNAMED,
  ],
  'test:e2e': ['infra/**/*.e2e.mjs'],
};

/** The source file or pattern behind a word of a test script: a compiled test lives in build/. */
export const sourceOf = (word) =>
  word.startsWith('build/')
    ? word
        .replace(/^build\/(?:spec\/|cache-tests\/)?/u, '')
        .replace(/\.js$/u, '.ts')
    : word;

function run(command, args, cwd = '.') {
  const { status, error } = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, TURBO_PRINT_VERSION_DISABLED: '1' },
  });
  if (error) console.error(`run-tests: ${error.message}`);
  // The rest still runs, so one report shows every failure.
  if (status !== 0) process.exitCode = 1;
}

const turbo = (...args) =>
  run('pnpm', [
    '-s',
    'exec',
    'turbo',
    'run',
    ...args,
    '--output-logs=new-only',
  ]);

/** Nothing is tested over a build that failed. */
function build(...filters) {
  turbo('build', ...filters);
  if (process.exitCode) process.exit();
}

function runUnits(kind, filters) {
  // Database suites create server-wide roles, so on one server they run one after the other.
  const width = kind === 'test:unit' ? '4' : '1';
  if (kind !== 'test:unit') build(...filters);
  turbo(
    kind,
    ...filters,
    `--concurrency=${width}`,
    '--continue=dependencies-successful',
  );
}

function runRootFiles(kind) {
  const files = globSync(ROOT_FILES[kind]).filter(
    (file) =>
      !file.includes('node_modules') &&
      (kind !== 'test:unit' || !MISNAMED.includes(file)),
  );
  if (kind === 'test:unit') {
    run('node', ['packages/foundation/config/bin/unit-test.mjs', ...files]);
    return;
  }
  // The Admin journey starts Web from source, so it needs only the packages below Web.
  build('--filter=@offscreen/api', '--filter=@offscreen/web^...');
  // The observability files edit checked-in values in place and start containers: one at a time.
  const alone = files.filter((file) => file.startsWith(ALONE));
  const together = files.filter((file) => !file.startsWith(ALONE));
  for (const [group, width] of [
    [together, 4],
    [alone, 1],
  ])
    if (group.length > 0)
      run('node', [
        '--test',
        `--test-concurrency=${width}`,
        '--test-force-exit',
        ...group,
      ]);
}

function packageOf(file) {
  let dir = path.dirname(file);
  while (dir !== '.' && !existsSync(path.join(dir, 'package.json')))
    dir = path.dirname(dir);
  return dir;
}

const NODE_FILES = /[^\s'"]*\.(?:test|integration)\.[jtm]+s/gu;
const RUNNER =
  /node --test|unit-test(?:-vitest)?\.mjs|vitest run|playwright test| --test /u;

/** A runner that finds its files itself and takes one to run alone. */
const FINDS_FILES = /unit-test-vitest\.mjs|vitest run|playwright test/u;

/** One command of a test script, narrowed to a file, without coverage; undefined if it runs others. */
function narrowCommand(command, file) {
  if (!RUNNER.test(command)) return command;
  if (FINDS_FILES.test(command))
    return `${command.replace(/ --coverage\S*/gu, '')} ${file}`;
  const words = command.match(NODE_FILES) ?? [];
  const word = words.find((each) => path.matchesGlob(file, sourceOf(each)));
  if (!word) return undefined;
  const [prefix] = /^(?:build\/(?:spec\/|cache-tests\/)?)?/u.exec(word);
  const built = prefix + (prefix ? file.replace(/\.ts$/u, '.js') : file);
  return command
    .replace(/c8 .*--report-dir coverage /u, '')
    .replace(NODE_FILES, (each) => (each === word ? built : ''));
}

/** A package's test script narrowed to one file. A file node runs is not given to a browser runner. */
function narrow(script, file) {
  const commands = script.split(' && ');
  const nodeOwns = commands.some(
    (command) =>
      !FINDS_FILES.test(command) &&
      RUNNER.test(command) &&
      narrowCommand(command, file),
  );
  return commands
    .filter((command) => !(nodeOwns && FINDS_FILES.test(command)))
    .map((command) => narrowCommand(command, file))
    .filter(Boolean)
    .join(' && ');
}

function runFile(kind, file) {
  const dir = packageOf(file);
  const { name, scripts } = JSON.parse(
    readFileSync(path.join(dir, 'package.json'), 'utf8'),
  );
  if (dir === '.' || !scripts?.[kind]) {
    const node =
      kind === 'test:unit'
        ? ['packages/foundation/config/bin/unit-test.mjs']
        : ['--test'];
    run('node', [...node, file]);
    return;
  }
  build(`--filter=${name}`);
  const command = narrow(scripts[kind], path.relative(dir, file));
  run('pnpm', ['-s', 'exec', 'sh', '-c', command], dir);
}

function main([kind, ...args]) {
  const [target] = args;
  if (target === undefined) {
    runRootFiles(kind);
    runUnits(kind, []);
  } else if (target === 'root') runRootFiles(kind);
  else if (target.startsWith('--filter')) runUnits(kind, args);
  else if (target.startsWith('@')) runUnits(kind, [`--filter=${target}`]);
  else if (existsSync(target)) runFile(kind, target);
  else {
    console.error(`run-tests: ${target} is neither a file, a package nor root`);
    process.exitCode = 1;
  }
}
if (import.meta.main) main(process.argv.slice(2));
