import assert from 'node:assert/strict';
import { test } from 'vitest';
import { RELEASE_S3_NAMESPACE } from '../release-install.mjs';
import { readPlatformProfile } from '../../common/profile.mjs';
import { RELEASE_API_PORT } from '../../../clusters/kind/manager/config.mjs';
import { RELEASE_BASELINE_NAMESPACE } from '../../common/commands.mjs';
import {
  observeObjectStorageChain,
  observeObjectStorageHistory,
} from '../providers/seaweedfs/observe.mjs';

const DEPLOYMENT_NAME = 'object-store';
const PVC_NAME = 'object-store-data';
const RELEASE_S3_CONTEXT = readPlatformProfile('release').contextName;

const CHAIN_HOST_PATH = '/var/lib/kind/offscreen/pv-uid-pv';
const CHAIN_PV_NAME = 'pv-uid-pv';
const CHAIN_POD_IP = '10.42.0.55';
const CHAIN_SECRET_VALUE = 'c3VwZXItc2VjcmV0LWJ5dGVz';

const DEFAULT_CHAIN_UIDS = {
  kubeSystem: 'uid-kube-system',
  namespace: 'uid-ns',
  deployment: 'uid-deploy',
  replicaSet: 'uid-rs',
  pod: 'uid-pod',
  pvc: 'uid-pvc',
  pv: 'uid-pv',
};

/**
 * @param {'native' | 'legacy-release'} mode
 */
function buildChainContainerEnv(mode) {
  const env = [
    {
      name: 'AWS_ACCESS_KEY_ID',
      valueFrom: {
        secretKeyRef: { name: 'object-store-s3', key: 'access-key-id' },
      },
    },
    {
      name: 'AWS_SECRET_ACCESS_KEY',
      valueFrom: {
        secretKeyRef: { name: 'object-store-s3', key: 'secret-access-key' },
      },
    },
  ];
  if (mode === 'legacy-release') {
    env.push({ name: 'S3_BUCKET', value: 'lab-objects' });
  }
  return env;
}

/**
 * @param {object} [options]
 */
function buildChainPodSpec(options = {}) {
  const {
    mode = 'native',
    envFrom = false,
    initContainer = false,
    extraContainer = false,
    extraEnv = false,
  } = options;
  const env = buildChainContainerEnv(mode);
  if (extraEnv) {
    env.push({ name: 'S3_BUCKET', value: 'lab-objects' });
  }
  const containers = [
    {
      name: 'seaweedfs',
      image: 'docker.io/chrislusf/seaweedfs:4.54',
      args: ['mini', '-dir=/data'],
      ...(mode === 'native'
        ? { ports: [{ name: 's3', containerPort: 8333 }] }
        : {}),
      env,
      securityContext: {
        allowPrivilegeEscalation: false,
        capabilities: { drop: ['ALL'] },
      },
      resources: {
        requests: { cpu: '50m', memory: '128Mi' },
        limits: { cpu: '500m', memory: '768Mi' },
      },
      volumeMounts: [{ name: 'data', mountPath: '/data' }],
    },
  ];
  if (extraContainer) {
    containers.push({ name: 'sidecar', image: 'busybox:latest' });
  }
  return {
    automountServiceAccountToken: false,
    enableServiceLinks: false,
    envFrom: envFrom ? [{ secretRef: { name: 'object-store-s3' } }] : undefined,
    securityContext: {
      runAsNonRoot: true,
      runAsUser: 1000,
      runAsGroup: 1000,
      fsGroup: 1000,
      seccompProfile: { type: 'RuntimeDefault' },
    },
    initContainers: initContainer
      ? [{ name: 'init', image: 'busybox:latest' }]
      : [],
    containers,
    volumes: [
      {
        name: 'data',
        persistentVolumeClaim: { claimName: 'object-store-data' },
      },
    ],
  };
}

/**
 * @param {string} mountRoot
 * @param {string} mountPoint
 * @param {string} options
 */
function mountinfoLine(mountRoot, mountPoint = '/data', options = 'rw') {
  return `99 1 0:1 ${mountRoot} ${mountPoint} ${options} - ext4 /dev/sda1 rw`;
}

/**
 * @param {object} [options]
 */
