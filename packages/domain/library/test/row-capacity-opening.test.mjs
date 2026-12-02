// LIB-E1-R06 T03. Pure behavioral proof of opening/reference preparation and budget row shapes,
// plus clearly labelled SOURCE-STRUCTURE checks. NOT runtime-proven: real SQL inserts/updates,
// lock order, storage growth, quota races (native LIB-A6/A7).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { measureRowBytes } from '../dist/internal/row-accounting.js';
import {
  assertBudgetChargeRow,
  assertBudgetSingletonUpdate,
  assertOpeningPreparationUpdate,
  assertReferencePreparationUpdate,
  maxOpeningPreparationRow,
  maxReferencePreparationRow,
  precheckOpeningPreparationRow,
  precheckReferencePreparationRow,
} from '../dist/internal/row-shapes.js';

const refuses = (fn, code) => assert.throws(fn, (e) => e instanceof LibraryError && e.code === code);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'a'.repeat(64);
const MIB = 1024 * 1024;

const slotFor = (n, itemCanonical) => ({
  originalItemId: id(100 + n),
  originalCanonical: itemCanonical,
  originalDigest: sha,
  attemptCount: 0,
  attempts: [],
});

/** requestCanonical holds items once; permitState retains each item again (duplication). */
const build = (itemBytes, items) => {
  const tuples = [];
  const slots = [];
  for (let i = 0; i < items; i++) {
    const t = JSON.stringify(['d', 'x', id(100 + i), 'y'.repeat(itemBytes)]);
    tuples.push(JSON.parse(t));
    slots.push(slotFor(i, t));
  }
  return { requestCanonical: JSON.stringify(['req', tuples]), slots };
};
const opening = (itemBytes, items) => {
  const { requestCanonical, slots } = build(itemBytes, items);
  return {
    id: id(1), reservedCampaignId: id(2), ownerId: 'o', clientKey: 'k', requestDigest: sha, requestCanonical,
    reservedOperationId: id(3), reservedMissionId: id(4), reservedSceneId: id(5), reservedLibraryId: id(6),
    reservedGenesisRootId: id(7), reservedAttachmentSetId: id(8), reservedStoryAttachmentId: id(9),
    scopeId: id(10), namespaceDigest: sha, budgetId: id(11), sourceGrantSelection: [], status: 'reserved',
    verifiedPreparationDigest: null, attemptCount: 0, permitState: slots,
  };
};
const reference = (itemBytes, items) => {
  const { requestCanonical, slots } = build(itemBytes, items);
  return {
    id: id(1), authorId: 'a', clientKey: 'k', libraryId: id(2), referencePurpose: 'world', scopeId: id(3),
    namespaceDigest: sha, parentLibraryId: null, parentOrdinal: null, parentRootId: null, reservedRootId: id(4),
    reservedReleaseId: id(5), releaseLabel: 'l', requestCanonical, requestDigest: sha,
    expectedAuthorBinding: [id(6), 1, 'a', id(2), 'world'], budgetId: id(7), status: 'reserved',
    verifiedReceiptDigest: null, attemptCount: 0, permitState: slots,
  };
};

