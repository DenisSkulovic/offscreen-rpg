import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { createDatabase, DatabaseTransactionError, readDatabaseConfig } from '@offscreen/db';
import { captureLibraryValue, LibraryError } from '../dist/server/capture.js';
import { commitmentNamespace } from '../dist/server/identity-codec.js';
import { createNamespaceResolver } from '../dist/internal/namespace.js';
import {
  composeFixture,
  runFixtureInvocation,
  wrapDatabase,
} from '../test-dist/fixtures/composition.js';
import {
  createFiniteBarrierController,
  FixtureBarrierError,
} from '../test-dist/fixtures/fault-controller.js';
import {
  assertFixtureGoldenVectors,
  PROOF_FIXTURE_BODY_CANONICAL,
  PROOF_FIXTURE_BODY_DIGEST,
  PROOF_FIXTURE_RESULT_CANONICAL,
  PROOF_FIXTURE_RESULT_DIGEST,
} from '../test-dist/fixtures/mission.js';

/** Synthetic loopback URL; pool is constructed offline and must not be probed in this file. */
const OFFLINE_DATABASE_URL =
  'postgresql://joint_offline:joint_offline@127.0.0.1:9/joint_offline_never';

const STORY_SCOPE_ID = '00000000-0000-4000-8000-000000000004';
const NAMESPACE_DIGEST = '9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023';

const missionScope = {
  ownerId: 'owner',
  campaignId: '00000000-0000-4000-8000-000000000001',
  operationId: '00000000-0000-4000-8000-000000000002',
  missionId: '00000000-0000-4000-8000-000000000003',
};

function storyView() {
  return {
    storyRoot: {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000007',
      digest: '0000000000000000000000000000000000000000000000000000000000000001',
      format: 'library.root.v1',
    },
    attachments: {
      id: '00000000-0000-4000-8000-000000000008',
      digest: '0000000000000000000000000000000000000000000000000000000000000002',
    },
  };
}

function executorContext() {
  return {
    executorId: 'joint-contract-offline-executor',
    deadlineEpochMs: Date.now() + 45 * 60 * 1000,
    stoppedExecutors: [],
  };
}

function syntheticNamespaceConfig() {
  return [
    {
      scopeId: STORY_SCOPE_ID,
      deploymentId: '00000000-0000-4000-8000-000000000004',
      endpoint: 'http://127.0.0.1:19000',
      region: 'us-east-1',
      bucket: 'lib-fixture-01',
      credentials: {
        accessKeyId: 'fixture',
        secretAccessKey: 'fixture',
      },
    },
  ];
}

function proofNamespaceDescriptor() {
  return JSON.parse(
    String.raw`["library.namespace.v1","00000000-0000-4000-8000-000000000004","http://127.0.0.1:19000","us-east-1","lib-fixture-01",true,""]`,
  );
}

function createOfflineDatabase() {
  const config = readDatabaseConfig({
    DATABASE_URL: OFFLINE_DATABASE_URL,
    DB_POOL_MAX: '2',
    DB_CONNECT_TIMEOUT_MS: '2000',
    DB_STATEMENT_TIMEOUT_MS: '2000',
    DB_IDLE_TRANSACTION_TIMEOUT_MS: '2000',
    DB_MANAGED_QUEUE_MAX: '4',
    DB_MANAGED_ACQUIRE_TIMEOUT_MS: '2000',
  });
  return createDatabase(config, () => {});
}