function buildChainState(options = {}) {
  const mode = options.mode ?? 'native';
  const uids = { ...DEFAULT_CHAIN_UIDS, ...options.uids };
  const namespace = RELEASE_S3_NAMESPACE;
  const hostPath = options.hostPath ?? CHAIN_HOST_PATH;
  const pvName = options.pvName ?? CHAIN_PV_NAME;
  const podIp = options.podIp ?? CHAIN_POD_IP;
  const ownerLabels = {
    app: 'object-store',
    'offscreen.rpg/lab': 'disposable',
  };
  const podSpec = buildChainPodSpec({
    mode,
    envFrom: options.envFrom,
    initContainer: options.initContainer,
    extraContainer: options.extraContainer,
    extraEnv: options.extraEnv,
  });
  const pvcUid = options.pvcClaimRefUid ?? uids.pvc;
  const endpointTargetUid = options.endpointTargetUid ?? uids.pod;
  const secretKeys = options.secretKeys ?? {
    'access-key-id': CHAIN_SECRET_VALUE,
    'secret-access-key': CHAIN_SECRET_VALUE,
  };
  const mountRoot = options.mountRoot ?? hostPath;
  const mountOptions = options.mountOptions ?? 'rw';
  const mountinfo = options.onlyRootMount
    ? mountinfoLine('/', '/', mountOptions)
    : (options.mountinfo ??
      [
        mountinfoLine('/', '/', 'rw'),
        mountinfoLine(mountRoot, '/data', mountOptions),
      ].join('\n'));

  const deployment = {
    metadata: {
      name: DEPLOYMENT_NAME,
      namespace,
      uid: uids.deployment,
      generation: 2,
      labels: ownerLabels,
    },
    spec: {
      replicas: 1,
      strategy: { type: 'Recreate' },
      selector: { matchLabels: { app: 'object-store' } },
      template: {
        metadata: { labels: ownerLabels },
        spec: podSpec,
      },
    },
    status: {
      observedGeneration: 2,
      readyReplicas: 1,
      availableReplicas: 1,
    },
  };

  const podOwner =
    options.podOwnerKind === 'Deployment'
      ? {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          name: DEPLOYMENT_NAME,
          uid: uids.deployment,
          controller: true,
        }
      : {
          apiVersion: 'apps/v1',
          kind: 'ReplicaSet',
          name: 'object-store-rs',
          uid: uids.replicaSet,
          controller: true,
        };

  return {
    namespace,
    uids,
    hostPath,
    pvName,
    mountinfo,
    deployment,
    replicaSet: {
      metadata: {
        name: 'object-store-rs',
        namespace,
        uid: uids.replicaSet,
        labels: { app: 'object-store' },
        ownerReferences: [
          {
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            name: DEPLOYMENT_NAME,
            uid: uids.deployment,
            controller: true,
          },
        ],
      },
      status: { readyReplicas: 1 },
    },
    pod: {
      metadata: {
        name: 'object-store-pod',
        namespace,
        uid: uids.pod,
        ownerReferences: [podOwner],
      },
      spec: podSpec,
      status: {
        phase: 'Running',
        podIP: podIp,
        conditions: [{ type: 'Ready', status: 'True' }],
      },
    },
    service: {
      metadata: { name: DEPLOYMENT_NAME, namespace },
      spec: {
        type: 'ClusterIP',
        selector: { app: 'object-store' },
        ports: [{ name: 's3', port: 8333, targetPort: 's3' }],
      },
    },
    endpointSlice: {
      metadata: {
        name: 'object-store-slice',
        namespace,
        labels: { 'kubernetes.io/service-name': 'object-store' },
      },
      endpoints: [
        {
          addresses: [podIp],
          conditions: {
            ready: options.endpointReady !== false,
            serving: options.endpointReady !== false,
            terminating: false,
          },
          targetRef: {
            kind: 'Pod',
            name: 'object-store-pod',
            uid: endpointTargetUid,
          },
        },
      ],
    },
    pvc: {
      metadata: {
        name: PVC_NAME,
        namespace,
        uid: uids.pvc,
        labels: ownerLabels,
      },
      spec: {
        accessModes: ['ReadWriteOnce'],
        volumeMode: 'Filesystem',
        storageClassName: 'local-path',
        resources: { requests: { storage: '2Gi' } },
        volumeName: pvName,
      },
      status: { phase: 'Bound' },
    },
    pv: {
      metadata: { name: pvName, uid: uids.pv },
      spec: {
        capacity: { storage: '2Gi' },
        accessModes: ['ReadWriteOnce'],
        volumeMode: 'Filesystem',
        hostPath: { path: hostPath },
        claimRef: {
          namespace,
          name: PVC_NAME,
          uid: pvcUid,
        },
      },
      status: { phase: 'Bound' },
    },
    secret: {
      metadata: {
        name: 'object-store-s3',
        namespace,
        labels: ownerLabels,
      },
      data: { ...secretKeys },
    },
    kubeSystem: {
      metadata: { name: 'kube-system', uid: uids.kubeSystem },
    },
    targetNamespace: {
      metadata: { name: namespace, uid: uids.namespace },
    },
  };
}

