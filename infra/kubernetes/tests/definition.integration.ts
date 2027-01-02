// Specification tests of the release definition: infra/kubernetes/REQUIREMENTS.md (KUB).
// They render the definition offline with helmfile and inspect the result; no cluster is contacted.
import assert from 'node:assert/strict';

import { describe, test } from 'vitest';
import { z } from 'zod';

import {
  BROKER_CLUSTER,
  DATABASE_CLUSTER,
  DEPLOYMENT,
  NAMESPACE,
  NETWORK_POLICY,
  POD_DISRUPTION_BUDGET,
  RESOURCE_DEFINITION,
  SERVICE,
  STATEFUL_SET,
  VOLUME_CLAIM,
  WORKER_DEPLOYMENT,
  type Container,
  type KubernetesObject,
  type PodSpec,
} from './objects.ts';
import {
  applicationOf,
  containersOf,
  environments,
  ofKind,
  ofRelease,
  podsOf,
  releasesOf,
  render,
  renderReleases,
  template,
  WITH_BACKUP,
  WITH_BILLING,
  WITH_WORKER,
} from './render.ts';

/** Everything the definition can run today. */
const COMPLETE = {
  ...WITH_WORKER,
  'services.temporal.mode': 'in-cluster',
  'services.temporal.webInterface': 'true',
  'services.redis.mode': 'in-cluster',
  'services.rabbitmq.mode': 'in-cluster',
  ...WITH_BACKUP,
  ...WITH_BILLING,
};

/** Whether every label a selector asks for is on the Pod. */
const selects = (
  selector: Readonly<Record<string, string>>,
  labels: Readonly<Record<string, string>>,
) => Object.entries(selector).every(([key, value]) => labels[key] === value);

/** Temporal in the cluster keeps its work in the PostgreSQL there, so with the database outside it is attached too. */
const OUTSIDE_DATABASE = {
  'services.postgres.mode': 'external',
  'services.temporal.mode': 'external',
  'services.temporal.external.address': 'temporal.spec.example:7233',
  'services.temporal.external.historyRetention': '72h',
};

const RESTRICTED_VOLUMES = new Set([
  'configMap',
  'csi',
  'downwardAPI',
  'emptyDir',
  'ephemeral',
  'persistentVolumeClaim',
  'projected',
  'secret',
]);
/** What the restricted Pod Security Standard refuses in a Pod (Kubernetes, Pod Security Standards). */
function refusedByRestricted(pod: PodSpec): string[] {
  const ofContainer = ({ name, ports, securityContext: own }: Container) => {
    const either = { ...pod.securityContext, ...own };
    return Object.entries({
      'does not require a nonroot user': either.runAsNonRoot !== true,
      'runs as root': either.runAsUser === 0,
      'has no seccomp profile': !['RuntimeDefault', 'Localhost'].includes(
        either.seccompProfile?.type ?? '',
      ),
      'is privileged': own?.privileged === true,
      'may gain privileges': own?.allowPrivilegeEscalation !== false,
      'keeps capabilities': !own?.capabilities?.drop.includes('ALL'),
      'adds capabilities': own?.capabilities?.add.some(
        (capability) => capability !== 'NET_BIND_SERVICE',
      ),
      'uses a host port': ports.some((port) => port.hostPort !== undefined),
    })
      .filter(([, refused]) => refused)
      .map(([reason]) => `${name} ${reason}`);
  };
  const volumes = pod.volumes
    .flatMap((volume) => Object.keys(volume))
    .filter((key) => key !== 'name' && !RESTRICTED_VOLUMES.has(key))
    .map((type) => `uses a ${type} volume`);
  const host =
    pod.hostNetwork || pod.hostPID || pod.hostIPC
      ? ['shares a namespace of the host']
      : [];
  return [...host, ...volumes, ...containersOf(pod).flatMap(ofContainer)];
}

test.each([
  ['in-cluster', {}, [true, true]],
  ['external', OUTSIDE_DATABASE, [false, false]],
])(
  'KUB-4 a platform service renders resources only in the cluster, none when attached from outside: %s',
  (_mode, values, rendered) => {
    const objects = render(values);
    assert.deepEqual(
      ['cloudnative-pg', 'postgres'].map(
        (release) => ofRelease(objects, release).length > 0,
      ),
      rendered,
    );
  },
);

test('KUB-4 the applications receive the same keys for an in-cluster or external store', () => {
  const keysOf = (objects: readonly KubernetesObject[]) =>
    [...applicationOf(objects, 'api').env.keys()].sort();
  assert.deepEqual(keysOf(render(OUTSIDE_DATABASE)), keysOf(render()));
});

