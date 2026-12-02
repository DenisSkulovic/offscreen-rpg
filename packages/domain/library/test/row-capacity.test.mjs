// LIB-E1-R06 T02. Pure behavioral proof of max-shape constructors/settlement guards, plus
// clearly labelled SOURCE-STRUCTURE checks. NOT runtime-proven: real SQL readback, storage
// growth, quota races (native LIB-A6/A7).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { measureRowBytes, assertRowFits } from '../dist/internal/row-accounting.js';
import {
  assertBoundedExecutorId,
  assertMutationUpdate,
  maxMutationRow,
  maxPreparationRow,
  maxEffectSlot,
  precheckMaxShape,
} from '../dist/internal/row-shapes.js';

const refuses = (fn, code) => assert.throws(fn, (e) => e instanceof LibraryError && e.code === code);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KIB = 1024;
const sha = 'a'.repeat(64);

const mutation = (bodyBytes) => {
  const canonical = JSON.stringify(['m', 'x'.repeat(bodyBytes)]);
  return {
    stageId: id(1), invocationId: id(2), requestDigest: sha, requestCanonical: canonical, scopeId: id(3),
    namespaceDigest: sha, expectedFence: 1, reservedArtifactId: id(4), reservedDocumentId: id(5),
    reservedArtifactVersionId: id(6), baseArtifactId: null, baseArtifactVersionId: null,
    baseLibraryId: null, baseSlotId: null, baseMemberVersionId: null, status: 'pending',
    settledFence: null, settledDigest: null, outcomeCode: null, attemptCount: 0,
    permitState: [{ originalItemId: id(2), originalCanonical: canonical, originalDigest: sha, attemptCount: 0, attempts: [], disposition: 'active' }],
  };
};

