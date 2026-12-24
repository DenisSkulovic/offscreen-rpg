// The dependency rules command (CFG-10, CFG-11): checks the current workspace's files, or with
// --all every workspace's, against the repository's .dependency-cruiser.cjs. dependency-cruiser runs
// from the repository root because the rules name paths from there.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, sep } from 'node:path';
import process from 'node:process';

const FOLDERS = {
  apps: ['app', 'src', 'test', 'e2e'],
  packages: ['src', 'test', 'stories', 'scripts', '.storybook'],
  tools: ['src', 'test', 'scripts', 'runner', 'suites'],
};
const TOP_LEVEL = /\.(ts|mts|mjs)$/u;

function repositoryRoot(from) {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    if (dirname(dir) === dir)
      throw new Error(`no pnpm-workspace.yaml above ${from}`);
  }
}

// The files of one workspace, given as its path from the root (apps/x, packages/f/x, tools/x).
function filesOf(root, unit) {
  const folders = FOLDERS[unit.split('/')[0]] ?? [];
  return [
    ...folders.map((folder) => `${unit}/${folder}`),
    ...readdirSync(join(root, unit))
      .filter((name) => TOP_LEVEL.test(name))
      .map((name) => `${unit}/${name}`),
  ].filter((path) => existsSync(join(root, path)));
}

// dependency-cruiser exports no path to its command line, so it is found from its main entry.
function cruiserBin() {
  let dir = dirname(fileURLToPath(import.meta.resolve('dependency-cruiser')));
  while (!existsSync(join(dir, 'package.json'))) dir = dirname(dir);
  const { bin } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  return join(dir, typeof bin === 'string' ? bin : bin.depcruise);
}

function workspaces(root) {
  const under = (parent, depth) =>
    existsSync(join(root, parent))
      ? readdirSync(join(root, parent), { withFileTypes: true }).flatMap(
          (entry) => {
            if (!entry.isDirectory()) return [];
            const name = entry.name;
            const path = `${parent}/${name}`;
            if (depth > 1) return under(path, depth - 1);
            return existsSync(join(root, path, 'package.json')) ? [path] : [];
          },
        )
      : [];
  return [...under('apps', 1), ...under('packages', 2), ...under('tools', 1)];
}

// The paths' violations of error severity; throws when dependency-cruiser cannot report.
function violations(root, paths) {
  // dependency-cruiser exits with its error count, which wraps at 256; the JSON report is the verdict.
  const run = spawnSync(
    process.execPath,
    [
      cruiserBin(),
      '--config',
      '.dependency-cruiser.cjs',
      '--no-cache',
      '--output-type',
      'json',
      ...paths,
    ],
    { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 },
  );
  let report;
  try {
    report = JSON.parse(run.stdout);
  } catch {
    throw new Error(
      `dependency-cruiser did not report: ${run.stderr.trim() || run.error?.message || `exit ${run.status}`}`,
    );
  }
  return report.summary.violations.filter((v) => v.rule.severity === 'error');
}

try {
  const root = repositoryRoot(process.cwd());
  const units = process.argv.includes('--all')
    ? workspaces(root)
    : [relative(root, process.cwd()).split(sep).join('/')];
  const paths = units.flatMap((unit) => filesOf(root, unit));
  const broken = paths.length === 0 ? [] : violations(root, paths);
  for (const v of broken) console.log(`${v.rule.name}: ${v.from} → ${v.to}`);
  if (broken.length > 0) {
    console.log(`${broken.length} dependency rule violation(s).`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(
    `lint-deps: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}
