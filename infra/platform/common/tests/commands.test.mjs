import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  RELEASE_API_PORT,
  readKindProfile,
} from '../../../clusters/kind/manager/config.mjs';
import {
  assertPlatformTarget,
  ensureReleaseOwnershipBaseline,
  readPlatformObject,
} from '../commands.mjs';
import { readPlatformProfile } from '../profile.mjs';

const releaseKind = readKindProfile('release');

const MUTATING_KUBECTL = new Set([
  'apply',
  'create',
  'delete',
  'patch',
  'replace',
  'edit',
  'scale',
  'rollout',
]);

/**
 * @param {Array<{ command: string, args: string[], result?: object }>} script
 */
function makeRunner(script) {
  /** @type {{ command: string, args: string[] }[]} */
  const calls = [];
  /** @type {Map<string, object>} */
  const keyed = new Map(
    script.map((entry) => [
      `${entry.command}\0${entry.args.join('\0')}`,
      entry.result,
    ]),
  );

  const run = (command, args) => {
    calls.push({ command, args });
    if (command === 'kubectl') {
      for (const arg of args) {
        if (MUTATING_KUBECTL.has(arg)) {
          throw new Error(`unexpected mutating kubectl command: ${arg}`);
        }
      }
      if (args.includes('current-context')) {
        throw new Error('ambient current-context lookup is forbidden');
      }
    }
    const key = `${command}\0${args.join('\0')}`;
    const scripted = keyed.get(key);
    if (scripted) return scripted;
    return {
      ok: false,
      status: 1,
      stdout: '',
      stderr: 'unscripted',
      timedOut: false,
      missing: false,
    };
  };

  return { run, calls };
}

/**
 * @param {'release'} profileId
 * @param {number} port
 */
function kubectlConfigJson(profileId, port) {
  const kind = readKindProfile(profileId);
  const kubeconfigCluster = `kind-${kind.clusterName}`;
  return JSON.stringify({
    clusters: [
      {
        name: kubeconfigCluster,
        cluster: { server: `https://127.0.0.1:${port}` },
      },
    ],
    contexts: [
      {
        name: kind.contextName,
        context: {
          cluster: kubeconfigCluster,
          user: kubeconfigCluster,
        },
      },
    ],
    users: [{ name: kubeconfigCluster, user: {} }],
  });
}

/**
 * @param {number} [port]
 */
function releaseTargetScript(port = RELEASE_API_PORT) {
  const ok = (stdout) => ({
    ok: true,
    status: 0,
    stdout,
    stderr: '',
    timedOut: false,
    missing: false,
  });
  return [
    {
      command: 'kind',
      args: ['get', 'clusters'],
      result: ok(`${releaseKind.clusterName}\n`),
    },
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'config',
        'view',
        '--minify',
        '-o',
        'json',
      ],
      result: ok(kubectlConfigJson('release', port)),
    },
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'get',
        'namespace',
        'offscreen-release-system',
        '--ignore-not-found',
        '-o',
        'json',
      ],
      result: ok(
        JSON.stringify({
          metadata: {
            name: 'offscreen-release-system',
            uid: 'release-baseline-uid',
            labels: { 'offscreen.rpg/lab': 'disposable' },
          },
        }),
      ),
    },
  ];
}

test('readPlatformObject unreadable on permission failure timeout and malformed output', () => {
  const permission = makeRunner([
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'get',
        'secret',
        '-n',
        'lab-postgres',
        'db',
        '--ignore-not-found',
        '-o',
        'json',
      ],
      result: {
        ok: false,
        status: 1,
        stdout: '',
        stderr: 'Forbidden',
        timedOut: false,
        missing: false,
      },
    },
  ]).run;
  assert.deepEqual(
    readPlatformObject(
      {
        profileId: 'release',
        resource: 'secret',
        name: 'db',
        namespace: 'lab-postgres',
      },
      { run: permission },
    ),
    { state: 'unreadable', reason: 'kubectl get failed' },
  );

  const timeout = makeRunner([
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'get',
        'secret',
        '-n',
        'lab-postgres',
        'db',
        '--ignore-not-found',
        '-o',
        'json',
      ],
      result: {
        ok: false,
        status: null,
        stdout: '',
        stderr: '',
        timedOut: true,
        missing: false,
      },
    },
  ]).run;
  assert.deepEqual(
    readPlatformObject(
      {
        profileId: 'release',
        resource: 'secret',
        name: 'db',
        namespace: 'lab-postgres',
      },
      { run: timeout },
    ),
    { state: 'unreadable', reason: 'kubectl timed out' },
  );

  const malformed = makeRunner([
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'get',
        'secret',
        '-n',
        'lab-postgres',
        'db',
        '--ignore-not-found',
        '-o',
        'json',
      ],
      result: {
        ok: true,
        status: 0,
        stdout: '{not json',
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
  ]).run;
  assert.deepEqual(
    readPlatformObject(
      {
        profileId: 'release',
        resource: 'secret',
        name: 'db',
        namespace: 'lab-postgres',
      },
      { run: malformed },
    ),
    { state: 'unreadable', reason: 'malformed json' },
  );
});