/**
 * @param {string[]} args
 * @param {ReturnType<typeof buildChainState>} chain
 */
function answerChainKubectl(args, chain) {
  const getIndex = args.indexOf('get');
  if (getIndex < 0) {
    return null;
  }
  const resource = args[getIndex + 1];
  const name =
    args[getIndex + 2] === '-n' ? args[getIndex + 4] : args[getIndex + 2];

  if (resource === 'namespace' && name === 'kube-system') {
    return { ok: true, status: 0, stdout: JSON.stringify(chain.kubeSystem) };
  }
  if (resource === 'namespace' && name === chain.namespace) {
    return {
      ok: true,
      status: 0,
      stdout: JSON.stringify(chain.targetNamespace),
    };
  }
  if (resource === 'deployment' && name === DEPLOYMENT_NAME) {
    return { ok: true, status: 0, stdout: JSON.stringify(chain.deployment) };
  }
  if (resource === 'replicaset') {
    return {
      ok: true,
      status: 0,
      stdout: JSON.stringify({
        items: chain.replicaSets ?? [chain.replicaSet],
      }),
    };
  }
  if (resource === 'pods') {
    return {
      ok: true,
      status: 0,
      stdout: JSON.stringify({ items: [chain.pod] }),
    };
  }
  if (resource === 'service' && name === DEPLOYMENT_NAME) {
    return { ok: true, status: 0, stdout: JSON.stringify(chain.service) };
  }
  if (resource === 'endpointslices.discovery.k8s.io') {
    return {
      ok: true,
      status: 0,
      stdout: JSON.stringify({ items: [chain.endpointSlice] }),
    };
  }
  if (resource === 'pvc' && name === PVC_NAME) {
    return { ok: true, status: 0, stdout: JSON.stringify(chain.pvc) };
  }
  if (resource === 'pv' && name === chain.pvName) {
    return { ok: true, status: 0, stdout: JSON.stringify(chain.pv) };
  }
  if (resource === 'secret' && name === 'object-store-s3') {
    return { ok: true, status: 0, stdout: JSON.stringify(chain.secret) };
  }
  return null;
}

const NATIVE_VALUES_YAML = `mode: release
namespace: lab-objects
storageClass: local-path
`;
const NATIVE_CHART_ID = 'platform-object-storage-seaweedfs-0.1.0';

const HELM_RELEASE_ANNOTATIONS = {
  'meta.helm.sh/release-name': 'object-store',
  'meta.helm.sh/release-namespace': RELEASE_S3_NAMESPACE,
};

/**
 * @param {string} [image]
 */
