import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RELEASE_API_PORT,
  readKindProfile,
} from '../../../clusters/kind/manager/config.mjs';
import {
  assertPlatformTarget,
  ensureReleaseOwnershipBaseline,
  readPlatformObject,
  runPlatformCommand,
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

test('readPlatformProfile accepts release with frozen fields', () => {
  const release = readPlatformProfile('release');
  assert.equal(release.storageClass, 'local-path');
  assert.equal(release.ownerLabel, 'offscreen.rpg');
  assert.equal(release.ownerValue, 'disposable');
  assert.deepEqual(release.namespaces, {
    postgres: 'lab-postgres',
    temporal: 'lab-temporal',
    objectStorage: 'lab-objects',
    redis: 'lab-a',
    rabbitmq: 'offscreen-rabbitmq',
    observability: 'offscreen-observability',
  });
});

test('readPlatformProfile rejects unknown profile ids', () => {
  assert.throws(
    () => readPlatformProfile('staging'),
    /unsupported platform profile/,
  );
});

test('readPlatformObject reports absent on successful empty stdout', () => {
  const { run } = makeRunner([
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'get',
        'secret',
        '-n',
        'lab-postgres',
        'missing',
        '--ignore-not-found',
        '-o',
        'json',
      ],
      result: {
        ok: true,
        status: 0,
        stdout: '\n',
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
  ]);
  const result = readPlatformObject(
    {
      profileId: 'release',
      resource: 'secret',
      name: 'missing',
      namespace: 'lab-postgres',
    },
    { run },
  );
  assert.deepEqual(result, { state: 'absent' });
});

test('readPlatformObject reports present object with identity checks', () => {
  const body = {
    apiVersion: 'v1',
    kind: 'Namespace',
    metadata: {
      name: 'lab-postgres',
      labels: { 'offscreen.rpg/lab': 'disposable' },
    },
  };
  const { run } = makeRunner([
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'get',
        'namespace',
        'lab-postgres',
        '--ignore-not-found',
        '-o',
        'json',
      ],
      result: {
        ok: true,
        status: 0,
        stdout: JSON.stringify(body),
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
  ]);
  const result = readPlatformObject(
    { profileId: 'release', resource: 'namespace', name: 'lab-postgres' },
    { run },
  );
  assert.equal(result.state, 'present');
  assert.deepEqual(result.object, body);
});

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

test('readPlatformObject unreadable on wrong object identity', () => {
  const { run } = makeRunner([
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
        stdout: JSON.stringify({
          metadata: { name: 'other', namespace: 'lab-postgres' },
        }),
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
  ]);
  const result = readPlatformObject(
    {
      profileId: 'release',
      resource: 'secret',
      name: 'db',
      namespace: 'lab-postgres',
    },
    { run },
  );
  assert.deepEqual(result, { state: 'unreadable', reason: 'name mismatch' });
});

test('assertPlatformTarget accepts a healthy release target', () => {
  const releaseRunner = makeRunner(releaseTargetScript());
  const release = assertPlatformTarget('release', { run: releaseRunner.run });
  assert.equal(release.ok, true);
  assert.equal(release.port, RELEASE_API_PORT);
});

test('assertPlatformTarget expects Kind kubeconfig cluster entries, not Kind cluster names', () => {
  const runner = makeRunner(releaseTargetScript());
  const target = assertPlatformTarget('release', { run: runner.run });
  assert.equal(target.ok, true);
  assert.equal(target.clusterName, releaseKind.clusterName);
  assert.equal(target.contextName, `kind-${releaseKind.clusterName}`);
  const viewed = JSON.parse(kubectlConfigJson('release', RELEASE_API_PORT));
  assert.equal(
    viewed.contexts[0].context.cluster,
    `kind-${releaseKind.clusterName}`,
  );
  assert.notEqual(viewed.contexts[0].context.cluster, releaseKind.clusterName);

  const bareName = makeRunner([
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
              name: releaseKind.clusterName,
              cluster: { server: `https://127.0.0.1:${RELEASE_API_PORT}` },
            },
          ],
          contexts: [
            {
              name: releaseKind.contextName,
              context: {
                cluster: releaseKind.clusterName,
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
    () => assertPlatformTarget('release', { run: bareName.run }),
    /cluster mismatch/,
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

test('fake runner records zero kubectl mutations during assert and read flows', () => {
  const targetRunner = makeRunner(releaseTargetScript());
  assertPlatformTarget('release', { run: targetRunner.run });
  for (const call of targetRunner.calls) {
    if (call.command === 'kubectl') {
      const verbIndex =
        call.args.indexOf('config') >= 0
          ? call.args.indexOf('config')
          : call.args.indexOf('get');
      const verb = verbIndex >= 0 ? call.args[verbIndex] : null;
      assert.ok(
        verb === 'get' || verb === 'config',
        `unexpected kubectl verb ${verb}`,
      );
      assert.equal(call.args.includes('--context'), true);
    }
    if (call.command === 'kind') {
      assert.deepEqual(call.args, ['get', 'clusters']);
    }
  }

  const readRunner = makeRunner([
    {
      command: 'kubectl',
      args: [
        '--context',
        releaseKind.contextName,
        'get',
        'namespace',
        'lab-postgres',
        '--ignore-not-found',
        '-o',
        'json',
      ],
      result: {
        ok: true,
        status: 0,
        stdout: '',
        stderr: '',
        timedOut: false,
        missing: false,
      },
    },
  ]);
  readPlatformObject(
    { profileId: 'release', resource: 'namespace', name: 'lab-postgres' },
    { run: readRunner.run },
  );
  assert.equal(readRunner.calls.length, 1);
  assert.equal(readRunner.calls[0].command, 'kubectl');
  assert.equal(MUTATING_KUBECTL.has(readRunner.calls[0].args[1] ?? ''), false);
});

test('runPlatformCommand exposes status and missing semantics', () => {
  const missing = runPlatformCommand('definitely-missing-binary-inf09', [
    'noop',
  ]);
  assert.equal(missing.ok, false);
  assert.equal(missing.missing, true);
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

test('qualified plural CRD and PV reads remain cluster scoped', () => {
  for (const resource of [
    'customresourcedefinitions.apiextensions.k8s.io',
    'persistentvolumes',
    'clusterroles.rbac.authorization.k8s.io',
    'clusterrolebindings.rbac.authorization.k8s.io',
    'mutatingwebhookconfigurations.admissionregistration.k8s.io',
    'validatingwebhookconfigurations.admissionregistration.k8s.io',
  ]) {
    const spec = { profileId: 'release', resource, name: 'specimen' };
    const args = [
      '--context',
      releaseKind.contextName,
      'get',
      resource,
      'specimen',
      '--ignore-not-found',
      '-o',
      'json',
    ];
    const body = { metadata: { name: 'specimen' } };
    const runner = makeRunner([
      {
        command: 'kubectl',
        args,
        result: { ok: true, stdout: JSON.stringify(body) },
      },
    ]);
    assert.deepEqual(readPlatformObject(spec, { run: runner.run }), {
      state: 'present',
      object: body,
    });
    assert.throws(
      () =>
        readPlatformObject(
          { ...spec, namespace: 'default' },
          { run: runner.run },
        ),
      /namespace must not be set/,
    );
    assert.equal(runner.calls.length, 1);
    const absent = makeRunner([
      { command: 'kubectl', args, result: { ok: true, stdout: '' } },
    ]);
    assert.deepEqual(readPlatformObject(spec, { run: absent.run }), {
      state: 'absent',
    });
  }
  assert.throws(
    () =>
      readPlatformObject({
        profileId: 'release',
        resource: 'rabbitmqclusters.rabbitmq.com',
        name: 'specimen',
      }),
    /namespace is required/,
  );
});

test('RBAC reads accept vendor colon names without widening other identifiers', () => {
  const name = 'cert-manager-webhook:subjectaccessreviews';
  for (const resource of [
    'clusterroles.rbac.authorization.k8s.io',
    'clusterrolebindings.rbac.authorization.k8s.io',
    'roles.rbac.authorization.k8s.io',
    'rolebindings.rbac.authorization.k8s.io',
  ]) {
    const namespace = resource.startsWith('cluster')
      ? undefined
      : 'cert-manager';
    const spec = { profileId: 'release', resource, name, namespace };
    const args = [
      '--context',
      releaseKind.contextName,
      'get',
      resource,
      ...(namespace ? ['-n', namespace] : []),
      name,
      '--ignore-not-found',
      '-o',
      'json',
    ];
    const runner = makeRunner([
      { command: 'kubectl', args, result: { ok: true, stdout: '' } },
    ]);
    assert.deepEqual(readPlatformObject(spec, { run: runner.run }), {
      state: 'absent',
    });
    for (const invalid of [
      '-flag:role',
      'role:../other',
      'role::other',
      'role:other name',
    ]) {
      assert.throws(
        () =>
          readPlatformObject({ ...spec, name: invalid }, { run: runner.run }),
        /invalid name/,
      );
    }
    assert.equal(runner.calls.length, 1);
  }
  assert.throws(
    () =>
      readPlatformObject({
        profileId: 'release',
        resource: 'secret',
        name,
        namespace: 'cert-manager',
      }),
    /invalid name/,
  );
  assert.throws(
    () =>
      readPlatformObject({
        profileId: 'release',
        resource: 'roles.rbac.authorization.k8s.io',
        name,
        namespace: 'bad:namespace',
      }),
    /invalid namespace/,
  );
});
