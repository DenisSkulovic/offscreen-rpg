import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync as readBytes, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  beginShellOperation,
  emitTerminalOperation,
} from '../../../monitoring/operation-entrypoint.mjs';

const RELEASE_DIR = dirname(fileURLToPath(import.meta.url));

function tempStateRoot() {
  return mkdtempSync(join(tmpdir(), 'offscreen-monitor-'));
}

function readOperationRecords(stateRoot) {
  return readdirSync(stateRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.startsWith('events-op-'))
    .map((entry) => JSON.parse(readBytes(join(stateRoot, entry.name), 'utf8')));
}

test('install.sh wires operation begin/end bridge without raw args', () => {
  const source = readFileSync(join(RELEASE_DIR, '../install.sh'), 'utf8');
  assert.match(source, /OPERATION_ENTRYPOINT.*begin release\.install/);
  assert.match(source, /OPERATION_ENTRYPOINT.*end/);
  assert.doesNotMatch(source, /persist.*\$[@*]/);
});

test('release install resolves object storage binding before render', () => {
  const source = readFileSync(join(RELEASE_DIR, '../install.sh'), 'utf8');
  assert.ok(
    source.indexOf('resolve_release_object_storage_binding') <
      source.indexOf('render_release_section migration'),
  );
  assert.match(source, /OFFSCREEN_RELEASE_OBJECT_STORAGE_BINDING/);
  assert.match(source, /chmod 0600 "\$\{OBJECT_STORAGE_BINDING\}"/);
  assert.ok(source.includes('binding.mjs" render'));
});

test('release install shell bridge records success span', () => {
  const stateRoot = tempStateRoot();
  const repoRoot = join(RELEASE_DIR, '../../..');
  const started = beginShellOperation('release.install', { repoRoot }, { stateRoot, skipGit: true });
  assert.ok(started);
  emitTerminalOperation(started.name, started.operationId, 0, { repoRoot }, { stateRoot });
  const records = readOperationRecords(stateRoot);
  assert.ok(records.some((record) => record.operation.event === 'start'));
  assert.ok(records.some((record) => record.operation.event === 'end'));
  rmSync(stateRoot, { recursive: true, force: true });
});

test('release install refusal records refused failure', () => {
  const stateRoot = tempStateRoot();
  const repoRoot = join(RELEASE_DIR, '../../..');
  const started = beginShellOperation('release.install', { repoRoot }, { stateRoot, skipGit: true });
  assert.ok(started);
  emitTerminalOperation(
    started.name,
    started.operationId,
    2,
    { refused: true, repoRoot },
    { stateRoot },
  );
  const failure = readOperationRecords(stateRoot).find(
    (record) => record.operation.event === 'failure',
  );
  assert.equal(failure.operation.result, 'refused');
  rmSync(stateRoot, { recursive: true, force: true });
});

test('release install child inherits parent operation id', () => {
  const stateRoot = tempStateRoot();
  const parentId = '55555555-5555-4555-8555-555555555555';
  const previous = process.env.OFFSCREEN_MONITOR_OPERATION_ID;
  process.env.OFFSCREEN_MONITOR_OPERATION_ID = parentId;
  try {
    const started = beginShellOperation(
      'release.install',
      { repoRoot: join(RELEASE_DIR, '../../..') },
      { stateRoot, skipGit: true },
    );
    assert.ok(started);
    const start = readOperationRecords(stateRoot).find(
      (record) => record.operation.operationId === started.operationId,
    );
    assert.equal(start.operation.parentOperationId, parentId);
  } finally {
    if (previous === undefined) delete process.env.OFFSCREEN_MONITOR_OPERATION_ID;
    else process.env.OFFSCREEN_MONITOR_OPERATION_ID = previous;
  }
  rmSync(stateRoot, { recursive: true, force: true });
});

// NEXT-E1-19 T03 | install.sh wiring of the ordered edge transition (source checks only; never run).
const installSource = () => readFileSync(join(RELEASE_DIR, '../install.sh'), 'utf8');
const executable = (source) => source.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');