/** Certificates that other people's browsers trust, as a hosted environment has them. */
const PUBLIC = { 'tls.localCa': 'false', ...WITH_BACKUP };

test('KUB-34 an environment with a certificate that others trust is refused the model stand-in', () => {
  const { status, stderr } = template('kind', PUBLIC);
  assert.notEqual(status, 0);
  assert.match(stderr, /the model stand-in is only for/);
  assert.equal(
    template('kind', { ...PUBLIC, modelStandIn: 'false' }).status,
    0,
  );
});

test('KUB-35 the model stand-in is a release of its own and changes no other', () => {
  // This environment has it switched on.
  const named = render();
  assert.notDeepEqual(ofRelease(named, 'model-stand-in'), []);
  assert.deepEqual(
    named.filter(
      (object) => !ofRelease(named, 'model-stand-in').includes(object),
    ),
    render({ modelStandIn: 'false' }),
  );
});

test.each(['in-cluster', 'somewhere'])(
  'KUB-33 object storage is attached or off; asked for %s, rendering refuses',
  (mode) => {
    const { status, stderr } = template('kind', {
      'services.objectStorage.mode': mode,
    });
    assert.notEqual(status, 0);
    assert.match(stderr, /object storage does not run in the cluster/);
  },
);

test.each([
  ['postgres', {}],
  ['temporal', WITH_WORKER],
  ['objectStorage', WITH_WORKER],
])(
  'KUB-5 an application without its backing service refuses to render, naming the service: %s',
  (service, values) => {
    const { status, stderr } = template('kind', {
      ...values,
      [`services.${service}.mode`]: 'disabled',
    });
    assert.notEqual(status, 0);
    assert.match(stderr, new RegExp(`needs ${service}: set services.`));
  },
);

test.each([
  ['spec-test-class', 'spec-test-class'],
  ['', undefined],
])(
  'KUB-7 volumes use the named StorageClass, or the default when none is named: "%s"',
  (storageClass, requested) => {
    const objects = render({ storageClass });
    const classes = [
      ...ofKind(objects, VOLUME_CLAIM).map(({ spec }) => spec.storageClassName),
      ...ofKind(objects, STATEFUL_SET).flatMap(({ spec }) =>
        spec.volumeClaimTemplates.map((claim) => claim.spec.storageClassName),
      ),
      ...ofKind(objects, DATABASE_CLUSTER).map(
        ({ spec }) => spec.storage.storageClass,
      ),
    ];
    assert.ok(classes.length > 0, 'the composition has persistent volumes');
    assert.deepEqual([...new Set(classes)], [requested]);
  },
);

test.each([
  ['false', true],
  ['true', false],
])(
  'KUB-8 Gateway API CRDs are installed unless the cluster provides them: provided %s',
  (provided, installed) => {
    const definitions = ofKind(
      render({ 'gatewayApi.provided': provided }),
      RESOURCE_DEFINITION,
    );
    assert.equal(
      definitions.some(
        ({ spec }) => spec.group === 'gateway.networking.k8s.io',
      ),
      installed,
    );
  },
);

test.each(['ClusterIP', 'NodePort', 'LoadBalancer'])(
  'KUB-10 the Gateway exposure is a value: %s',
  (type) => {
    const services = ofKind(
      ofRelease(render({ 'gateway.service.type': type }), 'traefik'),
      SERVICE,
    );
    assert.deepEqual(
      services.map(({ spec }) => spec.type),
      [type],
    );
  },
);

test.each(['postgres', 'redis', 'rabbitmq', 'temporal', 'telemetry'])(
  'KUB-4 a backing service set to in-cluster is deployed in the cluster: %s',
  (service) => {
    const releases = releasesOf({
      ...COMPLETE,
      [`services.${service}.mode`]: 'in-cluster',
    }).map(({ name }) => name);
    assert.ok(releases.includes(service), releases.join());
  },
);
test('KUB-5 billing without a broker refuses to render, naming it', () => {
  const { status, stderr } = template('kind', {
    ...WITH_BILLING,
    'services.rabbitmq.mode': 'disabled',
  });
  assert.notEqual(status, 0);
  assert.match(stderr, /billing needs rabbitmq/);
});
// Helmfile previews every release before it installs the first, and the cluster refuses the preview of
// a resource whose kind only an earlier release brings.
test('KUB-12 on an empty cluster no preview is checked against a CRD that is not there yet', () => {
  const custom = new Set(
    ofKind(render(COMPLETE), RESOURCE_DEFINITION).map(({ spec }) => spec.group),
  );
  const checked = releasesOf(COMPLETE)
    .filter(({ disableValidationOnInstall }) => !disableValidationOnInstall)
    .map(({ name }) => name);
  assert.ok(custom.size > 0 && checked.length > 0);
  assert.deepEqual(
    renderReleases(checked, COMPLETE)
      .filter(({ apiVersion }) => custom.has(apiVersion.split('/')[0] ?? ''))
      .map(({ kind, metadata }) => `${kind}/${metadata.name}`),
    [],
  );
});

