// R12-08e item 1: over-cap witness is individually valid input refused only by the R06 full retained-row precheck (offline, pure).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { originalReference } from '../dist/server/identity-codec.js';
import { createReservedEffectSlot } from '../dist/internal/effects.js';
import { precheckReferencePreparationRow } from '../dist/internal/row-shapes.js';
import { assertOpeningReferenceOriginalAggregateUtf8Bound } from '../dist/internal/capacity.js';
import { overCapReferenceEntries, OVER_CAP_ENTRY_COUNT, OVER_CAP_BODY_BYTES } from '../test-dist/fixtures/native-seeds.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'a'.repeat(64);
const build = (entries) => {
  const input = {
    intentId: id(1), authorId: 'owner', clientKey: 'ref-key', budgetId: id(2), libraryId: id(3),
    namespace: { scopeId: id(4), namespaceDigest: sha }, purpose: 'world', parent: null, rootId: id(5), releaseId: id(6), label: 'W1',
    permission: { permissionId: id(7), epoch: 1, ownerId: 'owner', libraryId: id(3), purpose: 'world' },
    entries: entries.map((e, i) => ({
      slotId: id(100 + i), versionId: id(200 + i), documentId: id(300 + i), path: e.path,
      metadata: { role: 'world-reference', authority: 'source', visibility: 'storyteller-private', title: e.title, provenance: [] }, body: e.body, base: null,
    })),
  };
  const c = originalReference(input);
  const tuples = JSON.parse(c.canonical).at(-1);
  const slots = tuples.map((t) => { const oc = JSON.stringify(t); return createReservedEffectSlot({ originalItemId: t[2], originalCanonical: oc, originalDigest: sha }); });
  return { c, row: {
    id: id(1), authorId: 'owner', clientKey: 'ref-key', libraryId: id(3), referencePurpose: 'world', scopeId: id(4), namespaceDigest: sha,
    parentLibraryId: null, parentOrdinal: null, parentRootId: null, reservedRootId: id(5), reservedReleaseId: id(6), releaseLabel: 'W1',
    requestCanonical: c.canonical, requestDigest: sha, expectedAuthorBinding: [id(7), 1, 'owner', id(3), 'world'], budgetId: id(2),
    status: 'reserved', verifiedReceiptDigest: null, attemptCount: 0, permitState: slots } };
};
const refuses = (fn, code) => assert.throws(fn, (e) => e instanceof LibraryError && e.code === code);

describe('R12-08e over-cap witness', () => {
  it('witness passes the DTO parser and the 1.5 MiB aggregate bound, and ONLY the full-row precheck refuses', () => {
    const { c, row } = build(overCapReferenceEntries());
    assert.equal(OVER_CAP_BODY_BYTES, 32768);
    assertOpeningReferenceOriginalAggregateUtf8Bound(c.canonical);
    assert.ok(Buffer.byteLength(c.canonical) < 1.5 * 1024 * 1024);
    refuses(() => precheckReferencePreparationRow(row), 'limit-exceeded');
    assert.ok(OVER_CAP_ENTRY_COUNT >= 2);
  });
  it('positive control: the same shape with fewer entries fits the row guard', () => {
    const { row } = build(overCapReferenceEntries(20));
    assert.ok(precheckReferencePreparationRow(row) <= 2 * 1024 * 1024);
  });
  it('NEGATIVE distinction: a DTO-invalid body (32769 bytes) is a parser rejection before any row guard, not the row-guard proof', () => {
    const bad = overCapReferenceEntries(1, 32_769);
    assert.throws(() => build(bad), (e) => !(e instanceof LibraryError && e.code === 'limit-exceeded'));
  });
  it('NEGATIVE distinction: an aggregate above 1.5 MiB is refused by the aggregate bound, not by the row guard', () => {
    assert.throws(() => assertOpeningReferenceOriginalAggregateUtf8Bound('x'.repeat(1.5 * 1024 * 1024 + 1)), (e) => e instanceof LibraryError && e.code === 'limit-exceeded');
    const { c } = build(overCapReferenceEntries());
    assert.doesNotThrow(() => assertOpeningReferenceOriginalAggregateUtf8Bound(c.canonical));
  });
});