test('install.sh parses (bash -n) and acquires the edge lock before any observation or mutation', () => {
  const syntax = spawnSync('bash', ['-n', join(RELEASE_DIR, '../install.sh')], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } });
  assert.equal(syntax.status, 0, syntax.stderr);
  const source = executable(installSource());
  const lock = source.indexOf('acquire_release_edge_lock');
  assert.ok(lock > 0);
  assert.match(source, /image_selected web \|\| image_selected api/);
  assert.ok(source.indexOf('source "${RELEASE_DIR}/edge-route-lock.sh"') < lock);
  for (const first of ['kubectl config get-contexts', '"${KUBECTL[@]}"', 'docker image inspect', 'begin_release_install_operation\n']) {
    const at = source.indexOf(first, lock);
    assert.ok(at > lock, `${first} must come after the lock`);
  }
  const callsBefore = source.slice(0, lock).split('\n').filter((l) => /^\s*(kubectl|"\$\{KUBECTL|docker|kind|helm)\b/.test(l));
  assert.deepEqual(callsBefore, []);
  assert.match(source, /could not acquire the release edge lock[\s\S]{0,40}exit 1/);
});

test('install.sh passes sha256 and context env, runs the CLI with exact argv, and uses a private recovery dir it never deletes', () => {
  const source = executable(installSource());
  for (const name of ['OFFSCREEN_EDGE_CONTEXT="${CONTEXT_NAME}"', 'OFFSCREEN_EDGE_PREPARED_SHA256=', 'OFFSCREEN_EDGE_RECEIPTS_SHA256=', 'OFFSCREEN_EDGE_ROUTE_SHA256=']) {
    assert.ok(source.includes(name), name);
  }
  assert.match(source, /sha256sum "\$\{RENDER_WORK\}\/edge\.apply\.yaml"/);
  assert.match(source, /node "\$\{EDGE_TRANSITION_MJS\}" run-prepared\s+\\\s+"\$\{RENDER_WORK\}\/edge\.apply\.yaml" "\$\{LOADER_RECEIPTS_FILE\}" "\$\{SELECTED\}" "\$\{EDGE_ROUTE_YAML\}" "\$\{EDGE_RECOVERY_DIR\}"/);
  assert.match(source, /EDGE_RECOVERY_ROOT="\$\{HOME\}\/\.local\/state\/offscreen\/next-e1-edge"/);
  assert.ok(!source.includes('EDGE_RECOVERY_ROOT="${RENDER_WORK}'));
  assert.match(source, /mkdir -p -m 700 "\$\{EDGE_RECOVERY_ROOT\}"/);
  assert.match(source, /umask 077 && mktemp -d "\$\{EDGE_RECOVERY_ROOT\}\/run\.XXXXXX"/);
  assert.match(source, /recovery material retained at/);
  assert.ok(!/\b(rm|rmdir|unlink|shred)\b[^\n]*EDGE_RECOVERY/.test(source), 'recovery material is never removed');
  assert.match(source, /cleanup_render_work\(\) \{\s+rm -rf "\$\{RENDER_WORK\}"\s+\}/);
});

test('install.sh no longer applies the edge family jointly with kubectl; authority keeps apply', () => {
  const source = executable(installSource());
  const kubectlApplies = source.split('\n').filter((l) => /KUBECTL\[@\]\}"\s+apply|kubectl\s+(--context \S+\s+)?apply/.test(l));
  assert.ok(kubectlApplies.length >= 1);
  assert.ok(kubectlApplies.every((l) => !/edge\.apply\.yaml|EDGE_ROUTE_YAML/.test(l)), kubectlApplies.join('\n'));
  assert.ok(!/delete[^\n]*(game-web|game-api|edge)/.test(source));
  assert.match(source, /prepare_release_apply edge "\$\{RENDER_WORK\}\/edge\.yaml" "\$\{RENDER_WORK\}\/edge\.apply\.yaml"/);
  assert.match(source, /apply -f "\$\{RENDER_WORK\}\/authority\.apply\.yaml"/);
  assert.doesNotMatch(source, /workers\.apply\.yaml/);
});

test('install.sh refuses legacy worker and implicit full release install before observation', () => {
  const source = installSource();
  assert.match(source, /implicit full release install is unavailable until topology reconciliation/);
  assert.match(source, /old release worker provisioning has been retired/);
  const implicitRefusal = source.indexOf('implicit full release install');
  const workerRefusal = source.indexOf('old release worker provisioning');
  const edgeLock = source.indexOf('acquire_release_edge_lock');
  const kubectl = source.indexOf('kubectl config get-contexts');
  assert.ok(implicitRefusal > 0 && workerRefusal > 0);
  assert.ok(implicitRefusal < edgeLock, 'implicit refusal must precede edge lock');
  assert.ok(workerRefusal < edgeLock, 'worker refusal must precede edge lock');
  assert.ok(implicitRefusal < kubectl, 'implicit refusal must precede cluster observation');
  assert.ok(workerRefusal < kubectl, 'worker refusal must precede cluster observation');
});