test('assertPlatformTarget rejects wrong profile context loopback port and foreign baseline owner', () => {
  assert.throws(
    () => readPlatformProfile('prod'),
    /unsupported platform profile/,
  );

  const missingCluster = makeRunner([
    {
      command: 'kind',
      args: ['get', 'clusters'],
      result: {
        ok: true,
        status: 0,
        stdout: 'other-cluster\n',
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
  ]);
  assert.throws(
    () => assertPlatformTarget('release', { run: missingCluster.run }),
    /not found/,
  );

  const wrongContext = makeRunner([
    {
      command: 'kind',
      args: ['get', 'clusters'],
      result: {
        ok: true,
        status: 0,
        stdout: `${releaseKind.clusterName}\n`,
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'config',
        'view',
        '--minify',
        '-o',
        'json',
      ],
      result: {
        ok: true,
        status: 0,
        stdout: JSON.stringify({
          clusters: [
            {
              name: 'foreign-cluster',
              cluster: { server: `https://127.0.0.1:${RELEASE_API_PORT}` },
            },
          ],
          contexts: [
            {
              name: releaseKind.contextName,
              context: {
                cluster: 'foreign-cluster',
                user: `kind-${releaseKind.clusterName}`,
              },
            },
          ],
        }),
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
  ]);
  assert.throws(
    () => assertPlatformTarget('release', { run: wrongContext.run }),
    /cluster mismatch/,
  );

  const releaseWrongPort = makeRunner([
    {
      command: 'kind',
      args: ['get', 'clusters'],
      result: {
        ok: true,
        status: 0,
        stdout: `${releaseKind.clusterName}\n`,
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'config',
        'view',
        '--minify',
        '-o',
        'json',
      ],
      result: {
        ok: true,
        status: 0,
        stdout: kubectlConfigJson('release', RELEASE_API_PORT + 1),
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
  ]);
  assert.throws(
    () => assertPlatformTarget('release', { run: releaseWrongPort.run }),
    /requires loopback port 6443/,
  );

  const missingOwnerScript = releaseTargetScript();
  missingOwnerScript[2].result.stdout = JSON.stringify({
    metadata: { name: 'offscreen-release-system', uid: 'uid', labels: {} },
  });
  const missingOwnerRunner = makeRunner(missingOwnerScript);
  assert.throws(
    () => assertPlatformTarget('release', { run: missingOwnerRunner.run }),
    /label or uid mismatch/,
  );
});

test('release bootstrap creates only absent baseline after local node identity proof', () => {
  let existing = null;
  let writes = 0;
  let dockerHost = 'npipe:////./pipe/dockerDesktopLinuxEngine';
  const run = (command, args, options) => {
    const ok = (stdout) => ({ ok: true, stdout });
    if (command === 'kind') return ok(releaseKind.clusterName);
    if (command === 'docker' && args[0] === 'context')
      return ok(args[1] === 'show' ? 'default' : JSON.stringify(dockerHost));
    if (command === 'docker' && args[0] === 'inspect')
      return ok(
        JSON.stringify([
          {
            Config: {
              Labels: {
                'io.x-k8s.kind.cluster': releaseKind.clusterName,
                'io.x-k8s.kind.role': 'control-plane',
              },
            },
            State: { Running: true },
            NetworkSettings: {
              Ports: {
                '6443/tcp': [{ HostIp: '127.0.0.1', HostPort: '6443' }],
              },
            },
          },
        ]),
      );
    if (args.includes('config'))
      return ok(kubectlConfigJson('release', RELEASE_API_PORT));
    if (args.includes('get'))
      return ok(existing ? JSON.stringify(existing) : '');
    if (args.includes('create')) {
      writes++;
      existing = JSON.parse(options.input);
      existing.metadata.uid = 'release-baseline-uid';
      return ok('created');
    }
    throw Error('unexpected command');
  };
  dockerHost = 'tcp://remote.example:2375';
  assert.throws(
    () => ensureReleaseOwnershipBaseline({ run }),
    /nonlocal Docker endpoint/,
  );
  assert.equal(writes, 0);
  dockerHost = 'npipe:////./pipe/dockerDesktopLinuxEngine';
  assert.equal(ensureReleaseOwnershipBaseline({ run }).mutated, true);
  assert.equal(ensureReleaseOwnershipBaseline({ run }).mutated, false);
  assert.equal(writes, 1);
  existing.metadata.labels = {};
  assert.throws(
    () => ensureReleaseOwnershipBaseline({ run }),
    /foreign ownership/,
  );
  assert.equal(writes, 1);
});
