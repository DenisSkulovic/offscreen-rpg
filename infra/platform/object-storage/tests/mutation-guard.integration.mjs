import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  constants,
  existsSync,
  mkdtempSync,
  openSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'vitest';
import {
  LOCK_WAIT_SECONDS,
  buildDisposableNamespaceDeleteInvocation,
  resolveObjectStorageLockPaths,
  withObjectStorageMutation,
} from '../providers/seaweedfs/mutation-guard.mjs';

const TEST_MUTATION_COMMANDS = ['node', 'kubectl', 'helm'];

/** @returns {object} */
function sampleIdentity(overrides = {}) {
  return {
    contextName: 'kind-offscreen-release',
    loopbackEndpoint: '127.0.0.1:6443',
    kubeSystemUid: 'kube-1111',
    baselineNamespaceUid: 'base-1111',
    targetNamespaceName: 'lab-objects',
    targetNamespaceUid: 'target-1111',
    targetNamespaceNonce: null,
    podName: 'object-store-abc',
    podUid: 'pod-1111',
    pvcName: 'object-store-data',
    pvcUid: 'pvc-1111',
    pvName: 'pv-1111',
    pvUid: 'pvuid-1111',
    ...overrides,
  };
}

/**
 * @param {string} stateRoot
 * @param {string} contextName
 */
function acquireLockFd(stateRoot, contextName) {
  const { lock } = resolveObjectStorageLockPaths(stateRoot, contextName);
  const dir = dirname(lock);
  spawnSync('mkdir', ['-p', '-m', '700', dir]);
  const opened = openSync(
    lock,
    constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
    0o600,
  );
  const flock = spawnSync(
    'flock',
    ['--exclusive', '--wait', String(LOCK_WAIT_SECONDS), '3'],
    { stdio: ['ignore', 'ignore', 'ignore', opened] },
  );
  if (flock.status !== 0) {
    closeSync(opened);
    throw new Error('test lock acquisition failed');
  }
  return opened;
}

test('second writer times out while the first holds the lock', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'os-guard-'));
  const contextName = 'kind-offscreen-release';
  const lockFd = acquireLockFd(stateRoot, contextName);
  const holder = spawn(
    process.execPath,
    ['-e', 'setInterval(() => { void 0; }, 1000)'],
    {
      stdio: ['ignore', 'ignore', 'ignore', lockFd],
      detached: true,
    },
  );
  closeSync(lockFd);
  holder.unref();
  try {
    await assert.rejects(
      () =>
        withObjectStorageMutation('release', async () => ({ ok: true }), {
          stateRoot,
          budgetMs: 5_000,
          readIdentity: async () => ({
            state: 'known',
            identity: sampleIdentity(),
          }),
        }),
      /lock wait timed out/,
    );
  } finally {
    holder.kill('SIGKILL');
  }
});

test('durable pending after failed write makes the next call refuse', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'os-guard-'));
  const contextName = 'kind-offscreen-release';
  await assert.rejects(
    () =>
      withObjectStorageMutation(
        'release',
        async ({ runWrite }) => {
          await runWrite('node', ['-e', 'process.exit(2)'], {
            timeoutMs: 5000,
          });
          return { ok: true };
        },
        {
          stateRoot,
          mutationCommands: TEST_MUTATION_COMMANDS,
          readIdentity: async () => ({
            state: 'known',
            identity: sampleIdentity(),
          }),
        },
      ),
    /incomplete or unknown/,
  );
  const { pending } = resolveObjectStorageLockPaths(stateRoot, contextName);
  assert.equal(existsSync(pending), true);
  await assert.rejects(
    () =>
      withObjectStorageMutation('release', async () => ({ ok: true }), {
        stateRoot,
        mutationCommands: TEST_MUTATION_COMMANDS,
        readIdentity: async () => ({
          state: 'known',
          identity: sampleIdentity(),
        }),
      }),
    /pending receipt exists/,
  );
});

test('changed cluster identity after write is rejected and pending remains', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'os-guard-'));
  const contextName = 'kind-offscreen-release';
  let reads = 0;
  await assert.rejects(
    () =>
      withObjectStorageMutation(
        'release',
        async ({ runWrite }) => {
          await runWrite('node', ['-e', 'process.exit(0)'], {
            timeoutMs: 5000,
          });
          return { ok: true };
        },
        {
          stateRoot,
          mutationCommands: TEST_MUTATION_COMMANDS,
          readIdentity: async () => {
            reads++;
            if (reads <= 3) {
              return { state: 'known', identity: sampleIdentity() };
            }
            return {
              state: 'known',
              identity: sampleIdentity({ kubeSystemUid: 'kube-replaced' }),
            };
          },
        },
      ),
    /identity changed after write/,
  );
  const { pending } = resolveObjectStorageLockPaths(stateRoot, contextName);
  assert.equal(existsSync(pending), true);
});

test('disposable cleanup helper emits uid-preconditioned raw delete only', () => {
  const invocation = buildDisposableNamespaceDeleteInvocation(
    'kind-offscreen-release',
    'offscreen-s3-proof-deadbeef',
    'uid-captured',
  );
  assert.deepEqual(invocation.argv, [
    'kubectl',
    '--context',
    'kind-offscreen-release',
    'delete',
    '--raw',
    '/api/v1/namespaces/offscreen-s3-proof-deadbeef',
    '-f',
    '-',
  ]);
  const body = JSON.parse(invocation.body);
  assert.equal(body.preconditions.uid, 'uid-captured');
  assert.equal(body.propagationPolicy, 'Foreground');
  assert.doesNotMatch(JSON.stringify(invocation), /force/i);
});

test('pre-write target namespace uid appearing refuses without pending or spawn', async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'os-guard-'));
  const contextName = 'kind-offscreen-release';
  const withoutUid = sampleIdentity({
    targetNamespaceUid: null,
    podName: null,
    podUid: null,
    pvcName: null,
    pvcUid: null,
    pvName: null,
    pvUid: null,
  });
  let reads = 0;
  await assert.rejects(
    () =>
      withObjectStorageMutation(
        'release',
        async ({ runWrite }) => {
          await runWrite('node', ['-e', 'process.exit(0)'], {
            timeoutMs: 5000,
          });
          return { ok: true };
        },
        {
          stateRoot,
          mutationCommands: TEST_MUTATION_COMMANDS,
          readIdentity: async () => {
            reads++;
            if (reads <= 2) {
              return { state: 'known', identity: structuredClone(withoutUid) };
            }
            return { state: 'known', identity: sampleIdentity() };
          },
        },
      ),
    /identity changed before write/,
  );
  const { pending } = resolveObjectStorageLockPaths(stateRoot, contextName);
  assert.equal(existsSync(pending), false);
});
