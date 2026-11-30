import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  CHARGE_BYTES,
  CHARGE_UNITS,
  createBudgetPartition,
  reserveContinuationOperationCharge,
  reserveOpeningChargeGroup,
  storedChargeFromInput,
  verifyOpeningAdmissionOperationCharge,
} from '../dist/internal/capacity.js';
import { LibraryError } from '../dist/server/capture.js';
import {
  budgetCharge,
  commitmentOpening,
  originalContinuation,
  originalOpening,
  originalOperationReservation,
} from '../dist/server/identity-codec.js';

const DIGEST = {
  namespace: '9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023',
  opening: 'a362a0cb06945c7a5f6053f2f6918482f35bbcbdba8b83877b13440448f1829c',
  openingIntent: '630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485',
  continuationIntent: '26e364b342d7fd241be6c381891b3ad34b84be508dd62526c709283f6778ebab',
  operationReservationOpening: '77ed521890138086648ff58d8375bba075faaf370cdb15e355cbca5f0421e495',
  chargeOpening: '164861d7ff921a20d8c1cd8d29fda3dbf256f373f042a3de786b72eb73f411d0',
  chargeOperationOpening: 'c7f60e292964932878bb40adc0e7156dbf0f365daca9561d6719ee3ba7d7dc6d',
};

const CANONICAL = {
  openingIntent: String.raw`["library.opening-intent.v1","00000000-0000-4000-8000-000000000027","owner","opening-key","00000000-0000-4000-8000-000000000028",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],"00000000-0000-4000-8000-000000000018","00000000-0000-4000-8000-000000000006",["00000000-0000-4000-8000-000000000005","9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023"],"00000000-0000-4000-8000-000000000007","00000000-0000-4000-8000-000000000008","00000000-0000-4000-8000-00000000001a",[["00000000-0000-4000-8000-000000000021","00000000-0000-4000-8000-000000000022","00000000-0000-4000-8000-000000000023","STORY_PROMPT.md",["premise","source","storyteller-private","Prompt",[]],"intent\u0000"],["00000000-0000-4000-8000-000000000024","00000000-0000-4000-8000-000000000025","00000000-0000-4000-8000-000000000026","STORYTELLER_PROFILE.md",["creative-guidance","source","storyteller-private","Profile",[]],"style"]],[["00000000-0000-4000-8000-000000000009","world","world","00000000-0000-4000-8000-00000000000a",["00000000-0000-4000-8000-00000000001b","00000000-0000-4000-8000-00000000001c","000000000000000000000000000000000000000000000000000000000000000b","library.root.v1"],"First",1,"00000000-0000-4000-8000-00000000000b",1,["00000000-0000-4000-8000-000000000020",1,"owner","00000000-0000-4000-8000-00000000001b","world","00000000-0000-4000-8000-00000000000a"]]]]`,
  operationReservationOpening: String.raw`["library.operation-reservation.v1","00000000-0000-4000-8000-000000000028",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],"00000000-0000-4000-8000-000000000018","00000000-0000-4000-8000-000000000006",["00000000-0000-4000-8000-000000000005","9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023"],"00000000-0000-4000-8000-000000000027","opening-key","630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485",["opening","00000000-0000-4000-8000-000000000007","00000000-0000-4000-8000-000000000008","00000000-0000-4000-8000-00000000001a",[["00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000a",1,"00000000-0000-4000-8000-00000000000b",1]]]]`,
  chargeOpening: String.raw`["library.charge.v1","00000000-0000-4000-8000-000000000028","opening","00000000-0000-4000-8000-000000000027",["00000000-0000-4000-8000-000000000027","owner","opening-key","630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485",["00000000-0000-4000-8000-000000000005","9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023"]],32,"8388608"]`,
  chargeOperationOpening: String.raw`["library.charge.v1","00000000-0000-4000-8000-000000000028","operation","00000000-0000-4000-8000-000000000002",["library.operation-reservation.v1","00000000-0000-4000-8000-000000000028",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003"],"00000000-0000-4000-8000-000000000018","00000000-0000-4000-8000-000000000006",["00000000-0000-4000-8000-000000000005","9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023"],"00000000-0000-4000-8000-000000000027","opening-key","630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485",["opening","00000000-0000-4000-8000-000000000007","00000000-0000-4000-8000-000000000008","00000000-0000-4000-8000-00000000001a",[["00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000a",1,"00000000-0000-4000-8000-00000000000b",1]]]],33,"16777216"]`,
  continuationIntent: String.raw`["library.continuation-intent.v1","00000000-0000-4000-8000-000000000030","continue-key","00000000-0000-4000-8000-000000000028",["owner","00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-00000000002e","00000000-0000-4000-8000-00000000002f"],"00000000-0000-4000-8000-000000000031","00000000-0000-4000-8000-000000000006",["00000000-0000-4000-8000-000000000005","9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023"],[["00000000-0000-4000-8000-000000000006","00000000-0000-4000-8000-000000000007","0000000000000000000000000000000000000000000000000000000000000001","library.root.v1"],["00000000-0000-4000-8000-000000000008","0000000000000000000000000000000000000000000000000000000000000002"]],[["00000000-0000-4000-8000-000000000009","00000000-0000-4000-8000-00000000000a",1,"00000000-0000-4000-8000-00000000000b",1]]]`,
};

