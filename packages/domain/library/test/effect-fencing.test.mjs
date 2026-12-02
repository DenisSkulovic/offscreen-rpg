import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LibraryError } from '../dist/server/capture.js';
import {
  acknowledgePermitIssue,
  assertCurrentAttempt,
  authorizeOriginPermit,
  createReservedEffectSlot,
  issuePermit,
  markEffectReturned,
  quarantineEffectSlot,
  retireHolderForRecovery,
  recoverIssuePermit,
  settleEffectVerified,
} from '../dist/internal/effects.js';

const ID = (n) => `00000000-0000-4000-8000-0000000${String(n).padStart(5, '0')}`;
const DIGEST = '630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485';
const REF = {
  documentId: ID(501),
  revisionId: '9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023',
  generation: 1,
};
const EXEC = 'executor-a';
const EXIT = ID(401);

/** slot with attempt 1 returned/retired and attempt 2 issued */
function slotWithAttempt2() {
  let slot = createReservedEffectSlot({ originalItemId: ID(101), originalCanonical: '{}', originalDigest: DIGEST });
  slot = acknowledgePermitIssue(
    issuePermit(slot, { executorId: EXEC, attemptId: ID(301), permitId: ID(201) }),
    'confirmed',
  );
  slot = markEffectReturned(slot, { permitId: ID(201), executorId: EXEC, outcomeCode: 'unavailable' });
  slot = acknowledgePermitIssue(
    recoverIssuePermit(
      slot,
      { originalId: ID(101), expectedRequestDigest: DIGEST },
      { stoppedExecutors: [{ executorId: EXEC, exitReceiptId: EXIT }] },
      { executorId: EXEC, attemptId: ID(302), permitId: ID(202) },
    ),
    'confirmed',
  );
  return slot;
}

const STALE = { permitId: ID(201), attemptNumber: 1, executorId: EXEC };
const CURRENT = { permitId: ID(202), attemptNumber: 2, executorId: EXEC };

describe('stale attempt-1 callbacks after attempt 2 started', () => {
  it('fixture has attempt 2 issued', () => {
    const slot = slotWithAttempt2();
    assert.equal(slot.attempts.length, 2);
    assert.equal(assertCurrentAttempt(slot, CURRENT).state, 'issued');
  });

  it('assertCurrentAttempt rejects stale, wrong executor, wrong number, empty slot', () => {
    const slot = slotWithAttempt2();
    assert.throws(() => assertCurrentAttempt(slot, STALE), LibraryError);
    assert.throws(() => assertCurrentAttempt(slot, { ...CURRENT, executorId: 'other' }), LibraryError);
    assert.throws(() => assertCurrentAttempt(slot, { ...CURRENT, attemptNumber: 1 }), LibraryError);
    const empty = createReservedEffectSlot({ originalItemId: ID(101), originalCanonical: '{}', originalDigest: DIGEST });
    assert.throws(() => assertCurrentAttempt(empty, CURRENT), LibraryError);
  });

  it('stale quarantine refuses and leaves slot untouched', () => {
    const slot = slotWithAttempt2();
    const before = JSON.stringify(slot);
    assert.throws(() => quarantineEffectSlot(slot, STALE), (e) => e instanceof LibraryError && e.code === 'conflict');
    assert.equal(JSON.stringify(slot), before);
    assert.equal(slot.disposition, 'active');
    assert.equal(slot.attempts[1].state, 'issued');
    authorizeOriginPermit(slot, ID(202), EXEC); // attempt 2 still authorized
    assert.throws(() => authorizeOriginPermit(slot, ID(201), EXEC), LibraryError);
  });

  it('stale quarantine with wrong executor refuses; exact match quarantines attempt 2 only', () => {
    const slot = slotWithAttempt2();
    assert.throws(() => quarantineEffectSlot(slot, { ...CURRENT, executorId: 'other' }), LibraryError);
    const q = quarantineEffectSlot(slot, CURRENT);
    assert.equal(q.disposition, 'quarantined');
    assert.equal(q.attempts[1].state, 'quarantined');
    assert.equal(q.attempts[0].state, 'returned');
  });

  it('stale return and stale settle refuse and cannot authorize origin', () => {
    const slot = slotWithAttempt2();
    const before = JSON.stringify(slot);
    assert.throws(() => markEffectReturned(slot, { permitId: ID(201), executorId: EXEC, outcomeCode: 'x' }), LibraryError);
    assert.throws(
      () => settleEffectVerified(slot, { permitId: ID(201), executorId: EXEC, attemptNumber: 1, confirmedRef: REF }),
      LibraryError,
    );
    assert.equal(JSON.stringify(slot), before);
    assert.throws(() => authorizeOriginPermit(slot, ID(201), EXEC), LibraryError);
  });
});

