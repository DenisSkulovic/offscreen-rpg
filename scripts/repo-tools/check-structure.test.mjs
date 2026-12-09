// Regression witness for the structure gate's control authority (owner exception 2026-12-09).
// Run when the gate or its controls change: node --test scripts/repo-tools/check-structure.test.mjs
// Only the control check is exercised: a stub `pnpm` fails the later lint and Knip steps, and
// stops pnpm from installing into the fixture.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const GATE = new URL('./check-structure.mjs', import.meta.url).pathname;
// Passing the control check means reaching the lint step, which the stub `pnpm` fails.
const PAST_CONTROLS = /New structural violations|Inherited debt was fixed/;
const STUB = mkdtempSync(join(tmpdir(), 'check-structure-bin-'));
writeFileSync(join(STUB, 'pnpm'), '#!/bin/sh\nexit 1\n');
chmodSync(join(STUB, 'pnpm'), 0o755);
const env = { ...process.env, PATH: `${STUB}:${process.env.PATH}` };

const SCRIPTS = {
  'check:structure': 'node gate.mjs',
  lint: 'eslint .',
  'lint:typed': 'eslint a',
  'lint:web': 'eslint b',
};
const setScripts = (f, scripts) =>
  f.write('package.json', JSON.stringify({ scripts }));

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'check-structure-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const write = (path, text) => writeFileSync(join(dir, path), text);
  const suppress = (count) =>
    write(
      'eslint-suppressions.json',
      JSON.stringify({ 'a.ts': { complexity: { count } } }),
    );
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'gate@example.invalid');
  git('config', 'user.name', 'gate');
  write('eslint.quality.config.mjs', 'export default [];\n');
  write('knip.json', '{}\n');
  write('eslint.code-suppressions.json', '{}\n');
  write('package.json', JSON.stringify({ scripts: SCRIPTS }));
  write(
    'pnpm-lock.yaml',
    "lockfileVersion: '9.0'\n\nimporters:\n  .:\n    devDependencies:\n      eslint:\n        specifier: 10.10.0\n        version: 10.10.0\n",
  );
  suppress(3);
  git('add', '-A');
  git('commit', '-qm', 'base');
  const gate = (...args) => {
    const run = spawnSync('node', [GATE, '--target', 'main', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env,
    });
    return `${run.stdout}${run.stderr}`;
  };
  const read = (path) => readFileSync(join(dir, path), 'utf8');
  return { git, write, suppress, gate, read };
}

// A tooling Change reviewed at `reviewed`, then squash-joined onto main as the work tree.
function squashJoin(f) {
  f.git('checkout', '-qb', 'tooling');
  f.write('eslint.quality.config.mjs', 'export default [{ rules: {} }];\n');
  f.suppress(2);
  f.git('commit', '-qam', 'tooling');
  const reviewed = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', 'main');
  f.git('merge', '-q', '--squash', 'tooling');
  return reviewed;
}

test('refuses an unauthorized control change before --prune writes', () => {
  const f = fixture();
  f.write('knip.json', '{"ignore":["**"]}\n');
  const before = f.read('eslint-suppressions.json');
  assert.match(
    f.gate('--prune'),
    /changed without an authorized tooling Change/,
  );
  assert.equal(f.read('eslint-suppressions.json'), before);
});

test('refuses suppression growth and a changed tool resolution', () => {
  const f = fixture();
  f.suppress(4);
  assert.match(f.gate(), /eslint-suppressions.json grew/);
  const g = fixture();
  g.write(
    'pnpm-lock.yaml',
    g.read('pnpm-lock.yaml').replace('version: 10.10.0', 'version: 10.9.0'),
  );
  assert.match(g.gate(), /tool resolution/);
});

test('refuses changes to the ordinary lint suppression file and commands', () => {
  const f = fixture();
  f.write('eslint.code-suppressions.json', '{"a.ts":{}}\n');
  const before = f.read('eslint-suppressions.json');
  assert.match(
    f.gate('--prune'),
    /changed without an authorized tooling Change[\s\S]*eslint\.code-suppressions\.json/,
  );
  assert.equal(f.read('eslint-suppressions.json'), before);
  for (const name of ['lint', 'lint:typed', 'lint:web']) {
    const g = fixture();
    setScripts(g, { ...SCRIPTS, [name]: `${SCRIPTS[name]} --quiet` });
    assert.match(g.gate(), /lint:web script/);
  }
});

test('allows unrelated package.json edits and baseline shrinking', () => {
  const f = fixture();
  setScripts(f, { ...SCRIPTS, x: 'y' });
  f.suppress(1);
  assert.match(f.gate(), PAST_CONTROLS);
});

test('authorizes a squash join by the reviewed revision, not ancestry', () => {
  const f = fixture();
  const reviewed = squashJoin(f);
  assert.notEqual(
    spawnSync('git', ['merge-base', '--is-ancestor', reviewed, 'HEAD'], {
      cwd: f.git('rev-parse', '--show-toplevel'),
    }).status,
    0,
  );
  assert.match(f.gate(), /changed without an authorized tooling Change/);
  assert.match(
    f.gate('--allow-control-change', reviewed),
    /Authorized control changes, as reviewed at[\s\S]*(New structural violations|Inherited debt was fixed)/,
  );
  f.suppress(1); // later pruning stays allowed
  assert.match(f.gate('--allow-control-change', reviewed), PAST_CONTROLS);
});

test('refuses control edits beyond the reviewed revision', () => {
  const f = fixture();
  const reviewed = squashJoin(f);
  f.write('knip.json', '{"ignore":["**"]}\n');
  assert.match(
    f.gate('--allow-control-change', reviewed),
    /differ from the authorized revision[\s\S]*knip\.json/,
  );
  f.write('knip.json', '{}\n');
  f.suppress(3); // back above the reviewed baseline
  assert.match(f.gate('--allow-control-change', reviewed), /grew/);
  assert.match(
    f.gate('--allow-control-change', 'no-such-revision'),
    /is not a commit/,
  );
});
