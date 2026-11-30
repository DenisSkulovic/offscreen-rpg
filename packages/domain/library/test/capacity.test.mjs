import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import {
  MAX_OPENING_KEYS,
  MAX_OPERATION_KEYS,
  assertBudgetChargeRowBound,
  assertMutationCanonicalUtf8Bound,
  assertOpeningReferenceOriginalAggregateUtf8Bound,
  assertPassagePreparationCanonicalUtf8Bound,
  buildOpeningOperationCharge,
  createBudgetPartition,
  reserveContinuationOperationCharge,
  reserveOpeningChargeGroup,
  reserveReferenceCharge,
  storedChargeFromInput,
  verifyOpeningAdmissionOperationCharge,
} from '../dist/internal/capacity.js';

const BUDGET_ID = '00000000-0000-4000-8000-000000000028';
const DIGEST = {
  namespace: '9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023',
  openingIntent: '630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485',
};

const grants = [
  [
    '00000000-0000-4000-8000-000000000009',
    '00000000-0000-4000-8000-00000000000a',
    1,
    '00000000-0000-4000-8000-00000000000b',
    1,
  ],
];

function missionScope(operationId, missionId) {
  return {
    ownerId: 'owner',
    campaignId: '00000000-0000-4000-8000-000000000001',
    operationId,
    missionId,
  };
}

function openingReservation(intentId, operationId, clientKey = 'opening-key') {
  return {
    budgetId: BUDGET_ID,
    scope: missionScope(operationId, '00000000-0000-4000-8000-000000000003'),
    sceneId: '00000000-0000-4000-8000-000000000018',
    libraryId: '00000000-0000-4000-8000-000000000006',
    namespace: {
      scopeId: '00000000-0000-4000-8000-000000000005',
      namespaceDigest: DIGEST.namespace,
    },
    intentId,
    clientKey,
    requestDigest: DIGEST.openingIntent,
    base: {
      kind: 'opening',
      genesisRootId: '00000000-0000-4000-8000-000000000007',
      attachmentSetId: '00000000-0000-4000-8000-000000000008',
      storyAttachmentId: '00000000-0000-4000-8000-00000000001a',
      grants,
    },
  };
}

function openingCharges(intentId, operationId, clientKey = 'opening-key') {
  const operationCharge = buildOpeningOperationCharge(
    openingReservation(intentId, operationId, clientKey),
    operationId,
  );
  const openingCharge = storedChargeFromInput({
    budgetId: BUDGET_ID,
    kind: 'opening',
    logicalKey: intentId,
    authorityTuple: [
      intentId,
      'owner',
      clientKey,
      DIGEST.openingIntent,
      ['00000000-0000-4000-8000-000000000005', DIGEST.namespace],
    ],
    units: 32,
    chargedBytes: '8388608',
  });
  return { openingCharge, operationCharge };
}

function intentId(suffix) {
  const hex = suffix.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

function operationId(suffix) {
  const hex = suffix.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

function assertLibraryError(fn, code) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof LibraryError);
    assert.equal(error.code, code);
    return true;
  });
}

