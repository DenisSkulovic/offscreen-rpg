// A scripted cluster for the Redis smoke proof: answers each kubectl call, reaches nothing.

import { redisTargetFromProfile } from '../inventory.mjs';
import {
  FLUSH_SENTINEL_KEY,
  RESTART_MARKER_KEY,
  TTL_KEY,
  proofNonceLabelKey,
} from '../smoke-proof.mjs';

export const releaseTarget = redisTargetFromProfile('release');
export const PROOF_NAMESPACE =
  'offscreen-redis-proof-0123456789abcdef0123456789abcdef';
const SERVER_POD = 'redis-abc123';
const SERVER_UID = 'server-uid-1';
const CLIENT_UID = 'client-uid-1';
const DEPLOYMENT_UID = 'deploy-uid';
const SERVICE_UID = 'service-uid';
const CONFIG_UID = 'config-uid';
export const NAMESPACE_UID = 'namespace-uid';
const RUN_ID_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const RUN_ID_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const PROOF_NONCE = '0123456789abcdef0123456789abcdef';
const SERVER_POD_IP = '10.0.0.5';
export const RS_UID = 'rs-uid-1';
const CONTAINER_ID_A = 'docker://hash-a';
const CONTAINER_ID_B = 'docker://hash-b';

/**
 * @param {import('../inventory.mjs').RedisInventoryTarget} _target
 * @param {ReturnType<typeof buildHappyProofRunner>} runner
 */
export function proofDeps(_target, runner) {
  return {
    run: runner.run,
    runWrite: runner.runWrite,
    remainingMs: () => 600_000,
    observeInventory: () => runner.inventory,
    namespaceIdentity: { uid: NAMESPACE_UID },
    proofNonce: PROOF_NONCE,
  };
}

/** @typedef {{
 *   ok: boolean,
 *   status: number | null,
 *   stdout: string,
 *   stderr: string,
 *   timedOut: boolean,
 *   missing?: boolean,
 * }} CmdResult */

export function ok(stdout = '', stderr = '') {
  return {
    ok: true,
    status: 0,
    stdout,
    stderr,
    timedOut: false,
    missing: false,
  };
}

export function fail(status = 1, stderr = 'failed', stdout = '') {
  return {
    ok: false,
    status,
    stdout,
    stderr,
    timedOut: false,
    missing: false,
  };
}

/**
 * @param {import('../inventory.mjs').RedisInventoryTarget} target
 */