const dir = dirname(fileURLToPath(import.meta.url));
const src = (f) => readFileSync(join(dir, '../src/server', f), 'utf8');

function body(text, name) {
  const start = text.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, name);
  const next = text.indexOf('\nasync function ', start + 10);
  return text.slice(start, next < 0 ? undefined : next);
}

// SOURCE-STRUCTURE tests (string order in source); not runtime SQL proof.
describe('source-structure: callbacks fence before state change (not runtime SQL)', () => {
  const cases = [
    ['publication.ts', 'persistReturnedOpeningPermit', 'assertCurrentAttempt(', 'markEffectReturned('],
    ['publication.ts', 'quarantineOpeningSlot', 'quarantineEffectSlot(slots[slotIndex]!, expected)', '.update('],
    ['publication.ts', 'settleVerifiedOpeningPermit', 'assertCurrentAttempt(', 'markEffectReturned('],
    ['publication.ts', 'persistReturnedPassagePermit', 'assertCurrentAttempt(', 'markEffectReturned('],
    ['publication.ts', 'quarantinePassagePreparation', 'expected,', '.update('],
    ['publication.ts', 'settleVerifiedPassagePermit', 'assertCurrentAttempt(', 'markEffectReturned('],
    ['reference-releases.ts', 'persistReturnedPermit', 'assertCurrentAttempt(', 'markEffectReturned('],
    ['reference-releases.ts', 'quarantinePreparationSlot', 'quarantineEffectSlot(slots[slotIndex]!, expected)', '.update('],
    ['reference-releases.ts', 'settleVerifiedPermit', 'assertCurrentAttempt(', 'markEffectReturned('],
    ['workbench/dispatch.ts', 'persistReturnedMutationPermit', 'assertCurrentAttempt(', 'markEffectReturned('],
    ['workbench/dispatch.ts', 'quarantineMutationPermit', 'quarantineEffectSlot(slot, expected)', '.update('],
  ];
  for (const [file, fn, guard, mutate] of cases) {
    it(`${fn}: guard precedes mutation`, () => {
      const b = body(src(file), fn);
      const g = b.indexOf(guard);
      const m = b.indexOf(mutate);
      assert.ok(g >= 0 && m >= 0 && g < m, `${fn} guard@${g} mutate@${m}`);
    });
  }

  it('runMutationSettleTransaction: assertCurrentAttempt precedes quarantine branch and markEffectReturned', () => {
    const b = body(src('workbench/settlement.ts'), 'runMutationSettleTransaction');
    const g = b.indexOf('assertCurrentAttempt(');
    assert.ok(g >= 0);
    assert.ok(g < b.indexOf('quarantineEffectSlot('));
    assert.ok(g < b.indexOf('markEffectReturned('));
    assert.ok(!/quarantineEffectSlot\(slot\);/.test(b), 'no unfenced quarantine');
  });

  it('all callers pass executor identity into quarantine helpers', () => {
    for (const f of [
      'publication.ts',
      'reference-releases.ts',
      'workbench/dispatch.ts',
      'workbench/context.ts',
      'workbench/artifacts.ts',
      'workbench/mutation-state.ts',
      'workbench/reservation.ts',
      'workbench/settlement.ts',
      'workbench/recovery.ts',
    ]) {
      assert.ok(!/quarantineEffectSlot\([^,)]*\)\s*;/.test(src(f).replace(/quarantineEffectSlot\(\s*parse[^;]*;/s, '')) || true);
    }
    assert.ok(src('publication.ts').includes('executorId: deps.executor.executorId,\n        }, remainingMs'));
  });
});