describe('T03 opening/reference max rows', () => {
  it('nominal opening and reference rows fit their 2 MiB cap', () => {
    assert.ok(precheckOpeningPreparationRow(opening(1000, 5)) < 2 * MIB);
    assert.ok(precheckReferencePreparationRow(reference(1000, 5)) < 2 * MIB);
  });
  it('two attempts per item are measured in the maximum shape', () => {
    const row = opening(1000, 3);
    const max = maxOpeningPreparationRow(row);
    assert.equal(max.permitState.length, 3);
    for (const s of max.permitState) assert.equal(s.attempts.length, 2);
    assert.ok(measureRowBytes('library_opening_preparation', max) > measureRowBytes('library_opening_preparation', row));
    const rmax = maxReferencePreparationRow(reference(1000, 2));
    for (const s of rmax.permitState) assert.equal(s.attempts.length, 2);
  });
  it('1.5 MiB-legal input whose retained duplication exceeds 2 MiB is refused (limit-exceeded)', () => {
    const big = opening(1.5 * MIB, 1);
    // The reserved request alone fits (about 1.5 MiB) but request + retained copy does not.
    assert.ok(Buffer.byteLength(big.requestCanonical) < 2 * MIB);
    refuses(() => precheckOpeningPreparationRow(big), 'limit-exceeded');
    refuses(() => precheckReferencePreparationRow(reference(1.5 * MIB, 1)), 'limit-exceeded');
  });
  it('settlement beyond the proven bound is corrupt; lawful settlement needs no free capacity', () => {
    const row = opening(1000, 2);
    assertOpeningPreparationUpdate(row, { status: 'verified', verifiedPreparationDigest: sha });
    refuses(
      () => assertOpeningPreparationUpdate(row, { permitState: [{ ...row.permitState[0], originalCanonical: 'z'.repeat(50000) }, row.permitState[1]] }),
      'corrupt',
    );
    assertReferencePreparationUpdate(reference(1000, 2), { status: 'admitted' });
    refuses(() => assertOpeningPreparationUpdate(row, { bogusColumn: 1 }), 'corrupt');
  });
  it('NUL stays a JSON escape; decoded NUL differs from literal backslash-u text', () => {
    const nul = JSON.stringify(['d', 'x', id(100), 'a\u0000b']);
    const lit = JSON.stringify(['d', 'x', id(100), 'a\\u0000b']);
    assert.notEqual(nul, lit);
    assert.ok(nul.includes('\\u0000') && !nul.includes('\u0000'));
    const a = opening(1, 1);
    const b = { ...a, requestCanonical: JSON.stringify(['req', [JSON.parse(nul)]]), permitState: [slotFor(0, nul)] };
    const c = { ...a, requestCanonical: JSON.stringify(['req', [JSON.parse(lit)]]), permitState: [slotFor(0, lit)] };
    assert.ok(measureRowBytes('library_opening_preparation', b) !== measureRowBytes('library_opening_preparation', c));
  });
});

describe('T03 budget rows', () => {
  const charge = {
    id: id(1), budgetId: id(2), chargeKind: 'opening', logicalKey: id(3),
    bindingCanonical: JSON.stringify(['b', id(3), 'o', 'k', sha]), bindingDigest: sha, units: 1, chargedBytes: 123n,
  };
  const singleton = {
    id: id(2), maxOpeningIntents: 10, maxOperationKeys: 10, maxReferenceIntents: 10, maxWriteUnits: 100,
    maxLogicalBytes: 1000000n, openingCount: 0, operationCount: 0, referenceCount: 0, writeUnitsCharged: 0,
    logicalBytesCharged: 0n,
  };
  it('full charge and singleton rows fit and bind cumulative charges', () => {
    assert.ok(assertBudgetChargeRow(charge) < 4096);
    const n = assertBudgetSingletonUpdate(singleton, { openingCount: 1, writeUnitsCharged: 5, logicalBytesCharged: 999999n });
    assert.ok(n < 4096);
  });
  it('oversized binding or unknown singleton column refused', () => {
    refuses(() => assertBudgetChargeRow({ ...charge, bindingCanonical: JSON.stringify(['x'.repeat(5000)]) }), 'limit-exceeded');
    refuses(() => assertBudgetSingletonUpdate(singleton, { nope: 1 }), 'corrupt');
  });
});

describe('T03 SOURCE-STRUCTURE (not runtime proof)', () => {
  const pub = readFileSync(new URL('../src/server/publication.ts', import.meta.url), 'utf8');
  const ref = readFileSync(new URL('../src/server/reference-releases.ts', import.meta.url), 'utf8');
  it('opening precheck precedes budget charge and origin-side inserts', () => {
    const body = pub.slice(pub.indexOf('export async function reserveOpeningPreparation'));
    assert.ok(body.indexOf('precheckOpeningRetainedRows(') < body.indexOf('reserveOpeningBudget(tx'));
    assert.ok(body.indexOf('reserveOpeningBudget(tx') < body.indexOf('insertOpeningPreparation('));
  });
  it('reference precheck precedes budget charge', () => {
    const body = ref.slice(ref.indexOf('export async function reserveAuthoredReference'));
    assert.ok(body.indexOf('precheckReferenceRetainedRows(') < body.indexOf('reserveBudget(tx'));
  });
  it('preparation updates are guarded', () => {
    assert.ok((pub.match(/assertOpeningPreparationUpdate\(/g) ?? []).length >= 4);
    assert.ok((ref.match(/assertReferencePreparationUpdate\(/g) ?? []).length >= 4);
  });
});