const BUDGET_ID = '00000000-0000-4000-8000-000000000028';
const OPENING_INTENT_ID = '00000000-0000-4000-8000-000000000027';
const OPERATION_ID = '00000000-0000-4000-8000-000000000002';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLICATION_SOURCE = join(MODULE_DIR, '../src/server/publication.ts');

const LIB_E12_DEFERRED_PROOF = Object.freeze([
  'native simultaneous opening races',
  'lost ACK',
  'issuer revocation',
  'stage SQL replay',
]);

const grants = [
  [
    '00000000-0000-4000-8000-000000000009',
    '00000000-0000-4000-8000-00000000000a',
    1,
    '00000000-0000-4000-8000-00000000000b',
    1,
  ],
];

const missionScope = {
  ownerId: 'owner',
  campaignId: '00000000-0000-4000-8000-000000000001',
  operationId: OPERATION_ID,
  missionId: '00000000-0000-4000-8000-000000000003',
};

function storyView(rootDigest = '0000000000000000000000000000000000000000000000000000000000000001') {
  return {
    storyRoot: {
      libraryId: '00000000-0000-4000-8000-000000000006',
      rootId: '00000000-0000-4000-8000-000000000007',
      digest: rootDigest,
      format: 'library.root.v1',
    },
    attachments: {
      id: '00000000-0000-4000-8000-000000000008',
      digest: '0000000000000000000000000000000000000000000000000000000000000002',
    },
  };
}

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

function genesisOpeningInput(overrides = {}) {
  return {
    intentId: OPENING_INTENT_ID,
    ownerId: 'owner',
    clientKey: 'opening-key',
    budgetId: BUDGET_ID,
    scope: missionScope,
    sceneId: '00000000-0000-4000-8000-000000000018',
    libraryId: '00000000-0000-4000-8000-000000000006',
    namespace: {
      scopeId: '00000000-0000-4000-8000-000000000005',
      namespaceDigest: DIGEST.namespace,
    },
    genesisRootId: '00000000-0000-4000-8000-000000000007',
    attachmentSetId: '00000000-0000-4000-8000-000000000008',
    storyAttachmentId: '00000000-0000-4000-8000-00000000001a',
    entries: [
      {
        slotId: '00000000-0000-4000-8000-000000000021',
        versionId: '00000000-0000-4000-8000-000000000022',
        documentId: '00000000-0000-4000-8000-000000000023',
        path: 'STORY_PROMPT.md',
        metadata: {
          role: 'premise',
          authority: 'source',
          visibility: 'storyteller-private',
          title: 'Prompt',
          provenance: [],
        },
        body: 'intent\u0000',
      },
      {
        slotId: '00000000-0000-4000-8000-000000000024',
        versionId: '00000000-0000-4000-8000-000000000025',
        documentId: '00000000-0000-4000-8000-000000000026',
        path: 'STORYTELLER_PROFILE.md',
        metadata: {
          role: 'creative-guidance',
          authority: 'source',
          visibility: 'storyteller-private',
          title: 'Profile',
          provenance: [],
        },
        body: 'style',
      },
    ],
    attachments: [
      {
        attachmentId: '00000000-0000-4000-8000-000000000009',
        alias: 'world',
        purpose: 'world',
        releaseId: '00000000-0000-4000-8000-00000000000a',
        root: {
          libraryId: '00000000-0000-4000-8000-00000000001b',
          rootId: '00000000-0000-4000-8000-00000000001c',
          digest: '000000000000000000000000000000000000000000000000000000000000000b',
          format: 'library.root.v1',
        },
        label: 'First',
        releaseEpoch: 1,
        grantId: '00000000-0000-4000-8000-00000000000b',
        issuer: {
          permissionId: '00000000-0000-4000-8000-000000000020',
          epoch: 1,
          ownerId: 'owner',
          libraryId: '00000000-0000-4000-8000-00000000001b',
          purpose: 'world',
          releaseId: '00000000-0000-4000-8000-00000000000a',
        },
      },
    ],
    ...overrides,
  };
}