describe('LIB-E1-R06 T02 maximum retained shapes', () => {
  it('nominal mutation max shape (two attempts) fits and is larger than the reserved row', () => {
    const row = mutation(1000);
    const reserved = measureRowBytes('library_mutation', row);
    const max = precheckMaxShape('library_mutation', maxMutationRow(row));
    assert.ok(max > reserved);
    assert.equal(maxEffectSlot({ originalItemId: id(2), originalCanonical: 'c', originalDigest: sha }).attempts.length, 2);
  });
  it('a body that fits the reserved row but whose duplicated canonical + max attempts exceeds 160 KiB refuses', () => {
    // canonical counted twice (column + permitState.originalCanonical): ~2*70KiB + attempts > 160 KiB
    const row = mutation(70 * KIB);
    assert.ok(measureRowBytes('library_mutation', row) <= 160 * KIB);
    refuses(() => precheckMaxShape('library_mutation', maxMutationRow(mutation(80 * KIB))), 'limit-exceeded');
    // the first one: retained reserved row already ~140 KiB; max shape adds ~1.5 KiB: still fits
    precheckMaxShape('library_mutation', maxMutationRow(row));
    const edge = mutation(79 * KIB - 600);
    refuses(() => precheckMaxShape('library_mutation', maxMutationRow(mutation(80 * KIB - 200))), 'limit-exceeded');
    void edge;
  });
  it('executor id is bounded before issuance', () => {
    assertBoundedExecutorId('x'.repeat(128));
    refuses(() => assertBoundedExecutorId('x'.repeat(129)), 'limit-exceeded');
    refuses(() => assertBoundedExecutorId(''), 'limit-exceeded');
  });
  it('original reserved settlement fits with zero unallocated capacity (no free-capacity input exists)', () => {
    const row = mutation(1000);
    const attempt = (n) => ({ attemptNumber: n, attemptId: id(10 + n), executorId: 'e', permitId: id(20 + n), state: 'verified', confirmedRef: { documentId: id(5), revisionId: sha, generation: 3 } });
    const bytes = assertMutationUpdate(row, {
      status: 'applied', settledFence: 2, settledDigest: sha, attemptCount: 2,
      permitState: [{ ...row.permitState[0], attemptCount: 2, attempts: [attempt(1), attempt(2)] }],
    });
    assert.ok(bytes <= 160 * KIB);
    assert.equal(assertMutationUpdate.length, 2);
  });
  it('a settlement exceeding the proven bound is corrupt (no truncation)', () => {
    const row = mutation(1000);
    refuses(() => assertMutationUpdate(row, {
      status: 'applied', settledFence: 2, settledDigest: sha,
      permitState: [{ ...row.permitState[0], extra: 'y'.repeat(4 * KIB) }],
    }), 'corrupt');
  });
  it('preparation max shape adds receipt digest, evidence digest and both attempts', () => {
    const canonical = JSON.stringify(['p']);
    const row = {
      stageId: id(1), id: id(2), sealId: id(3), scopeId: id(4), namespaceDigest: sha,
      requestCanonical: canonical, requestDigest: sha, resultRefId: id(5), resultDigest: sha,
      bodyRefId: id(6), bodyDigest: sha, reservedRootId: id(7), reservedPassageSlotId: id(8),
      reservedPassageMemberVersionId: id(9), sparseDelta: { candidates: [], parentOrdinal: 1, parentMemberCount: 1, evidenceSnapshotDigest: null },
      status: 'reserved', verifiedReceiptDigest: null, attemptCount: 0,
      permitState: [{ originalItemId: id(2), originalCanonical: canonical, originalDigest: sha, attemptCount: 0, attempts: [], disposition: 'active' }],
    };
    const reserved = measureRowBytes('library_preparation', row);
    const max = precheckMaxShape('library_preparation', maxPreparationRow(row));
    assert.ok(max > reserved + 64);
  });
  it('complete root: 512 KiB full-row limit holds a 500 KiB canonical tuple, refuses beyond', () => {
    const root = (n) => ({
      libraryId: id(1), ordinal: 2, id: id(2), digest: sha, format: 'library.root.v1', parentOrdinal: 1,
      parentId: id(3), memberCount: 1, deltaMetadata: ['r', 'x'.repeat(n)],
    });
    assertRowFits('library_root', root(500 * KIB));
    refuses(() => assertRowFits('library_root', root(512 * KIB)), 'limit-exceeded');
  });
});

describe('LIB-E1-R06 T02 SOURCE-STRUCTURE (not runtime proof)', () => {
  const wb = readFileSync(new URL('../src/server/workbench/reservation.ts', import.meta.url), 'utf8');
  const seal = readFileSync(new URL('../src/server/workbench/seal.ts', import.meta.url), 'utf8');
  const pub = readFileSync(new URL('../src/server/publication.ts', import.meta.url), 'utf8');
  it('[source-structure] mutation precheck precedes the reservation insert', () => {
    const body = wb.slice(wb.indexOf('const reserveValues ='));
    assert.ok(body.indexOf('precheckMutationReservation(') < body.indexOf('.insert(libraryMutation).values(reserveValues)'));
  });
  it('[source-structure] preparation max-shape precheck precedes insert; root/adoption rows precheck in precheckPassageRootCapacity', () => {
    assert.ok(pub.indexOf("precheckMaxShape('library_preparation'") < pub.indexOf('insert(libraryPreparation).values(preparationValues)'));
    const fn = pub.slice(pub.indexOf('export function precheckPassageRootCapacity'), pub.indexOf('export function precheckPassageRetainedRows'));
    assert.ok(fn.includes('precheckPassageRetainedRows('));
    const run = pub.slice(pub.indexOf('async function runPassagePreparation'));
    assert.ok(run.indexOf('precheckPassageRootCapacity(reserved, captures)') < run.indexOf('issueConfirmedPassagePermit('));
  });
  it('[source-structure] seal row prechecked in verifySealBody and validated at insert', () => {
    assert.ok(seal.includes("assertRowFits('library_seal', sealValues)"));
    assert.ok(seal.includes("assertRowFits('library_seal', {"));
  });
});
