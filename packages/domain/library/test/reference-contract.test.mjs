import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  CHARGE_BYTES,
  CHARGE_UNITS,
  MAX_REFERENCE_KEYS,
  createBudgetPartition,
  reserveReferenceCharge,
  storedChargeFromInput,
} from '../dist/internal/capacity.js';
import {
  acknowledgePermitIssue,
  assertRecoveryDigest,
  createReservedEffectSlot,
  issuePermit,
  quarantineEffectSlot,
} from '../dist/internal/effects.js';
import { LibraryError } from '../dist/server/capture.js';
import {
  budgetCharge,
  commitmentNamespace,
  originalReference,
} from '../dist/server/identity-codec.js';

const DIGEST = {
  referenceIntent: '24eed8305fc564489faf3f5d896bfec7722dbb96ec1305f8b57bab543c47ca90',
  chargeReference: 'b49ec3b5f9d54815ab20e94f77474b509de99b050886cb2a262a07489f21b3fa',
};

const CANONICAL = {
  referenceIntent: String.raw`["library.reference-intent.v1","00000000-0000-4000-8000-00000000002d","owner","ref-key","00000000-0000-4000-8000-000000000028","00000000-0000-4000-8000-00000000001b",["00000000-0000-4000-8000-000000000029","5f64df43027ea236a646de70d14c2aef86babd0b4dc4ca558c0d9774d6119e3b"],"world",null,"00000000-0000-4000-8000-00000000001c","00000000-0000-4000-8000-00000000000a","First",["00000000-0000-4000-8000-000000000020",1,"owner","00000000-0000-4000-8000-00000000001b","world"],[["00000000-0000-4000-8000-00000000002a","00000000-0000-4000-8000-00000000002b","00000000-0000-4000-8000-00000000002c","world.md",["world-reference","source","storyteller-private","World",[]],"world",null]]]`,
  chargeReference: String.raw`["library.charge.v1","00000000-0000-4000-8000-000000000028","reference","00000000-0000-4000-8000-00000000002d",["00000000-0000-4000-8000-00000000002d","owner","ref-key","24eed8305fc564489faf3f5d896bfec7722dbb96ec1305f8b57bab543c47ca90",["00000000-0000-4000-8000-000000000029","5f64df43027ea236a646de70d14c2aef86babd0b4dc4ca558c0d9774d6119e3b"]],32,"8388608"]`,
};

const BUDGET_ID = '00000000-0000-4000-8000-000000000028';
const REFERENCE_INTENT_ID = '00000000-0000-4000-8000-00000000002d';
const NAMESPACE_DIGEST_REF =
  '5f64df43027ea236a646de70d14c2aef86babd0b4dc4ca558c0d9774d6119e3b';

const PERMIT_1 = '00000000-0000-4000-8000-000000000201';
const ATTEMPT_1 = '00000000-0000-4000-8000-000000000301';
const EXECUTOR_A = 'executor-a';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const REFERENCE_RELEASES_SOURCE = join(MODULE_DIR, '../src/server/reference-releases.ts');

function assertLibraryError(fn, code) {
  assert.throws(fn, (error) => error instanceof LibraryError && error.code === code);
}

function assertCommitment(name, result, expectedCanonical, expectedDigest) {
  assert.equal(
    result.canonical,
    expectedCanonical,
    `${name}: canonical mismatch\nexpected prefix: ${expectedCanonical.slice(0, 180)}\nactual prefix: ${result.canonical.slice(0, 180)}`,
  );
  assert.equal(result.digest, expectedDigest, `${name}: digest mismatch`);
}

function genesisReferenceInput(overrides = {}) {
  return {
    intentId: REFERENCE_INTENT_ID,
    authorId: 'owner',
    clientKey: 'ref-key',
    budgetId: BUDGET_ID,
    libraryId: '00000000-0000-4000-8000-00000000001b',
    namespace: {
      scopeId: '00000000-0000-4000-8000-000000000029',
      namespaceDigest: NAMESPACE_DIGEST_REF,
    },
    purpose: 'world',
    parent: null,
    rootId: '00000000-0000-4000-8000-00000000001c',
    releaseId: '00000000-0000-4000-8000-00000000000a',
    label: 'First',
    permission: {
      permissionId: '00000000-0000-4000-8000-000000000020',
      epoch: 1,
      ownerId: 'owner',
      libraryId: '00000000-0000-4000-8000-00000000001b',
      purpose: 'world',
    },
    entries: [
      {
        slotId: '00000000-0000-4000-8000-00000000002a',
        versionId: '00000000-0000-4000-8000-00000000002b',
        documentId: '00000000-0000-4000-8000-00000000002c',
        path: 'world.md',
        metadata: {
          role: 'world-reference',
          authority: 'source',
          visibility: 'storyteller-private',
          title: 'World',
          provenance: [],
        },
        body: 'world',
        base: null,
      },
    ],
    ...overrides,
  };
}