function openingReservationInput(overrides = {}) {
  return {
    budgetId: BUDGET_ID,
    scope: missionScope,
    sceneId: '00000000-0000-4000-8000-000000000018',
    libraryId: '00000000-0000-4000-8000-000000000006',
    namespace: {
      scopeId: '00000000-0000-4000-8000-000000000005',
      namespaceDigest: DIGEST.namespace,
    },
    intentId: OPENING_INTENT_ID,
    clientKey: 'opening-key',
    requestDigest: DIGEST.openingIntent,
    base: {
      kind: 'opening',
      genesisRootId: '00000000-0000-4000-8000-000000000007',
      attachmentSetId: '00000000-0000-4000-8000-000000000008',
      storyAttachmentId: '00000000-0000-4000-8000-00000000001a',
      grants,
    },
    ...overrides,
  };
}

function openingChargeInputs() {
  return {
    opening: {
      budgetId: BUDGET_ID,
      kind: 'opening',
      logicalKey: OPENING_INTENT_ID,
      authorityTuple: [
        OPENING_INTENT_ID,
        'owner',
        'opening-key',
        DIGEST.openingIntent,
        ['00000000-0000-4000-8000-000000000005', DIGEST.namespace],
      ],
      units: 32,
      chargedBytes: '8388608',
    },
    operation: {
      budgetId: BUDGET_ID,
      kind: 'operation',
      logicalKey: OPERATION_ID,
      authorityTuple: JSON.parse(CANONICAL.operationReservationOpening),
      units: 33,
      chargedBytes: '16777216',
    },
  };
}

function importLines(source) {
  return source.split('\n').filter((line) => /^\s*import\s/.test(line));
}

function executeOpeningPreparationBody(source) {
  const match = source.match(
    /export async function executeOpeningPreparation\([\s\S]*?\n\}/,
  );
  assert.ok(match, 'executeOpeningPreparation must exist in publication.ts');
  return match[0];
}