function buildNativeManifest(image = 'docker.io/chrislusf/seaweedfs:4.54') {
  const podSpec = buildChainPodSpec();
  podSpec.containers[0].image = image;
  const metadata = (name, annotations = HELM_RELEASE_ANNOTATIONS) => ({
    name,
    namespace: RELEASE_S3_NAMESPACE,
    labels: {
      app: 'object-store',
      'offscreen.rpg/lab': 'disposable',
      'app.kubernetes.io/managed-by': 'Helm',
    },
    annotations: { ...annotations },
  });
  const docs = [
    {
      apiVersion: 'v1',
      kind: 'PersistentVolumeClaim',
      metadata: metadata(PVC_NAME, {
        ...HELM_RELEASE_ANNOTATIONS,
        'helm.sh/resource-policy': 'keep',
      }),
      spec: {
        accessModes: ['ReadWriteOnce'],
        volumeMode: 'Filesystem',
        storageClassName: 'local-path',
        resources: { requests: { storage: '2Gi' } },
      },
    },
    {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: metadata(DEPLOYMENT_NAME),
      spec: {
        replicas: 1,
        strategy: { type: 'Recreate' },
        selector: { matchLabels: { app: 'object-store' } },
        template: {
          metadata: {
            labels: { app: 'object-store', 'offscreen.rpg/lab': 'disposable' },
          },
          spec: podSpec,
        },
      },
    },
    {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: metadata(DEPLOYMENT_NAME),
      spec: {
        type: 'ClusterIP',
        selector: { app: 'object-store' },
        ports: [{ name: 's3', port: 8333, targetPort: 's3' }],
      },
    },
  ];
  return docs.map((doc) => JSON.stringify(doc)).join('\n---\n');
}

const NATIVE_MANIFEST = buildNativeManifest();

/**
 * @param {string} contextName
 */
function buildMinifiedKubeConfig(contextName) {
  return {
    contexts: [
      { name: contextName, context: { cluster: 'kind-offscreen-release' } },
    ],
    clusters: [
      {
        name: 'kind-offscreen-release',
        cluster: { server: `https://127.0.0.1:${RELEASE_API_PORT}` },
      },
    ],
  };
}

/**
 * @param {{
 *   historyAbsent?: boolean,
 *   targetNamespaceAbsent?: boolean,
 *   helmListFail?: boolean,
 *   helmListEmptyStdout?: boolean,
 *   helmListMalformed?: boolean,
 *   helmStorageNames?: string[],
 *   revision?: number,
 *   releaseStatus?: string,
 *   valuesYaml?: string,
 *   manifestYaml?: string,
 *   deployReady?: boolean,
 *   chainEnabled?: boolean,
 *   chainState?: ReturnType<typeof buildChainState>,
 * }} [options]
 */