// Helm takes a resource of an operator for ready as soon as it exists.
test.each([
  [
    'the database, before the migration',
    'storyhand-migration',
    { 'services.postgres.mode': 'in-cluster' },
    [
      [
        'postgres',
        'database/storyhand',
        '--for=jsonpath={.status.applied}=true',
      ],
    ],
  ],
  [
    'no database that is attached from outside',
    'storyhand-migration',
    OUTSIDE_DATABASE,
    [],
  ],
  [
    'the databases of Temporal, before its tables',
    'temporal',
    { 'services.temporal.mode': 'in-cluster' },
    [
      [
        'postgres',
        'database/temporal',
        '--for=jsonpath={.status.applied}=true',
      ],
      [
        'postgres',
        'database/temporal-visibility',
        '--for=jsonpath={.status.applied}=true',
      ],
    ],
  ],
  [
    'the certificate, before the applications',
    'storyhand',
    {},
    [['edge', 'certificate/storyhand-tls', '--for=condition=Ready']],
  ],
])('KUB-15 an apply waits for %s', (_what, name, values, expected) => {
  const release = releasesOf(values).find((one) => one.name === name);
  const before = (release?.hooks ?? []).filter(({ events }) =>
    events.includes('presync'),
  );
  const waits = before.map(({ events, command, args }) => {
    assert.deepEqual(events, ['presync']);
    assert.equal(command, 'kubectl');
    const [context, namespace, verb, target, condition, timeout] = args;
    assert.match(context ?? '', /^--context=./);
    assert.equal(verb, 'wait');
    assert.match(timeout ?? '', /^--timeout=\d+s$/);
    return [namespace?.replace('--namespace=', ''), target, condition];
  });
  assert.deepEqual(waits, expected);
});

test('KUB-32 a failed update of the applications is put back; a failed migration stays to be read', () => {
  const undone = releasesOf()
    .filter(({ name }) => name.startsWith('storyhand'))
    .map(({ name, atomic }) => [name, atomic]);
  assert.deepEqual(undone, [
    ['storyhand-migration', false],
    ['storyhand', true],
  ]);
});

test('KUB-37 an update waits for the Worker to be current in Temporal, and is put back when it is not', () => {
  const releases = releasesOf(WITH_WORKER);
  const applications = releases.find(({ name }) => name === 'storyhand');
  // Helm 4 waits for the resource's `Ready`, which the controller sets once its build is current.
  assert.ok(applications?.atomic);
  // Helmfile writes a needed release with the context in front of it.
  assert.ok(
    applications.needs.some((need) =>
      need.endsWith('/worker-controller/worker-controller'),
    ),
  );
  assert.ok(releases.some(({ name }) => name === 'worker-controller-crds'));
  assert.equal(
    ofKind(ofRelease(render(WITH_WORKER), 'storyhand'), WORKER_DEPLOYMENT)
      .length,
    1,
  );
});

// Helm takes a resource that it has just created, and that has no status yet, for ready.
test.each([
  [
    '1',
    [
      [
        'kubectl',
        '--context=<the release’s>',
        '--namespace=storyhand',
        'wait',
        'workerdeployments.temporal.io/worker',
        '--for=condition=Ready',
        '--timeout=600s',
      ],
    ],
  ],
  ['0', []],
])(
  'KUB-37 an apply fails unless the Worker that it created becomes current: %s workers',
  (workers, expected) => {
    const release = releasesOf({ 'replicas.worker': workers }).find(
      ({ name }) => name === 'storyhand',
    );
    // Helmfile writes a needed release with the context in front of it.
    const context = release?.needs[0]?.split('/')[0];
    assert.ok(context);
    assert.deepEqual(
      release.hooks
        .filter(({ events }) => events.includes('postsync'))
        .map(({ command, args }) => [
          command,
          ...args.map((arg) =>
            arg === `--context=${context}` ? '--context=<the release’s>' : arg,
          ),
        ]),
      expected,
    );
  },
);