describe('PROOF opening intent, reservation and charge vectors', () => {
  it('originalOpening and originalOperationReservation match golden opening fixtures', () => {
    const intent = originalOpening(genesisOpeningInput());
    assertCommitment('opening-intent', intent, CANONICAL.openingIntent, DIGEST.openingIntent);

    const reservation = originalOperationReservation(openingReservationInput());
    assertCommitment(
      'operation-reservation-opening',
      reservation,
      CANONICAL.operationReservationOpening,
      DIGEST.operationReservationOpening,
    );
  });

  it('budgetCharge and storedChargeFromInput match golden opening charges', () => {
    const inputs = openingChargeInputs();
    assert.equal(CHARGE_UNITS.opening, 32);
    assert.equal(CHARGE_BYTES.opening, 8388608n);
    assert.equal(CHARGE_UNITS.operation, 33);
    assert.equal(CHARGE_BYTES.operation, 16777216n);

    const openingFromCodec = budgetCharge(inputs.opening);
    assertCommitment(
      'charge-opening',
      openingFromCodec,
      CANONICAL.chargeOpening,
      DIGEST.chargeOpening,
    );

    const operationFromCodec = budgetCharge(inputs.operation);
    assertCommitment(
      'charge-operation-opening',
      operationFromCodec,
      CANONICAL.chargeOperationOpening,
      DIGEST.chargeOperationOpening,
    );

    const storedOpening = storedChargeFromInput(inputs.opening);
    assert.equal(storedOpening.canonical, CANONICAL.chargeOpening);
    assert.equal(storedOpening.digest, DIGEST.chargeOpening);

    const storedOperation = storedChargeFromInput(inputs.operation);
    assert.equal(storedOperation.canonical, CANONICAL.chargeOperationOpening);
    assert.equal(storedOperation.digest, DIGEST.chargeOperationOpening);
  });

  it('changed clientKey alters opening commitment O digest', () => {
    const baseline = commitmentOpening({
      ownerId: 'owner',
      clientKey: 'opening-key',
      campaignId: missionScope.campaignId,
      operationId: missionScope.operationId,
      missionId: missionScope.missionId,
      sceneId: '00000000-0000-4000-8000-000000000018',
      requestDigest: DIGEST.openingIntent,
      namespaceDigest: DIGEST.namespace,
      genesisRoot: storyView().storyRoot,
      attachmentSet: storyView().attachments,
      capturedGrantTuples: grants,
    });
    const mutated = commitmentOpening({
      ownerId: 'owner',
      clientKey: 'other-opening-key',
      campaignId: missionScope.campaignId,
      operationId: missionScope.operationId,
      missionId: missionScope.missionId,
      sceneId: '00000000-0000-4000-8000-000000000018',
      requestDigest: DIGEST.openingIntent,
      namespaceDigest: DIGEST.namespace,
      genesisRoot: storyView().storyRoot,
      attachmentSet: storyView().attachments,
      capturedGrantTuples: grants,
    });
    assert.notEqual(mutated.digest, baseline.digest);
    assert.notEqual(mutated.digest, DIGEST.opening);
  });

  it('changed sceneId alters opening commitment O digest', () => {
    const baseline = commitmentOpening({
      ownerId: 'owner',
      clientKey: 'opening-key',
      campaignId: missionScope.campaignId,
      operationId: missionScope.operationId,
      missionId: missionScope.missionId,
      sceneId: '00000000-0000-4000-8000-000000000018',
      requestDigest: DIGEST.openingIntent,
      namespaceDigest: DIGEST.namespace,
      genesisRoot: storyView().storyRoot,
      attachmentSet: storyView().attachments,
      capturedGrantTuples: grants,
    });
    const mutated = commitmentOpening({
      ownerId: 'owner',
      clientKey: 'opening-key',
      campaignId: missionScope.campaignId,
      operationId: missionScope.operationId,
      missionId: missionScope.missionId,
      sceneId: '00000000-0000-4000-8000-000000000019',
      requestDigest: DIGEST.openingIntent,
      namespaceDigest: DIGEST.namespace,
      genesisRoot: storyView().storyRoot,
      attachmentSet: storyView().attachments,
      capturedGrantTuples: grants,
    });
    assert.notEqual(mutated.digest, baseline.digest);
    assert.notEqual(mutated.digest, DIGEST.opening);
  });
});

describe('continuation opening identity', () => {
  function continuationInput(view = storyView()) {
    return {
      intentId: '00000000-0000-4000-8000-000000000030',
      clientKey: 'continue-key',
      budgetId: BUDGET_ID,
      scope: {
        ownerId: 'owner',
        campaignId: '00000000-0000-4000-8000-000000000001',
        operationId: '00000000-0000-4000-8000-00000000002e',
        missionId: '00000000-0000-4000-8000-00000000002f',
      },
      sceneId: '00000000-0000-4000-8000-000000000031',
      libraryId: '00000000-0000-4000-8000-000000000006',
      namespace: {
        scopeId: '00000000-0000-4000-8000-000000000005',
        namespaceDigest: DIGEST.namespace,
      },
      view,
      grants,
    };
  }

  it('continuation fixture matches golden continuation-intent digest', () => {
    const result = originalContinuation(continuationInput());
    assertCommitment(
      'continuation-intent',
      result,
      CANONICAL.continuationIntent,
      DIGEST.continuationIntent,
    );
  });

  it('changed captured view base alters continuation digest', () => {
    const baseline = originalContinuation(continuationInput());
    const mutated = originalContinuation(
      continuationInput(
        storyView('0000000000000000000000000000000000000000000000000000000000000009'),
      ),
    );
    assert.notEqual(mutated.digest, baseline.digest);
    assert.notEqual(mutated.canonical, baseline.canonical);
    assert.notEqual(mutated.digest, DIGEST.continuationIntent);
  });
});

