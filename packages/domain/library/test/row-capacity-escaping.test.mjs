// LIB-E1-R06 correction 3. Behavioral: escaped executor ids / outcome codes stay within the
// max-shape bound; shared validator at issuePermit/markEffectReturned. NOT runtime-proven: SQL.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { measureRowBytes } from '../dist/internal/row-accounting.js';
import { assertBoundedExecutorId, assertBoundedOutcomeCode, maxMutationRow, maxPreparationRow } from '../dist/internal/row-shapes.js';
import { issuePermit, acknowledgePermitIssue, markEffectReturned } from '../dist/internal/effects.js';

const refuses = (fn, code) => assert.throws(fn, (e) => e instanceof LibraryError && e.code === code);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'a'.repeat(64);
const bytes = (s) => Buffer.byteLength(s, 'utf8');

const fill = (unit, max) => { let s = ''; while (bytes(s + unit) <= max) s += unit; return s; };
const ADVERSARIAL = [
  '"'.repeat(128), '\\'.repeat(128), '\u0001'.repeat(128), '\u001f'.repeat(128),
  fill(' ', 128), fill('\u{1F600}', 128), fill('"\\\u0001 \u{1F600}', 128), fill('\u007f"', 128),
];
const adv64 = (s) => fill([...s][0] ?? 'x', 64);

const baseSlot = { originalItemId: id(2), originalCanonical: JSON.stringify(['m', 'x']), originalDigest: sha, attemptCount: 0, attempts: [], disposition: 'active' };
const mutationWith = (slot) => ({
  stageId: id(1), invocationId: id(2), requestDigest: sha, requestCanonical: slot.originalCanonical, scopeId: id(3),
  namespaceDigest: sha, expectedFence: 1, reservedArtifactId: id(4), reservedDocumentId: id(5),
  reservedArtifactVersionId: id(6), baseArtifactId: null, baseArtifactVersionId: null, baseLibraryId: null,
  baseSlotId: null, baseMemberVersionId: null, status: 'pending', settledFence: null, settledDigest: null,
  outcomeCode: null, attemptCount: slot.attemptCount, permitState: [slot],
});
const preparationWith = (slot) => ({
  stageId: id(1), id: id(2), sealId: id(7), scopeId: id(3), namespaceDigest: sha, requestCanonical: slot.originalCanonical,
  requestDigest: sha, resultRefId: id(8), resultDigest: sha, bodyRefId: id(9), bodyDigest: sha, reservedRootId: id(10),
  reservedPassageSlotId: id(11), reservedPassageMemberVersionId: id(12), sparseDelta: null, status: 'reserved',
  verifiedReceiptDigest: null, attemptCount: slot.attemptCount, permitState: [slot],
});
const cycle = (slot, exec, code, n) => {
  let s = issuePermit(slot, { executorId: exec, attemptId: id(20 + n), permitId: id(30 + n), mode: n === 1 ? 'ordinary' : 'recovery' });
  s = acknowledgePermitIssue(s, 'confirmed');
  return markEffectReturned(s, { permitId: id(30 + n), executorId: exec, outcomeCode: code });
};

describe('LIB-E1-R06 escaped identifier budgeting', () => {
  for (const [i, exec] of ADVERSARIAL.entries()) {
    it(`adversarial valid executor ${i} (${bytes(exec)}B) fits max shape for both attempts`, () => {
      assert.ok(bytes(exec) <= 128);
      const code = adv64(exec);
      let slot = cycle(baseSlot, exec, code, 1);
      // second attempt: retire first as returned is allowed for recovery issue
      slot = acknowledgePermitIssue(
        issuePermit(slot, { executorId: exec, attemptId: id(22), permitId: id(32), mode: 'recovery' }),
        'confirmed',
      );
      slot = markEffectReturned(slot, { permitId: id(32), executorId: exec, outcomeCode: code });
      assert.equal(slot.attempts.length, 2);
      for (const [table, build, max] of [
        ['library_mutation', mutationWith, maxMutationRow],
        ['library_preparation', preparationWith, maxPreparationRow],
      ]) {
        const row = build(slot);
        const actual = measureRowBytes(table, row);
        const bound = measureRowBytes(table, max(build({ ...baseSlot })));
        assert.ok(actual <= bound, `${table}: ${actual} > ${bound}`);
        // single-attempt too
        const one = cycle(baseSlot, exec, code, 1);
        assert.ok(measureRowBytes(table, build(one)) <= bound);
      }
      assert.equal(JSON.parse(JSON.stringify(slot)).attempts[0].executorId, exec); // no normalization
      assert.equal(slot.attempts[0].executorId, exec);
      assert.equal(slot.attempts[0].outcomeCode, code);
    });
  }

  it('129-byte executor refused at issuePermit with no state change; 128 accepted', () => {
    const before = JSON.stringify(baseSlot);
    refuses(() => issuePermit(baseSlot, { executorId: 'x'.repeat(129), attemptId: id(20), permitId: id(30) }), 'limit-exceeded');
    assert.equal(JSON.stringify(baseSlot), before);
    assert.doesNotThrow(() => issuePermit(baseSlot, { executorId: 'x'.repeat(128), attemptId: id(20), permitId: id(30) }));
    refuses(() => issuePermit(baseSlot, { executorId: '\u{1F600}'.repeat(33), attemptId: id(20), permitId: id(30) }), 'limit-exceeded');
    refuses(() => issuePermit(baseSlot, { executorId: '', attemptId: id(20), permitId: id(30) }), 'limit-exceeded');
  });

  it('markEffectReturned refuses 129-byte executor and 65-byte outcome code with no state change', () => {
    const issued = acknowledgePermitIssue(issuePermit(baseSlot, { executorId: 'e', attemptId: id(20), permitId: id(30) }), 'confirmed');
    const before = JSON.stringify(issued);
    refuses(() => markEffectReturned(issued, { permitId: id(30), executorId: 'x'.repeat(129), outcomeCode: 'ok' }), 'limit-exceeded');
    refuses(() => markEffectReturned(issued, { permitId: id(30), executorId: 'e', outcomeCode: 'x'.repeat(65) }), 'corrupt');
    assert.equal(JSON.stringify(issued), before);
    assert.doesNotThrow(() => markEffectReturned(issued, { permitId: id(30), executorId: 'e', outcomeCode: 'x'.repeat(64) }));
  });

  it('NUL and lone surrogates are refused, valid pairs are preserved untouched', () => {
    for (const bad of ['a\u0000b', 'a\ud800b', 'a\udc00', 'a\ud800']) {
      refuses(() => assertBoundedExecutorId(bad), 'limit-exceeded');
      refuses(() => assertBoundedOutcomeCode(bad), 'corrupt');
      refuses(() => issuePermit(baseSlot, { executorId: bad, attemptId: id(20), permitId: id(30) }), 'limit-exceeded');
    }
    const ok = 'a\u{1F600}́b';
    assert.doesNotThrow(() => assertBoundedExecutorId(ok));
    const s = acknowledgePermitIssue(issuePermit(baseSlot, { executorId: ok, attemptId: id(20), permitId: id(30) }), 'confirmed');
    assert.equal(s.attempts[0].executorId, ok);
  });
});