const rbac = z.object({
  rules: z
    .array(
      z.object({ resources: z.array(z.string()), verbs: z.array(z.string()) }),
    )
    .default([]),
  roleRef: z.object({ kind: z.string(), name: z.string() }).optional(),
});

test('KUB-38 the controller of Worker versions acts only in the namespace of the applications', () => {
  const objects = ofRelease(render(COMPLETE), 'worker-controller');
  const of = (kind: string) =>
    objects
      .filter((object) => object.kind === kind)
      .map((object) => ({ ...object.metadata, ...rbac.parse(object) }));
  // Outside its own namespace it is bound by a Role in the applications' namespace alone,
  const bound = of('RoleBinding').map(({ namespace }) => namespace);
  assert.ok(bound.includes('storyhand'), bound.join());
  assert.deepEqual(
    of('Role')
      .filter(({ rules }) =>
        rules.some(({ resources }) => resources.includes('secrets')),
      )
      .map(({ namespace }) => namespace),
    ['storyhand'],
  );
  // and across the cluster it may only read its own namespace and ask who may do what.
  const everywhere = of('ClusterRoleBinding').map(
    ({ roleRef }) => roleRef?.name,
  );
  assert.deepEqual(
    of('ClusterRole')
      .filter(({ name }) => everywhere.includes(name))
      .flatMap(({ rules }) => rules.flatMap(({ resources }) => resources))
      .sort(),
    ['namespaces', 'subjectaccessreviews'],
  );
  const { container } = applicationOf(objects, 'worker-controller-manager');
  assert.equal(
    container.env.find((one) => one.name === 'WATCH_NAMESPACES')?.value,
    'storyhand',
  );
});

test('KUB-25 the controller of Worker versions admits only the call that checks its resources', () => {
  const admitted = ofKind(render(COMPLETE), NETWORK_POLICY)
    .filter(
      ({ metadata, spec }) =>
        metadata.namespace === 'worker-controller' && spec.ingress.length > 0,
    )
    .map(({ spec }) => spec.ingress);
  assert.deepEqual(admitted, [[{ ports: [{ port: 9443 }] }]]);
});

test('KUB-39 the operator of the broker acts only in the namespace of the broker', () => {
  const objects = renderReleases(['rabbitmq-operator'], {
    'services.rabbitmq.mode': 'in-cluster',
  });
  const bound = z.object({ roleRef: z.object({ name: z.string() }) });
  // Across the cluster it is bound only to what lets others read a binding, which grants it nothing.
  assert.deepEqual(
    objects.filter(({ kind }) => kind === 'ClusterRoleBinding'),
    [],
  );
  const own = objects
    .filter((object) => object.kind === 'RoleBinding')
    .map((object) => [
      bound.parse(object).roleRef.name,
      object.metadata.namespace,
    ]);
  assert.deepEqual(own.sort(), [
    ['rabbitmq-cluster-leader-election-role', 'rabbitmq-system'],
    ['rabbitmq-cluster-operator-role', 'rabbitmq'],
  ]);
  const [deployment] = ofKind(objects, DEPLOYMENT);
  const env = deployment?.spec.template.spec.containers[0]?.env ?? [];
  assert.equal(
    env.find(({ name }) => name === 'OPERATOR_SCOPE_NAMESPACE')?.value,
    'rabbitmq',
  );
});

test.todo(
  'KUB-19 a smoke check reaches Web, the API and the migrated database',
);
test.todo('KUB-21 a teardown asks for the environment and the context by name');
test.todo(
  'KUB-29 an environment is accepted only on a demonstrated journey, refused to another participant',
);
test.todo(
  'KUB-30 more connections than the database accepts refuse to render, with both numbers',
);