describe('capacity reservation', () => {
  it('exhaustion blocks a new group before any state change', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    for (let index = 0; index < MAX_OPENING_KEYS; index += 1) {
      const intent = intentId(0x20 + index);
      const operation = operationId(0x30 + index);
      const { openingCharge, operationCharge } = openingCharges(intent, operation, `key-${index}`);
      const result = reserveOpeningChargeGroup(partition, openingCharge, operationCharge);
      assert.equal(result.incremented, true);
      partition = result.partition;
    }
    assert.equal(partition.openingKeyCount, MAX_OPENING_KEYS);

    const before = partition;
    const { openingCharge, operationCharge } = openingCharges(
      intentId(0x99),
      operationId(0x99),
      'overflow-key',
    );
    assertLibraryError(
      () => reserveOpeningChargeGroup(before, openingCharge, operationCharge),
      'not-eligible',
    );
    assert.equal(before.openingKeyCount, MAX_OPENING_KEYS);
    assert.equal(before.charges.size, MAX_OPENING_KEYS * 2);
  });

  it('same key with a changed binding cannot reuse the charge', () => {
    const intent = intentId(0x27);
    const operation = operationId(0x02);
    let partition = createBudgetPartition(BUDGET_ID);
    const first = openingCharges(intent, operation);
    partition = reserveOpeningChargeGroup(partition, first.openingCharge, first.operationCharge)
      .partition;

    const changedOpening = storedChargeFromInput({
      budgetId: BUDGET_ID,
      kind: 'opening',
      logicalKey: intent,
      authorityTuple: [
        intent,
        'owner',
        'changed-key',
        DIGEST.openingIntent,
        ['00000000-0000-4000-8000-000000000005', DIGEST.namespace],
      ],
      units: 32,
      chargedBytes: '8388608',
    });

    assertLibraryError(
      () => reserveOpeningChargeGroup(partition, changedOpening, first.operationCharge),
      'conflict',
    );

    const changedOperation = buildOpeningOperationCharge(
      openingReservation(intent, operation, 'changed-key'),
      operation,
    );
    assertLibraryError(
      () => reserveOpeningChargeGroup(partition, first.openingCharge, changedOperation),
      'conflict',
    );
    assert.equal(partition.charges.size, 2);
    assert.equal(partition.totalUnits, 65);
  });

  it('exact retry does not increment', () => {
    const intent = intentId(0x27);
    const operation = operationId(0x02);
    let partition = createBudgetPartition(BUDGET_ID);
    const charges = openingCharges(intent, operation);
    const first = reserveOpeningChargeGroup(partition, charges.openingCharge, charges.operationCharge);
    assert.equal(first.incremented, true);
    partition = first.partition;

    const second = reserveOpeningChargeGroup(partition, charges.openingCharge, charges.operationCharge);
    assert.equal(second.incremented, false);
    assert.equal(second.partition.totalUnits, partition.totalUnits);
    assert.equal(second.partition.totalChargedBytes, partition.totalChargedBytes);
    assert.equal(second.partition.charges.size, 2);
  });

  it('missing opening precharge is held as corrupt', () => {
    const partition = createBudgetPartition(BUDGET_ID);
    const operation = operationId(0x02);
    const operationCharge = buildOpeningOperationCharge(openingReservation(intentId(0x27), operation), operation);

    assertLibraryError(
      () => verifyOpeningAdmissionOperationCharge(partition, operationCharge),
      'corrupt',
    );
  });

  it('opening dual charge is atomic', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    for (let index = 0; index < MAX_OPENING_KEYS; index += 1) {
      const intent = intentId(0x40 + index);
      const operation = operationId(0x50 + index);
      const group = openingCharges(intent, operation, `occupy-${index}`);
      partition = reserveOpeningChargeGroup(partition, group.openingCharge, group.operationCharge).partition;
    }

    const beforeUnits = partition.totalUnits;
    const beforeBytes = partition.totalChargedBytes;
    const beforeChargeCount = partition.charges.size;

    const overflowIntent = intentId(0xa0);
    const overflowOperation = operationId(0xa0);
    const overflow = openingCharges(overflowIntent, overflowOperation, 'overflow');

    assertLibraryError(
      () => reserveOpeningChargeGroup(partition, overflow.openingCharge, overflow.operationCharge),
      'not-eligible',
    );

    assert.equal(partition.openingKeyCount, MAX_OPENING_KEYS);
    assert.equal(partition.charges.size, beforeChargeCount);
    assert.equal(partition.totalUnits, beforeUnits);
    assert.equal(partition.totalChargedBytes, beforeBytes);
    assert.equal(partition.charges.has(`opening:${overflowIntent}`), false);
    assert.equal(partition.charges.has(`operation:${overflowOperation}`), false);
  });

  it('continuation operation charge is distinct from opening operation charge', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    const openingIntent = intentId(0x27);
    const openingOperation = operationId(0x02);
    const opening = openingCharges(openingIntent, openingOperation);
    partition = reserveOpeningChargeGroup(partition, opening.openingCharge, opening.operationCharge).partition;

    const continuationOperation = operationId(0x2e);
    const continuationCharge = buildOpeningOperationCharge(
      {
        ...openingReservation(intentId(0x30), continuationOperation, 'continue-key'),
        scope: missionScope(continuationOperation, '00000000-0000-4000-8000-00000000002f'),
        sceneId: '00000000-0000-4000-8000-000000000031',
        requestDigest: '26e364b342d7fd241be6c381891b3ad34b84be508dd62526c709283f6778ebab',
        base: {
          kind: 'continuation',
          view: {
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
          },
          grants,
        },
      },
      continuationOperation,
    );

    const continuation = reserveContinuationOperationCharge(partition, continuationCharge);
    assert.equal(continuation.incremented, true);
    assert.equal(continuation.partition.charges.size, 3);
    verifyOpeningAdmissionOperationCharge(continuation.partition, opening.operationCharge);
  });

  it('reference charge reserves independently', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    const referenceCharge = storedChargeFromInput({
      budgetId: BUDGET_ID,
      kind: 'reference',
      logicalKey: intentId(0x2d),
      authorityTuple: [
        intentId(0x2d),
        'owner',
        'ref-key',
        '24eed8305fc564489faf3f5d896bfec7722dbb96ec1305f8b57bab543c47ca90',
        [
          '00000000-0000-4000-8000-000000000029',
          '5f64df43027ea236a646de70d14c2aef86babd0b4dc4ca558c0d9774d6119e3b',
        ],
      ],
      units: 32,
      chargedBytes: '8388608',
    });

    const first = reserveReferenceCharge(partition, referenceCharge);
    assert.equal(first.incremented, true);
    const second = reserveReferenceCharge(first.partition, referenceCharge);
    assert.equal(second.incremented, false);
  });

  it('opening admission verifies existing operation charge only', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    const intent = intentId(0x27);
    const operation = operationId(0x02);
    const charges = openingCharges(intent, operation);
    partition = reserveOpeningChargeGroup(partition, charges.openingCharge, charges.operationCharge).partition;
    verifyOpeningAdmissionOperationCharge(partition, charges.operationCharge);
  });

  it('row bounds refuse over-cap canonical text before charge', () => {
    const over128k = 'x'.repeat(128 * 1024 + 1);
    assertLibraryError(() => assertMutationCanonicalUtf8Bound(over128k), 'limit-exceeded');
    const over512k = 'x'.repeat(512 * 1024 + 1);
    assertLibraryError(() => assertPassagePreparationCanonicalUtf8Bound(over512k), 'limit-exceeded');
    const overAggregate = 'x'.repeat(Math.floor(1.5 * 1024 * 1024) + 1);
    assertLibraryError(() => assertOpeningReferenceOriginalAggregateUtf8Bound(overAggregate), 'limit-exceeded');
    const overBinding = 'x'.repeat(3 * 1024 + 1);
    assertLibraryError(() => assertBudgetChargeRowBound(overBinding, 100), 'limit-exceeded');
    assertLibraryError(() => assertBudgetChargeRowBound('ok', 4 * 1024 + 1), 'limit-exceeded');
  });

  it('operation cap exhaustion leaves opening charge uninserted', () => {
    let partition = createBudgetPartition(BUDGET_ID);
    for (let index = 0; index < MAX_OPERATION_KEYS; index += 1) {
      const operation = operationId(0x100 + index);
      const charge = buildOpeningOperationCharge(
        {
          ...openingReservation(intentId(0x200 + index), operation, `cont-${index}`),
          base: {
            kind: 'continuation',
            view: {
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
            },
            grants,
          },
        },
        operation,
      );
      partition = reserveContinuationOperationCharge(partition, charge).partition;
    }
    assert.equal(partition.operationKeyCount, MAX_OPERATION_KEYS);

    const pendingIntent = intentId(0x301);
    const pendingOperation = operationId(0x301);
    const pending = openingCharges(pendingIntent, pendingOperation, 'still-room-for-opening');
    assertLibraryError(
      () => reserveOpeningChargeGroup(partition, pending.openingCharge, pending.operationCharge),
      'not-eligible',
    );
    assert.equal(partition.openingKeyCount, 0);
    assert.equal(partition.charges.has(`opening:${pendingIntent}`), false);
  });
});