describe('LIB-E1-11 joint offline contract', () => {
  it('composeFixture with real Database and row-backed authority exposes scoped capabilities', async () => {
    const database = createOfflineDatabase();
    try {
      const { service, authority } = composeFixture({
        actor: 'fixture-actor',
        database,
        namespaces: syntheticNamespaceConfig(),
        executor: executorContext(),
      });
      assert.equal(typeof authority.checkRead, 'function');
      assert.equal(typeof authority.lockEligible, 'function');
      assert.equal(typeof service.mission, 'function');
      assert.equal(typeof service.history, 'function');
      assert.equal(typeof service.publication, 'object');
      assert.equal(typeof service.reference, 'object');
      assert.equal(typeof service.recovery, 'object');
      assert.equal(typeof service.close, 'function');
      assert.equal(typeof service.publication.adoptPrepared, 'function');
      assert.equal(typeof service.reference.prepareReference, 'function');
      assert.equal(typeof service.recovery.recoverMutation, 'function');
      await service.close();
    } finally {
      await database.close();
    }
  });

  it('rejects invalid local capture before any database transaction', async () => {
    const database = createOfflineDatabase();
    let transactionCalls = 0;
    const instrumented = {
      ...database,
      transaction(policy, run) {
        transactionCalls += 1;
        return database.transaction(policy, run);
      },
    };
    const { service } = composeFixture({
      actor: 'fixture-actor',
      database: instrumented,
      namespaces: syntheticNamespaceConfig(),
      executor: executorContext(),
    });
    try {
      const reader = service.mission({ scope: missionScope, view: storyView() });
      let trapCalls = 0;
      const trapped = new Proxy(
        { a: 1 },
        {
          get() {
            trapCalls += 1;
            return 1;
          },
        },
      );
      await assert.rejects(
        () =>
          reader.mutate({
            invocationId: '00000000-0000-4000-8000-00000000001d',
            expectedFence: 0,
            mutation: { kind: 'create-scratch', title: 'note', body: trapped },
          }),
        LibraryError,
      );
      assert.equal(trapCalls, 0);
      assert.equal(transactionCalls, 0);
      assert.throws(() => captureLibraryValue(trapped, 128 * 1024), LibraryError);
    } finally {
      await service.close();
      await database.close();
    }
  });

  it('fails closed on missing trusted namespace and missing factory authority context', async () => {
    const database = createOfflineDatabase();
    const events = [];
    const { resolveNamespace } = createNamespaceResolver(syntheticNamespaceConfig(), (event) => {
      events.push(event);
    });
    const descriptor = proofNamespaceDescriptor();
    const wrongDigest = '00000000000000000000000000000000000000000000000000000000000000ff';
    assert.throws(
      () =>
        resolveNamespace(
          { storageScopeId: STORY_SCOPE_ID, namespaceDigest: wrongDigest },
          descriptor,
        ),
      (error) => error instanceof LibraryError && error.code === 'invalid-input',
    );
    assert.equal(events.length, 0);

    const duplicateScope = syntheticNamespaceConfig();
    assert.throws(
      () =>
        composeFixture({
          actor: 'fixture-actor',
          database,
          namespaces: [...duplicateScope, { ...duplicateScope[0] }],
          executor: executorContext(),
        }),
      (error) => error instanceof LibraryError && error.code === 'conflict',
    );

    assert.throws(
      () =>
        composeFixture({
          actor: 'fixture-actor',
          database,
          namespaces: syntheticNamespaceConfig(),
          executor: {
            executorId: '',
            deadlineEpochMs: Date.now() + 60_000,
            stoppedExecutors: [],
          },
        }),
      (error) => error instanceof LibraryError && error.code === 'invalid-input',
    );
    await database.close();
  });

  it('repeats PROOF §3.1 fixture-body and fixture-result golden vectors independently', () => {
    assertFixtureGoldenVectors();
    const bodyDigest = createHash('sha256').update(PROOF_FIXTURE_BODY_CANONICAL).digest('hex');
    assert.equal(bodyDigest, PROOF_FIXTURE_BODY_DIGEST);
    const resultDigest = createHash('sha256').update(PROOF_FIXTURE_RESULT_CANONICAL).digest('hex');
    assert.equal(resultDigest, PROOF_FIXTURE_RESULT_DIGEST);
    const tamperedBody = `${PROOF_FIXTURE_BODY_CANONICAL.slice(0, -1)}X`;
    assert.notEqual(
      createHash('sha256').update(tamperedBody).digest('hex'),
      PROOF_FIXTURE_BODY_DIGEST,
    );
    const tamperedResult = `${PROOF_FIXTURE_RESULT_CANONICAL.slice(0, -1)}Y`;
    assert.notEqual(
      createHash('sha256').update(tamperedResult).digest('hex'),
      PROOF_FIXTURE_RESULT_DIGEST,
    );
  });

  it('finite fault controller offline (native database and storage cases NOT RUN)', async () => {
    const database = createOfflineDatabase();
    const afterCommitInvocation = {
      scenarioId: 'joint-offline-duplicate',
      policyName: 'fixture.joint',
      ordinal: 0,
      edge: 'after-commit',
    };
    const duplicateController = createFiniteBarrierController({
      scenarioId: 'joint-offline-duplicate',
      policyName: 'fixture.joint',
      ordinal: 0,
      edge: 'after-commit',
      action: 'suppress-ack',
    });
    await duplicateController.awaitGate({ ...afterCommitInvocation, edge: 'before' });
    await assert.rejects(
      () => duplicateController.awaitGate(afterCommitInvocation),
      (error) =>
        error instanceof DatabaseTransactionError &&
        error.category === 'commit-unknown' &&
        error.message === 'fixture caller acknowledgement suppressed',
    );
    await assert.rejects(
      () => duplicateController.awaitGate(afterCommitInvocation),
      (error) => error instanceof FixtureBarrierError && error.message === 'duplicate fixture barrier edge',
    );

    const suppress = createFiniteBarrierController({
      scenarioId: 'joint-offline-suppress',
      policyName: 'fixture.joint',
      ordinal: 0,
      edge: 'after-commit',
      action: 'suppress-ack',
    });
    await suppress.awaitGate({
      scenarioId: 'joint-offline-suppress',
      policyName: 'fixture.joint',
      ordinal: 0,
      edge: 'before',
    });
    await assert.rejects(
      () =>
        suppress.awaitGate({
          scenarioId: 'joint-offline-suppress',
          policyName: 'fixture.joint',
          ordinal: 0,
          edge: 'after-commit',
        }),
      (error) =>
        error instanceof DatabaseTransactionError &&
        error.category === 'commit-unknown' &&
        error.message === 'fixture caller acknowledgement suppressed',
    );

    const wrapped = wrapDatabase(database, null);
    const probePolicy = {
      name: 'fixture.joint',
      workload: 'worker',
      isolation: 'read committed',
      readOnly: false,
      retry: 'none',
      timeoutMs: 2000,
      statementTimeoutMs: 2000,
      lockTimeoutMs: 1000,
    };
    await runFixtureInvocation('joint-offline-wrap', async () => {
      await assert.rejects(
        () => wrapped.transaction(probePolicy, async () => 1),
        () => true,
      );
    });
    await database.close();
  });

  it('namespace commitment matches PROOF §3.1 descriptor digest', () => {
    const commitment = commitmentNamespace({
      deploymentId: '00000000-0000-4000-8000-000000000004',
      endpoint: 'http://127.0.0.1:19000',
      region: 'us-east-1',
      bucket: 'lib-fixture-01',
    });
    assert.equal(commitment.digest, NAMESPACE_DIGEST);
    assert.equal(commitment.canonical, JSON.stringify(proofNamespaceDescriptor()));
  });
});