export function buildHappyProofRunner(target) {
  /** @type {Array<[string, string[]]>} */
  const commands = [];
  let scaleReplicas = 1;
  let serverPodUid = SERVER_UID;
  let serverRunId = RUN_ID_A;
  let serverContainerId = CONTAINER_ID_A;
  let ttlExists = true;
  let restartExists = 0;
  let flushSentinelExists = false;
  let namespaceAbsent = false;
  const deploymentRv = { value: '101' };
  const namespaceRv = { value: '9001' };

  const inventory = {
    state: 'installed',
    reason: 'compatible',
    snapshot: {},
  };

  const inventoryByType = {
    'deployments.apps': [`deployment.apps/redis`],
    services: ['service/redis'],
    configmaps: ['configmap/redis-config', 'configmap/kube-root-ca.crt'],
    pods: [`pod/${SERVER_POD}`, 'pod/redis-client'],
    'replicasets.apps': ['replicaset.apps/redis-abc'],
    secrets: ['secret/sh.helm.release.v1.redis.v1'],
    serviceaccounts: ['serviceaccount/default'],
  };

  const namespaceJson = () =>
    JSON.stringify({
      metadata: {
        uid: NAMESPACE_UID,
        resourceVersion: namespaceRv.value,
        name: target.namespace,
        labels: { [proofNonceLabelKey('release')]: PROOF_NONCE },
      },
    });

  const serverPodJson = () =>
    JSON.stringify({
      metadata: {
        name: SERVER_POD,
        namespace: target.namespace,
        uid: serverPodUid,
        ownerReferences: [
          {
            kind: 'ReplicaSet',
            name: 'redis-abc',
            uid: RS_UID,
            controller: true,
          },
        ],
      },
      status: {
        podIP: SERVER_POD_IP,
        conditions: [{ type: 'Ready', status: 'True' }],
        containerStatuses: [{ name: 'redis', containerID: serverContainerId }],
      },
    });

  const respondRedisExec = (redisArgs) => {
    const sub = redisArgs[0];
    if (sub === 'PING') {
      if (scaleReplicas === 0) {
        return fail(
          1,
          'Could not connect to Redis at redis:6379: Connection refused',
          '',
        );
      }
      return ok('PONG\n');
    }
    if (sub === 'SET' && redisArgs[1] === TTL_KEY) {
      ttlExists = true;
      return ok('OK\n');
    }
    if (sub === 'SET' && redisArgs[1] === FLUSH_SENTINEL_KEY) {
      flushSentinelExists = true;
      return ok('OK\n');
    }
    if (sub === 'GET' && redisArgs[1] === TTL_KEY) {
      return ok('proof-client-u\n');
    }
    if (sub === 'TTL' && redisArgs[1] === TTL_KEY) {
      return ok('4\n');
    }
    if (sub === 'EXISTS' && redisArgs[1] === TTL_KEY) {
      const value = ttlExists ? 1 : 0;
      if (ttlExists) {
        ttlExists = false;
      }
      return ok(`${value}\n`);
    }
    if (sub === 'EXISTS' && redisArgs[1] === FLUSH_SENTINEL_KEY) {
      return ok(`${flushSentinelExists ? 1 : 0}\n`);
    }
    if (sub === 'EXISTS' && redisArgs[1] === RESTART_MARKER_KEY) {
      return ok(`${restartExists}\n`);
    }
    if (sub === 'SET' && redisArgs[1] === RESTART_MARKER_KEY) {
      restartExists = 1;
      return ok('OK\n');
    }
    if (sub === 'FLUSHALL') {
      flushSentinelExists = false;
      return ok('OK\n');
    }
    if (sub === 'INFO') {
      return ok(`# Server\nredis_version:8.2.1\nrun_id:${serverRunId}\n`);
    }
    return fail(1, `unexpected redis-cli ${sub}`);
  };

  const run = (command, args) => {
    commands.push([command, args]);
    if (command === 'helm' && args[0] === 'history') {
      return ok(JSON.stringify([{ revision: 1, status: 'deployed' }]));
    }
    if (command !== 'kubectl') {
      return fail(1, 'unexpected command');
    }

    if (args.includes('api-resources')) {
      return ok(`${Object.keys(inventoryByType).join('\n')}\n`);
    }

    const getIdx = args.indexOf('get');
    const getType = getIdx >= 0 ? args[getIdx + 1] : '';
    if (getIdx >= 0 && args.includes('name') && !args.includes('-l')) {
      const lines = inventoryByType[getType];
      if (lines) {
        return ok(`${lines.join('\n')}\n`);
      }
    }

    if (args.includes('json') && args.includes('deployment')) {
      return ok(
        JSON.stringify({
          metadata: {
            name: 'redis',
            namespace: target.namespace,
            uid: DEPLOYMENT_UID,
            resourceVersion: deploymentRv.value,
          },
          spec: { replicas: scaleReplicas },
          status: {
            observedGeneration: 2,
            readyReplicas: scaleReplicas,
            updatedReplicas: scaleReplicas,
            availableReplicas: scaleReplicas,
          },
        }),
      );
    }
    if (args.includes('json') && args.includes('service')) {
      return ok(
        JSON.stringify({
          metadata: { uid: SERVICE_UID, resourceVersion: '11' },
        }),
      );
    }
    if (
      args.includes('json') &&
      args.includes('configmap') &&
      args.includes('redis-config')
    ) {
      return ok(
        JSON.stringify({
          metadata: { uid: CONFIG_UID, resourceVersion: '12' },
        }),
      );
    }
    if (args.includes('replicaset.apps') && args.includes('json')) {
      return ok(
        JSON.stringify({
          metadata: {
            name: 'redis-abc',
            namespace: target.namespace,
            uid: RS_UID,
            ownerReferences: [
              {
                kind: 'Deployment',
                name: 'redis',
                uid: DEPLOYMENT_UID,
                controller: true,
              },
            ],
          },
        }),
      );
    }
    if (args.includes('replicasets.apps') && args.includes('json')) {
      return ok(
        JSON.stringify({
          items: [
            {
              metadata: {
                uid: RS_UID,
                ownerReferences: [
                  {
                    kind: 'Deployment',
                    uid: DEPLOYMENT_UID,
                    controller: true,
                  },
                ],
              },
            },
          ],
        }),
      );
    }
    if (args.includes('namespace') && args.includes('json')) {
      if (args.includes('--ignore-not-found') && namespaceAbsent) {
        return ok('');
      }
      return ok(namespaceJson());
    }
    if (
      args.includes('endpointslices.discovery.k8s.io') &&
      args.includes('json')
    ) {
      return ok(
        JSON.stringify({
          apiVersion: 'v1',
          kind: 'List',
          items: [
            {
              apiVersion: 'discovery.k8s.io/v1',
              kind: 'EndpointSlice',
              metadata: {
                namespace: target.namespace,
                labels: { 'kubernetes.io/service-name': 'redis' },
              },
              addressType: 'IPv4',
              ports:
                scaleReplicas === 0
                  ? null
                  : [{ name: 'redis', port: 6379, protocol: 'TCP' }],
              endpoints:
                scaleReplicas === 0
                  ? null
                  : [
                      {
                        addresses: [SERVER_POD_IP],
                        conditions: {
                          ready: true,
                          serving: true,
                          terminating: false,
                        },
                        targetRef: {
                          kind: 'Pod',
                          namespace: target.namespace,
                          uid: serverPodUid,
                        },
                      },
                    ],
            },
          ],
        }),
      );
    }
    if (
      args.includes('json') &&
      args.includes('pod') &&
      args.includes(SERVER_POD)
    ) {
      return ok(serverPodJson());
    }
    if (
      args.includes('json') &&
      args.includes('pod') &&
      args.includes('redis-client')
    ) {
      return ok(
        JSON.stringify({
          metadata: { uid: CLIENT_UID, name: 'redis-client' },
          status: { conditions: [{ type: 'Ready', status: 'True' }] },
        }),
      );
    }
    const listLabel =
      args.indexOf('-l') >= 0 ? args[args.indexOf('-l') + 1] : '';
    if (
      args.includes('pods') &&
      args.includes('json') &&
      listLabel.includes('app.kubernetes.io/name=redis')
    ) {
      if (scaleReplicas === 0) {
        return ok(JSON.stringify({ items: [] }));
      }
      return ok(
        JSON.stringify({
          items: [{ metadata: { name: SERVER_POD, uid: serverPodUid } }],
        }),
      );
    }
    if (args.includes('get') && args.includes('pods') && args.includes('-l')) {
      const labelIdx = args.indexOf('-l');
      if (args[labelIdx + 1] === 'app=redis-client') {
        return ok('pod/redis-client\n');
      }
    }
    if (args.includes('exec')) {
      const portIdx = args.lastIndexOf('6379');
      const redisArgs = portIdx >= 0 ? args.slice(portIdx + 1) : [];
      return respondRedisExec(redisArgs);
    }
    return fail(1, `unexpected kubectl ${args.join(' ')}`);
  };

  const runWrite = (command, args, options = {}) => {
    commands.push([command, args]);
    if (command === 'kubectl' && args.includes('create')) {
      return ok(
        JSON.stringify({
          metadata: { uid: CLIENT_UID, name: 'redis-client' },
        }),
      );
    }
    if (command === 'kubectl' && args.includes('exec')) {
      const portIdx = args.lastIndexOf('6379');
      const redisArgs = portIdx >= 0 ? args.slice(portIdx + 1) : [];
      return respondRedisExec(redisArgs);
    }
    if (
      command === 'kubectl' &&
      args.includes('scale') &&
      args.includes('--replicas=0')
    ) {
      scaleReplicas = 0;
      deploymentRv.value = '102';
      return ok();
    }
    if (
      command === 'kubectl' &&
      args.includes('scale') &&
      args.includes('--replicas=1')
    ) {
      scaleReplicas = 1;
      serverPodUid = 'server-uid-2';
      serverRunId = RUN_ID_B;
      serverContainerId = CONTAINER_ID_B;
      restartExists = 0;
      deploymentRv.value = '103';
      return ok();
    }
    if (
      command === 'kubectl' &&
      args.includes('delete') &&
      args.includes('--raw')
    ) {
      namespaceAbsent = true;
      return ok(options.input ? '' : '');
    }
    return fail(1, 'unexpected mutation');
  };

  return { run, runWrite, commands, inventory };
}