describe.each(environments)('every workload of the %s environment', (name) => {
  const objects = () => render(COMPLETE, name);
  const containers = () =>
    podsOf(objects()).flatMap(({ owner, pod }) =>
      containersOf(pod).map((container) => ({
        where: `${owner} ${container.name}`,
        ...container,
      })),
    );
  const clusters = () => ofKind(objects(), DATABASE_CLUSTER);
  const brokers = () => ofKind(objects(), BROKER_CLUSTER);

  test('KUB-9 every image is referenced by digest and pulled from a registry', () => {
    const images = [
      ...containers().map(({ where, image }) => ({ where, image })),
      ...clusters().map(({ spec }) => ({
        where: 'the database cluster',
        image: spec.imageName,
      })),
      ...brokers().map(({ spec }) => ({
        where: 'the message broker',
        image: spec.image,
      })),
    ];
    for (const { where, image } of images) {
      assert.match(image, /^[^/]+\/.+@sha256:[0-9a-f]{64}$/, where);
    }
    for (const { where, imagePullPolicy } of containers()) {
      assert.notEqual(imagePullPolicy, 'Never', where);
    }
  });

  test('KUB-20 volume claims and database clusters are kept when their release is removed', () => {
    const durable = [...ofKind(objects(), VOLUME_CLAIM), ...clusters()];
    assert.ok(durable.length > 0);
    for (const { metadata } of durable) {
      assert.equal(
        metadata.annotations['helm.sh/resource-policy'],
        'keep',
        metadata.name,
      );
    }
  });

  test('KUB-22 every namespace enforces the restricted Pod Security Standard', () => {
    const namespaces = ofKind(objects(), NAMESPACE);
    assert.ok(namespaces.length > 0, 'the definition renders its namespaces');
    for (const { metadata } of namespaces) {
      assert.equal(
        metadata.labels['pod-security.kubernetes.io/enforce'],
        'restricted',
        metadata.name,
      );
    }
  });

  test('KUB-22 every Pod is admitted by the restricted standard', () => {
    const pods = podsOf(objects());
    assert.ok(pods.length > 0);
    for (const { owner, pod } of pods) {
      assert.deepEqual(refusedByRestricted(pod), [], owner);
    }
  });

  test('KUB-23 every container declares CPU and memory requests and a memory limit', () => {
    const declared = [
      ...containers(),
      ...clusters().map(({ spec }) => ({
        where: 'the database cluster',
        resources: spec.resources,
      })),
    ];
    for (const { where, resources } of declared) {
      assert.ok(resources?.requests?.cpu, `${where} cpu request`);
      assert.ok(resources.requests.memory, `${where} memory request`);
      assert.ok(resources.limits?.memory, `${where} memory limit`);
    }
  });

  test('KUB-24 every container behind a Service has a readiness probe', () => {
    const services = ofKind(objects(), SERVICE).filter(
      ({ spec }) => Object.keys(spec.selector).length > 0,
    );
    const served = podsOf(objects()).filter(({ namespace, labels }) =>
      services.some(
        ({ metadata, spec }) =>
          (metadata.namespace ?? namespace) === namespace &&
          selects(spec.selector, labels),
      ),
    );
    assert.ok(served.length > 0);
    for (const { owner, pod } of served) {
      for (const { name: container, readinessProbe } of pod.containers) {
        assert.ok(readinessProbe, `${owner} ${container} readiness probe`);
      }
    }
  });

  test('KUB-25 every namespace denies ingress by default', () => {
    const closed = ofKind(objects(), NETWORK_POLICY)
      .filter(
        ({ spec }) =>
          Object.keys(spec.podSelector).length === 0 &&
          spec.policyTypes.includes('Ingress') &&
          spec.ingress.length === 0,
      )
      .map(({ metadata }) => metadata.namespace);
    for (const { metadata } of ofKind(objects(), NAMESPACE)) {
      assert.ok(closed.includes(metadata.name), metadata.name);
    }
  });

  test('KUB-26 every workload with more than one replica has a PodDisruptionBudget', () => {
    const twice = render(
      {
        ...COMPLETE,
        'replicas.web': '2',
        'replicas.api': '2',
        'replicas.worker': '2',
      },
      name,
    );
    const budgets = ofKind(twice, POD_DISRUPTION_BUDGET);
    const replicated = [
      ...ofKind(twice, DEPLOYMENT),
      ...ofKind(twice, STATEFUL_SET),
      ...ofKind(twice, WORKER_DEPLOYMENT).map(({ metadata, spec }) => ({
        metadata,
        spec: spec.deployment,
      })),
    ].filter(({ spec }) => spec.replicas > 1);
    assert.deepEqual(replicated.map(({ metadata }) => metadata.name).sort(), [
      'api',
      'web',
      'worker',
    ]);
    for (const { metadata, spec } of replicated) {
      const covered = budgets.some(
        (budget) =>
          budget.metadata.namespace === metadata.namespace &&
          selects(
            budget.spec.selector.matchLabels,
            spec.template.metadata.labels,
          ),
      );
      assert.ok(covered, metadata.name);
    }
    for (const { metadata, spec } of budgets) {
      assert.equal(spec.maxUnavailable, 1, metadata.name);
    }
  });
});
