import assert from 'node:assert/strict';
import test from 'node:test';
import { editFiles } from '@offscreen/config/edited-files';
import { REPO_ROOT } from './catalog.mjs';
import { parseCliArgs } from './args.mjs';
import { runVerifyCli } from './cli.mjs';

const repoRoot = '/nowhere/repository';

function captureRun(argv, io = {}) {
  const stdout = [];
  const stderr = [];
  const exitCode = runVerifyCli(argv, {
    ...io,
    write: (chunk) => stdout.push(chunk),
    writeErr: (chunk) => stderr.push(chunk),
  });
  return {
    exitCode,
    stdout: stdout.join(''),
    stderr: stderr.join(''),
  };
}

test('parseCliArgs rejects unknown and duplicate flags', () => {
  const unknown = parseCliArgs(['infra', '--wat']);
  assert.equal(unknown.ok, false);
  assert.match(unknown.message, /unknown option/);

  const duplicate = parseCliArgs(['infra', '--plan', '--plan']);
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.message, /duplicate option/);

  const conflict = parseCliArgs(['infra', '--plan', '--live']);
  assert.equal(conflict.ok, false);
  assert.match(conflict.message, /mutually exclusive/);
});

// The unit test command refuses any file write, so a side effect would fail this case.
test('list and --plan perform no filesystem side effects', () => {
  const list = captureRun(['list'], { repoRoot });
  assert.equal(list.exitCode, 0);
  assert.match(list.stdout, /verification catalog/);

  const plan = captureRun(['infra', '--plan'], { repoRoot: REPO_ROOT });
  assert.equal(plan.exitCode, 0);
  assert.match(plan.stdout, /verify plan/);
});

test('invalid infra profile and missing package suite exit codes', (t) => {
  const invalidProfile = captureRun(['infra', '--profile', 'bogus', '--plan'], {
    repoRoot: REPO_ROOT,
  });
  assert.equal(invalidProfile.exitCode, 2);
  assert.match(invalidProfile.stderr, /unknown profile/);

  editFiles(t, repoRoot, {
    'packages/cache/package.json': JSON.stringify({ name: '@offscreen/cache' }),
  });
  const missingSuite = captureRun(['package', '@offscreen/cache'], {
    repoRoot,
  });
  assert.equal(missingSuite.exitCode, 1);
  assert.match(missingSuite.stderr, /suite not implemented/);
  const planned = captureRun(['package', '@offscreen/cache', '--plan'], {
    repoRoot,
  });
  assert.notEqual(
    planned.exitCode,
    0,
    'a retired cache suite never reports success',
  );
  const live = captureRun(['package', '@offscreen/cache', '--live'], {
    repoRoot,
  });
  assert.notEqual(live.exitCode, 0);
});

test('parseCliArgs rejects ambiguous duplicate --profile values', () => {
  const parsed = parseCliArgs([
    'package',
    '@offscreen/cache',
    '--profile',
    'standard',
    '--profile',
    'stress',
  ]);
  assert.equal(parsed.ok, false);
  assert.match(parsed.message, /duplicate option: --profile/);
});

test('infra rejects positional name', () => {
  const result = captureRun(['infra', 'extra'], { repoRoot });
  assert.equal(result.exitCode, 2);
  assert.match(result.stderr, /unexpected positional/);
});