describe('opening admission operation charge verification', () => {
  it('mismatched stored operation canonical refuses admission verification', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    const inputs = openingChargeInputs();
    const openingCharge = storedChargeFromInput(inputs.opening);
    const operationCharge = storedChargeFromInput(inputs.operation);
    partition = reserveOpeningChargeGroup(partition, openingCharge, operationCharge).partition;

    const tamperedReservation = originalOperationReservation(
      openingReservationInput({ clientKey: 'tampered-key' }),
    );
    const mismatchedOperation = storedChargeFromInput({
      ...inputs.operation,
      authorityTuple: JSON.parse(tamperedReservation.canonical),
    });
    assertLibraryError(
      () => verifyOpeningAdmissionOperationCharge(partition, mismatchedOperation),
      'conflict',
    );
  });

  it('matching stored operation charge passes admission verification', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    const inputs = openingChargeInputs();
    const openingCharge = storedChargeFromInput(inputs.opening);
    const operationCharge = storedChargeFromInput(inputs.operation);
    partition = reserveOpeningChargeGroup(partition, openingCharge, operationCharge).partition;
    verifyOpeningAdmissionOperationCharge(partition, operationCharge);
  });
});

describe('opening dual charge reservation', () => {
  it('first group increments once and exact replay does not increment', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    const openingCharge = storedChargeFromInput(openingChargeInputs().opening);
    const operationCharge = storedChargeFromInput(openingChargeInputs().operation);

    const first = reserveOpeningChargeGroup(partition, openingCharge, operationCharge);
    assert.equal(first.incremented, true);
    assert.equal(first.partition.openingKeyCount, 1);
    assert.equal(first.partition.operationKeyCount, 1);
    assert.equal(first.partition.totalUnits, 65);
    partition = first.partition;

    const second = reserveOpeningChargeGroup(partition, openingCharge, operationCharge);
    assert.equal(second.incremented, false);
    assert.equal(second.partition.totalUnits, partition.totalUnits);
    assert.equal(second.partition.charges.size, 2);
  });

  it('same opening key with different digest throws conflict', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    const inputs = openingChargeInputs();
    const openingCharge = storedChargeFromInput(inputs.opening);
    const operationCharge = storedChargeFromInput(inputs.operation);
    partition = reserveOpeningChargeGroup(partition, openingCharge, operationCharge).partition;

    const changedOpening = storedChargeFromInput({
      ...inputs.opening,
      authorityTuple: [
        OPENING_INTENT_ID,
        'owner',
        'changed-opening-key',
        DIGEST.openingIntent,
        ['00000000-0000-4000-8000-000000000005', DIGEST.namespace],
      ],
    });
    assertLibraryError(
      () => reserveOpeningChargeGroup(partition, changedOpening, operationCharge),
      'conflict',
    );
    assert.equal(partition.charges.size, 2);
  });
});

describe('publication opening boundary (source)', () => {
  it('reserveCapacity stage insert uses fence 0 and open state; executeOpeningPreparation does not call reserveCapacity', () => {
    const source = readFileSync(PUBLICATION_SOURCE, 'utf8');
    assert.match(source, /fence:\s*0/);
    assert.match(source, /state:\s*'open'/);

    const executeBody = executeOpeningPreparationBody(source);
    assert.doesNotMatch(executeBody, /reserveCapacity/);
  });
});

describe('LIB-E1-12 boundary', () => {
  it('FAIL_IF_THIS_MODULE_IMPORTS_db_or_document_versioning — LIB-E1-12 native proof remains NOT RUN', () => {
    const moduleSource = readFileSync(fileURLToPath(import.meta.url), 'utf8');
    const imports = importLines(moduleSource).join('\n');
    assert.ok(!imports.includes('@offscreen/db'), 'must not import @offscreen/db');
    assert.ok(
      !imports.includes('@offscreen/document-versioning'),
      'must not import @offscreen/document-versioning',
    );

    for (const scope of LIB_E12_DEFERRED_PROOF) {
      assert.match(moduleSource, new RegExp(scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.match(moduleSource, /LIB-E1-12/);
    assert.doesNotMatch(imports, /\bsql\b/i);
  });
});