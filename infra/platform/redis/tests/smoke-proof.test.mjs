import assert from 'node:assert/strict';
import { test } from 'vitest';

import {
  CANONICAL_FLUSH_REFUSED_NAMESPACES,
  refuseFlushallUnlessProofNamespace,
  runRedisSmokeProof,
  runVerifiedSmokeNamespaceCleanup,
} from '../smoke-proof.mjs';

import {
  releaseTarget,
  PROOF_NAMESPACE,
  NAMESPACE_UID,
  RS_UID,
  proofDeps,
  ok,
  buildHappyProofRunner,
} from './smoke-proof.fixture.mjs';

test('refuseFlushallUnlessProofNamespace blocks canonical namespaces', () => {
  for (const namespace of CANONICAL_FLUSH_REFUSED_NAMESPACES) {
    const refusal = refuseFlushallUnlessProofNamespace(namespace);
    assert.equal(refusal.ok, false);
    assert.equal(refusal.reason, 'flushall-canonical-refused');
  }
  const refusal = refuseFlushallUnlessProofNamespace('lab-a');
  assert.equal(refusal.ok, false);
});

test('unexpected inventory blocks namespace delete', async () => {
  const target = { ...releaseTarget, namespace: PROOF_NAMESPACE };
  const { run, runWrite, inventory } = buildHappyProofRunner(target);
  const runWithForeign = (command, args) => {
    const getIdx = args.indexOf('get');
    const getType = getIdx >= 0 ? args[getIdx + 1] : '';
    if (getType === 'configmaps' && args.includes('name')) {
      return ok('configmap/foreign\n');
    }
    return run(command, args);
  };
  const receipt = await runRedisSmokeProof(target, 'release', {
    ...proofDeps(target, { run: runWithForeign, runWrite, inventory }),
    run: runWithForeign,
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.detail, 'unexpected-inventory');
});

test('delete request uses DeleteOptions preconditions', async () => {
  const target = { ...releaseTarget, namespace: PROOF_NAMESPACE };
  const runner = buildHappyProofRunner(target);
  /** @type {string | undefined} */
  let deleteInput;
  const runWrite = (command, args, options = {}) => {
    if (
      command === 'kubectl' &&
      args.includes('delete') &&
      args.includes('--raw')
    ) {
      deleteInput = options.input;
    }
    return runner.runWrite(command, args, options);
  };
  const receipt = await runRedisSmokeProof(target, 'release', {
    ...proofDeps(target, runner),
    runWrite,
  });
  assert.equal(receipt.ok, true);
  const body = JSON.parse(String(deleteInput).trim());
  assert.equal(body.kind, 'DeleteOptions');
  assert.equal(body.preconditions.uid, NAMESPACE_UID);
  assert.equal(typeof body.preconditions.resourceVersion, 'string');
});

test('cleanup refuses a foreign ReplicaSet even with an allowed resource kind', async () => {
  const target = { ...releaseTarget, namespace: PROOF_NAMESPACE };
  const runner = buildHappyProofRunner(target);
  const result = await runVerifiedSmokeNamespaceCleanup(target, 'release', {
    ...proofDeps(target, runner),
    run: (command, args) => {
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
                  uid: 'foreign',
                  controller: true,
                },
              ],
            },
          }),
        );
      }
      return runner.run(command, args);
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.detail, 'cleanup-replicaset-owner');
  assert.equal(
    runner.commands.some(([, args]) => args.includes('--raw')),
    false,
  );
});
