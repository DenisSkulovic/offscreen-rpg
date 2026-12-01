// D06 E1 explicit build step for SQL qualification (D6-AC-H01 H04). Test-only operator command, NOT a test file and
// never run by the ordinary test glob; the qualification CLI never invokes it. It performs a clean (dist removed),
// frozen (pnpm install --frozen-lockfile) and forced (turbo --force) build of exactly the closure the SQL suite
// executes, then records the candidate SHA, lockfile and the actual resolved dependency closure in a protected
// receipt that the CLI recomputes and compares before it executes anything. Usage:
//   node apps/agent-worker/test/story-execution-qualification-build.mjs --source-sha <40hex>
import { execFileSync } from 'node:child_process';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  SQL_CLOSURE_ROOTS,
  computeArtifactIdentity,
  harnessSpecifiers,
  makeBuildReceipt,
  receiptPath,
  resolvePackageDir,
} from './story-execution-fixture/artifact-identity.mjs';

const SHA40 = /^[0-9a-f]{40}$/;

export const BUILD_COMMANDS = Object.freeze({
  install: Object.freeze(['pnpm', 'install', '--frozen-lockfile']),
  build: Object.freeze([
    'pnpm',
    'exec',
    'turbo',
    'run',
    'build',
    '--force',
    ...SQL_CLOSURE_ROOTS.map((n) => `--filter=${n}...`),
  ]),
});

/**
 * Workspace directories whose dist the build step may delete: resolved from the agent-worker app exactly as the
 * identity resolves them, and each must be a real directory inside the selected checkout (never a foreign link).
 */
export function closureDirs(fs, checkout) {
  const appDir = path.join(checkout, 'apps', 'agent-worker');
  const checkoutReal = fs.realpathSync(checkout);
  const found = new Map();
  const roots = new Set([
    ...SQL_CLOSURE_ROOTS,
    ...harnessSpecifiers(fs, checkout),
  ]);
  const queue = [...roots].map((name) => ({ name, from: appDir }));
  while (queue.length > 0) {
    const { name, from } = queue.shift();
    const dir = resolvePackageDir(fs, from, name);
    if (dir === null || dir.includes(`${path.sep}node_modules${path.sep}`))
      continue;
    if (dir === checkoutReal || !dir.startsWith(checkoutReal + path.sep))
      throw new Error(
        `build: workspace package ${name} is outside the selected checkout`,
      );
    if (found.has(dir)) continue;
    found.set(dir, name);
    const pkg = JSON.parse(
      fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
    );
    for (const dep of Object.keys(pkg.dependencies ?? {}))
      queue.push({ name: dep, from: dir });
  }
  return [...found.keys()];
}

/** `run(argv, {cwd})` is injected (offline tests); the default executes the fixed argv without a shell. */
export function runQualificationBuild({
  checkout,
  sourceSha,
  fs = nodeFs,
  run = (argv, { cwd }) =>
    execFileSync(argv[0], argv.slice(1), {
      cwd,
      stdio: 'inherit',
      timeout: 1_200_000,
    }),
  git = (...args) =>
    execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }),
}) {
  if (!SHA40.test(sourceSha ?? ''))
    throw new Error('build: source SHA required');
  if (git('rev-parse', 'HEAD').trim() !== sourceSha)
    throw new Error('build: HEAD is not the source SHA');
  if (git('status', '--porcelain', '--untracked-files=all') !== '')
    throw new Error('build: checkout is not clean');
  const dirs = closureDirs(fs, checkout); // ownership verified before anything runs or is deleted
  run([...BUILD_COMMANDS.install], { cwd: checkout });
  for (const dir of dirs) {
    fs.rmSync(path.join(dir, 'dist'), { recursive: true, force: true });
    for (const name of fs.readdirSync(dir))
      if (name.endsWith('.tsbuildinfo'))
        fs.rmSync(path.join(dir, name), { force: true });
  }
  run([...BUILD_COMMANDS.build], { cwd: checkout });
  if (git('status', '--porcelain', '--untracked-files=all') !== '')
    throw new Error('build: build dirtied the checkout');
  const identity = computeArtifactIdentity({ checkout, sourceSha, fs });
  const receipt = makeBuildReceipt({
    identity,
    command: [BUILD_COMMANDS.install.join(' '), BUILD_COMMANDS.build.join(' ')],
  });
  const file = receiptPath(checkout, sourceSha);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.rmSync(file, { force: true });
  const fd = fs.openSync(file, 'wx', 0o600);
  try {
    fs.writeSync(fd, `${JSON.stringify(receipt)}\n`);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return Object.freeze({ file, closureSha256: identity.closureSha256 });
}

function directMain() {
  const argv = process.argv.slice(2);
  if (argv.length !== 2 || argv[0] !== '--source-sha' || !SHA40.test(argv[1]))
    throw new Error('usage: --source-sha <40hex>');
  const checkout = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../..',
  );
  const out = runQualificationBuild({ checkout, sourceSha: argv[1] });
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

function isDirect() {
  try {
    return (
      nodeFs.realpathSync(process.argv[1] ?? '') ===
      nodeFs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (isDirect()) {
  try {
    directMain();
  } catch (error) {
    process.stderr.write(
      `story-execution-qualification-build FAILED: ${String(error?.message).slice(0, 200)}\n`,
    );
    process.exitCode = 1;
  }
}