function referenceChargeInput(logicalKey = REFERENCE_INTENT_ID) {
  return {
    budgetId: BUDGET_ID,
    kind: 'reference',
    logicalKey,
    authorityTuple: [
      REFERENCE_INTENT_ID,
      'owner',
      'ref-key',
      DIGEST.referenceIntent,
      ['00000000-0000-4000-8000-000000000029', NAMESPACE_DIGEST_REF],
    ],
    units: 32,
    chargedBytes: '8388608',
  };
}

function intentId(suffix) {
  const hex = suffix.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

describe('PROOF reference intent and charge vectors', () => {
  it('originalReference genesis fixture matches golden reference-intent', () => {
    const result = originalReference(genesisReferenceInput());
    assertCommitment('reference-intent', result, CANONICAL.referenceIntent, DIGEST.referenceIntent);
  });

  it('budgetCharge and storedChargeFromInput match golden charge-reference', () => {
    const input = referenceChargeInput();
    assert.equal(CHARGE_UNITS.reference, 32);
    assert.equal(CHARGE_BYTES.reference, 8388608n);

    const fromCodec = budgetCharge(input);
    assertCommitment('charge-reference', fromCodec, CANONICAL.chargeReference, DIGEST.chargeReference);

    const stored = storedChargeFromInput(input);
    assert.equal(stored.canonical, CANONICAL.chargeReference);
    assert.equal(stored.digest, DIGEST.chargeReference);
    assert.equal(stored.units, 32);
    assert.equal(stored.chargedBytes, '8388608');
  });

  it('same-key changed purpose alters canonical and digest', () => {
    const baseline = originalReference(genesisReferenceInput());
    const mutated = originalReference(genesisReferenceInput({ purpose: 'rules' }));
    assert.notEqual(mutated.digest, baseline.digest);
    assert.notEqual(mutated.canonical, baseline.canonical);
    assert.notEqual(mutated.digest, DIGEST.referenceIntent);
    assert.notEqual(mutated.canonical, CANONICAL.referenceIntent);
  });

  it('same-key changed label alters canonical and digest', () => {
    const baseline = originalReference(genesisReferenceInput());
    const mutated = originalReference(genesisReferenceInput({ label: 'Second' }));
    assert.notEqual(mutated.digest, baseline.digest);
    assert.notEqual(mutated.canonical, baseline.canonical);
    assert.notEqual(mutated.digest, DIGEST.referenceIntent);
  });

  it('non-null parent RootRef alters digest from null-parent genesis', () => {
    const genesis = originalReference(genesisReferenceInput());
    const withParent = originalReference(
      genesisReferenceInput({
        parent: {
          libraryId: '00000000-0000-4000-8000-00000000001b',
          rootId: '00000000-0000-4000-8000-000000000007',
          digest: '0000000000000000000000000000000000000000000000000000000000000001',
          format: 'library.root.v1',
        },
      }),
    );
    assert.notEqual(withParent.digest, genesis.digest);
    assert.notEqual(withParent.canonical, genesis.canonical);
  });

  it('commitmentNamespace fixture bucket discriminates offline digest', () => {
    const fixture = commitmentNamespace({
      deploymentId: '00000000-0000-4000-8000-000000000004',
      endpoint: 'http://127.0.0.1:19000',
      region: 'us-east-1',
      bucket: 'lib-fixture-01',
    });
    const otherBucket = commitmentNamespace({
      deploymentId: '00000000-0000-4000-8000-000000000004',
      endpoint: 'http://127.0.0.1:19000',
      region: 'us-east-1',
      bucket: 'lib-fixture-02',
    });
    assert.notEqual(otherBucket.digest, fixture.digest);
    assert.notEqual(otherBucket.canonical, fixture.canonical);
  });
});

describe('reference effect transitions (offline)', () => {
  it('quarantined slot refuses issuePermit', () => {
    let slot = createReservedEffectSlot({
      originalItemId: '00000000-0000-4000-8000-000000000101',
      originalCanonical: '{"kind":"genesis-entry"}',
      originalDigest: DIGEST.referenceIntent,
    });
    slot = issuePermit(slot, {
      executorId: EXECUTOR_A,
      attemptId: ATTEMPT_1,
      permitId: PERMIT_1,
    });
    slot = acknowledgePermitIssue(slot, 'confirmed');
    slot = quarantineEffectSlot(slot);
    assertLibraryError(
      () =>
        issuePermit(slot, {
          executorId: EXECUTOR_A,
          attemptId: '00000000-0000-4000-8000-000000000302',
          permitId: '00000000-0000-4000-8000-000000000202',
        }),
      'not-eligible',
    );
  });

  it('unknown permit acknowledgement is uncertain and does not increase attemptCount', () => {
    const slot = createReservedEffectSlot({
      originalItemId: '00000000-0000-4000-8000-000000000101',
      originalCanonical: '{"kind":"genesis-entry"}',
      originalDigest: DIGEST.referenceIntent,
    });
    const issuedSlot = issuePermit(slot, {
      executorId: EXECUTOR_A,
      attemptId: ATTEMPT_1,
      permitId: PERMIT_1,
    });
    assert.equal(issuedSlot.attemptCount, 0);
    assertLibraryError(() => acknowledgePermitIssue(issuedSlot, 'unknown'), 'uncertain');
    assert.equal(issuedSlot.attemptCount, 0);
  });

  it('assertRecoveryDigest rejects mismatched originalId', () => {
    const slot = createReservedEffectSlot({
      originalItemId: '00000000-0000-4000-8000-000000000101',
      originalCanonical: '{"kind":"genesis-entry"}',
      originalDigest: DIGEST.referenceIntent,
    });
    assertLibraryError(
      () =>
        assertRecoveryDigest(slot, {
          originalId: '00000000-0000-4000-8000-000000000999',
          expectedRequestDigest: DIGEST.referenceIntent,
        }),
      'conflict',
    );
  });

  it('publisher withdrawal replay preconditions are present in reference-releases source', () => {
    const source = readFileSync(REFERENCE_RELEASES_SOURCE, 'utf8');
    assert.match(source, /eligibility:\s*'withdrawn'/);
    assert.match(source, /expectedEpoch \+ 1 === release\.epoch/);
    assert.match(source, /UNRESOLVED_STATUSES.*quarantined/s);
  });
});

describe('reference budget partition cap', () => {
  it('fifth distinct reference logical key is refused at capacity', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    for (let index = 0; index < MAX_REFERENCE_KEYS; index += 1) {
      const logicalKey = intentId(0x2d + index);
      const charge = storedChargeFromInput({
        ...referenceChargeInput(REFERENCE_INTENT_ID),
        logicalKey,
        authorityTuple: [
          logicalKey,
          'owner',
          `ref-key-${index}`,
          DIGEST.referenceIntent,
          ['00000000-0000-4000-8000-000000000029', NAMESPACE_DIGEST_REF],
        ],
      });
      const result = reserveReferenceCharge(partition, charge);
      assert.equal(result.incremented, true);
      partition = result.partition;
    }
    assert.equal(partition.referenceKeyCount, MAX_REFERENCE_KEYS);

    const overflowKey = intentId(0x2d + MAX_REFERENCE_KEYS);
    const overflow = storedChargeFromInput({
      ...referenceChargeInput(REFERENCE_INTENT_ID),
      logicalKey: overflowKey,
      authorityTuple: [
        overflowKey,
        'owner',
        'overflow-key',
        DIGEST.referenceIntent,
        ['00000000-0000-4000-8000-000000000029', NAMESPACE_DIGEST_REF],
      ],
    });
    assertLibraryError(() => reserveReferenceCharge(partition, overflow), 'not-eligible');
  });
});

const LIB_E12_DEFERRED_PROOF = Object.freeze([
  'native SQL races',
  'rollback',
  'recovery against a database',
  'same-revision wrong-bucket origin',
]);

function importLines(source) {
  return source.split('\n').filter((line) => /^\s*import\s/.test(line));
}

describe('LIB-E1-12 boundary', () => {
  it('FAIL_IF_THIS_MODULE_IMPORTS_db_document_versioning_or_fake_authority — LIB-E1-12 remains NOT RUN', () => {
    const moduleSource = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    const imports = importLines(moduleSource).join('\n');
    assert.ok(!imports.includes('@offscreen/db'), 'must not import @offscreen/db');
    assert.ok(!imports.includes('@offscreen/document-versioning'), 'must not import @offscreen/document-versioning');
    assert.ok(!/fake\s+authority/i.test(imports), 'must not import a fake authority');
    assert.doesNotMatch(imports, /reference-releases/);

    for (const scope of LIB_E12_DEFERRED_PROOF) {
      assert.match(moduleSource, new RegExp(scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.match(moduleSource, /LIB-E1-12/);
    assert.ok(!/await\s+import\s*\(.*reference-releases/.test(moduleSource));
    assert.doesNotMatch(imports, /\bsql\b/i);
  });
});