function createHistoryMockRun(options = {}) {
  const {
    historyAbsent = false,
    targetNamespaceAbsent = true,
    helmListFail = false,
    helmListEmptyStdout = false,
    helmListMalformed = false,
    helmStorageNames = [],
    revision = 1,
    releaseStatus = 'deployed',
    valuesYaml = NATIVE_VALUES_YAML,
    manifestYaml = NATIVE_MANIFEST,
    deployReady = false,
    chainEnabled = false,
    chainState = buildChainState(),
  } = options;
  const calls = [];
  const deployBody = {
    metadata: {
      name: DEPLOYMENT_NAME,
      namespace: RELEASE_S3_NAMESPACE,
      labels: { app: 'object-store', 'offscreen.rpg/lab': 'disposable' },
    },
    status: { availableReplicas: 1, readyReplicas: 1 },
  };

  const helmRelease = [
    {
      name: DEPLOYMENT_NAME,
      namespace: RELEASE_S3_NAMESPACE,
      revision: String(revision),
      status: releaseStatus,
      chart: NATIVE_CHART_ID,
    },
  ];

  /** @type {import('../../common/commands.mjs').runPlatformCommand} */
  const run = (command, args, runOptions = {}) => {
    calls.push({ command, args, runOptions });

    if (command === 'kind' && args[0] === 'get' && args[1] === 'clusters') {
      return { ok: true, status: 0, stdout: 'offscreen-release\n' };
    }

    if (
      command === 'kubectl' &&
      args.includes('config') &&
      args.includes('view')
    ) {
      return {
        ok: true,
        status: 0,
        stdout: JSON.stringify(buildMinifiedKubeConfig(RELEASE_S3_CONTEXT)),
      };
    }

    if (command === 'kubectl' && args.includes('exec') && chainEnabled) {
      return { ok: true, status: 0, stdout: chainState.mountinfo };
    }

    if (command === 'kubectl' && args.includes('get')) {
      if (chainEnabled) {
        const chainAnswer = answerChainKubectl(args, chainState);
        if (chainAnswer) {
          return chainAnswer;
        }
      }
      const getIndex = args.indexOf('get');
      const resource = args[getIndex + 1];
      const name =
        args[getIndex + 2] === '-n' ? args[getIndex + 4] : args[getIndex + 2];
      if (resource === 'namespace' && name === RELEASE_BASELINE_NAMESPACE) {
        return {
          ok: true,
          status: 0,
          stdout: JSON.stringify({
            metadata: {
              name: RELEASE_BASELINE_NAMESPACE,
              uid: 'release-baseline-uid',
              labels: { 'offscreen.rpg/lab': 'disposable' },
            },
          }),
        };
      }
      if (resource === 'namespace' && name === RELEASE_S3_NAMESPACE) {
        if (targetNamespaceAbsent) {
          return { ok: true, status: 0, stdout: '' };
        }
        return {
          ok: true,
          status: 0,
          stdout: JSON.stringify({
            metadata: { name: RELEASE_S3_NAMESPACE, uid: 'objects-ns-uid' },
          }),
        };
      }
      if (resource === 'secrets') {
        const names =
          helmStorageNames.length > 0 || historyAbsent
            ? helmStorageNames
            : ['sh.helm.release.v1.object-store.v1'];
        return {
          ok: true,
          status: 0,
          stdout: JSON.stringify({
            items: names.map((secretName) => ({
              metadata: { name: secretName },
            })),
          }),
        };
      }
      if (resource === 'configmaps') {
        return { ok: true, status: 0, stdout: JSON.stringify({ items: [] }) };
      }
      if (
        resource === 'deployment' &&
        name === DEPLOYMENT_NAME &&
        deployReady
      ) {
        return { ok: true, status: 0, stdout: JSON.stringify(deployBody) };
      }
      if (resource === 'pods' && deployReady) {
        return {
          ok: true,
          status: 0,
          stdout: JSON.stringify({
            items: [
              {
                metadata: {
                  name: 'object-store-ready',
                  namespace: RELEASE_S3_NAMESPACE,
                },
                status: { phase: 'Running' },
              },
            ],
          }),
        };
      }
      return { ok: true, status: 0, stdout: '' };
    }

    if (command === 'helm' && args[0] === 'list') {
      if (helmListFail) {
        return {
          ok: false,
          status: 1,
          stdout: helmListEmptyStdout ? '' : '[]',
        };
      }
      if (helmListMalformed) {
        return { ok: true, status: 0, stdout: 'not-json' };
      }
      if (historyAbsent) {
        return { ok: true, status: 0, stdout: '[]' };
      }
      return { ok: true, status: 0, stdout: JSON.stringify(helmRelease) };
    }

    if (command === 'helm' && args[0] === 'get' && args[1] === 'values') {
      return { ok: true, status: 0, stdout: valuesYaml };
    }

    if (command === 'helm' && args[0] === 'get' && args[1] === 'manifest') {
      return { ok: true, status: 0, stdout: manifestYaml };
    }

    if (command === 'helm' && args[0] === 'template') {
      return { ok: true, status: 0, stdout: NATIVE_MANIFEST };
    }

    if (command === 'helm' && args[0] === 'version') {
      return { ok: true, status: 0, stdout: 'v3.14.0+gc9b559d\n' };
    }

    return { ok: false, status: 1, stdout: '', stderr: 'unexpected command' };
  };

  return { run, calls };
}

test('helm list failure classifies object-store history unknown', () => {
  const { run } = createHistoryMockRun({ helmListFail: true });
  const result = observeObjectStorageHistory('release', { run });
  assert.equal(result.state, 'unknown');
  assert.notEqual(result.state, 'absent');
});

test('foreign deployment image refuses native object-store history', () => {
  const { run } = createHistoryMockRun({
    manifestYaml: buildNativeManifest('docker.io/chrislusf/seaweedfs:9.99'),
  });
  const result = observeObjectStorageHistory('release', { run });
  assert.equal(result.state, 'refused');
  assert.match(result.reason, /manifest/i);
});

test('missing secret key refuses and secret values never appear in output', () => {
  const chainState = buildChainState({
    secretKeys: { 'secret-access-key': CHAIN_SECRET_VALUE },
  });
  const { run } = createHistoryMockRun({
    chainEnabled: true,
    chainState,
    targetNamespaceAbsent: false,
  });
  const result = observeObjectStorageChain('release', { run });
  assert.equal(result.state, 'refused');
  assert.doesNotMatch(JSON.stringify(result), /super-secret-bytes/);
  assert.equal(result.admits, false);
});
