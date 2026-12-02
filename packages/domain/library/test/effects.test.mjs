import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import {
  abandonEffectSlot,
  acknowledgePermitIssue,
  assertRecoveryDigest,
  authorizeOriginPermit,
  createReservedEffectSlot,
  issuePermit,
  markEffectReturned,
  quarantineEffectSlot,
  recoverIssuePermit,
  replayEffectPermit,
  retireHolderForRecovery,
  settleEffectVerified,
} from '../dist/internal/effects.js';

const ITEM_ID = '00000000-0000-4000-8000-000000000101';
const DIGEST = '630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485';
const CANONICAL = '{"kind":"genesis-entry"}';

const PERMIT_1 = '00000000-0000-4000-8000-000000000201';
const PERMIT_2 = '00000000-0000-4000-8000-000000000202';
const PERMIT_3 = '00000000-0000-4000-8000-000000000203';

const ATTEMPT_1 = '00000000-0000-4000-8000-000000000301';
const ATTEMPT_2 = '00000000-0000-4000-8000-000000000302';
const ATTEMPT_3 = '00000000-0000-4000-8000-000000000303';

const EXECUTOR_A = 'executor-a';
const EXECUTOR_B = 'executor-b';
const EXIT_RECEIPT = '00000000-0000-4000-8000-000000000401';

const REF = {
  documentId: '00000000-0000-4000-8000-000000000501',
  revisionId: '9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023',
  generation: 1,
};

const recoveryKey = {
  originalId: ITEM_ID,
  expectedRequestDigest: DIGEST,
};

function baseSlot() {
  return createReservedEffectSlot({
    originalItemId: ITEM_ID,
    originalCanonical: CANONICAL,
    originalDigest: DIGEST,
  });
}

function issueConfirmed(slot, permitId, attemptId, executorId = EXECUTOR_A) {
  const prepared = issuePermit(slot, { executorId, attemptId, permitId });
  return acknowledgePermitIssue(prepared, 'confirmed');
}

function recoverConfirmed(slot, permitId, attemptId, executorId = EXECUTOR_A) {
  const executor = { executorId, deadlineEpochMs: Date.now() + 60_000, stoppedExecutors: [] };
  const prepared = recoverIssuePermit(slot, recoveryKey, executor, { executorId, attemptId, permitId });
  return acknowledgePermitIssue(prepared, 'confirmed');
}

function assertLibraryError(fn, code) {
  assert.throws(fn, (error) => error instanceof LibraryError && error.code === code);
}

describe('effects permit transitions', () => {
  it('lost permit acknowledgement does not authorize origin', () => {
    const prepared = issuePermit(baseSlot(), {
      executorId: EXECUTOR_A,
      attemptId: ATTEMPT_1,
      permitId: PERMIT_1,
    });
    assertLibraryError(() => acknowledgePermitIssue(prepared, 'unknown'), 'uncertain');
    assertLibraryError(
      () => authorizeOriginPermit(prepared, PERMIT_1, EXECUTOR_A),
      'not-eligible',
    );
    assert.equal(prepared.attemptCount, 0);
  });

  it('an old attempt callback does not settle', () => {
    let slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    slot = markEffectReturned(slot, {
      permitId: PERMIT_1,
      executorId: EXECUTOR_A,
      outcomeCode: 'busy',
    });
    slot = recoverConfirmed(slot, PERMIT_2, ATTEMPT_2, EXECUTOR_B);
    slot = markEffectReturned(slot, {
      permitId: PERMIT_2,
      executorId: EXECUTOR_B,
      outcomeCode: 'ok',
    });
    assertLibraryError(
      () =>
        settleEffectVerified(slot, {
          permitId: PERMIT_1,
          executorId: EXECUTOR_A,
          attemptNumber: 1,
          confirmedRef: REF,
        }),
      'conflict',
    );
  });

  it('a live holder cannot be taken over', () => {
    const slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    assertLibraryError(
      () =>
        recoverIssuePermit(
          slot,
          recoveryKey,
          { executorId: EXECUTOR_B, deadlineEpochMs: Date.now() + 60_000, stoppedExecutors: [] },
          { executorId: EXECUTOR_B, attemptId: ATTEMPT_2, permitId: PERMIT_2 },
        ),
      'not-eligible',
    );
    assertLibraryError(
      () =>
        issuePermit(slot, {
          executorId: EXECUTOR_B,
          attemptId: ATTEMPT_2,
          permitId: PERMIT_2,
        }),
      'not-eligible',
    );
  });

  it('attempt 3 never authorizes', () => {
    let slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    slot = markEffectReturned(slot, {
      permitId: PERMIT_1,
      executorId: EXECUTOR_A,
      outcomeCode: 'busy',
    });
    slot = recoverConfirmed(slot, PERMIT_2, ATTEMPT_2);
    slot = markEffectReturned(slot, {
      permitId: PERMIT_2,
      executorId: EXECUTOR_A,
      outcomeCode: 'busy',
    });
    assertLibraryError(
      () =>
        issuePermit(slot, {
          executorId: EXECUTOR_A,
          attemptId: ATTEMPT_3,
          permitId: PERMIT_3,
        }),
      'not-eligible',
    );
    assert.equal(slot.attemptCount, 2);
  });

  it('a foreign or unknown holder is refused', () => {
    const slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    assertLibraryError(
      () => authorizeOriginPermit(slot, PERMIT_1, EXECUTOR_B),
      'conflict',
    );
    assertLibraryError(
      () => authorizeOriginPermit(slot, '00000000-0000-4000-8000-000000000999', EXECUTOR_A),
      'conflict',
    );
    assertLibraryError(
      () =>
        markEffectReturned(slot, {
          permitId: PERMIT_1,
          executorId: EXECUTOR_B,
          outcomeCode: 'ok',
        }),
      'conflict',
    );
  });

  it('a retired stale callback cannot settle', () => {
    let slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    slot = retireHolderForRecovery(
      slot,
      { priorExecutorId: EXECUTOR_A, exitReceiptId: EXIT_RECEIPT },
      {
        executorId: EXECUTOR_B,
        deadlineEpochMs: Date.now() + 60_000,
        stoppedExecutors: [{ executorId: EXECUTOR_A, exitReceiptId: EXIT_RECEIPT }],
      },
    );
    slot = recoverConfirmed(slot, PERMIT_2, ATTEMPT_2, EXECUTOR_B);
    assertLibraryError(
      () =>
        settleEffectVerified(slot, {
          permitId: PERMIT_1,
          executorId: EXECUTOR_A,
          attemptNumber: 1,
          confirmedRef: REF,
        }),
      'conflict',
    );
  });

  it('a stopped-executor receipt can retire the prior slot and issue the next attempt', () => {
    let slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    const executor = {
      executorId: EXECUTOR_B,
      deadlineEpochMs: Date.now() + 60_000,
      stoppedExecutors: [{ executorId: EXECUTOR_A, exitReceiptId: EXIT_RECEIPT }],
    };
    slot = retireHolderForRecovery(
      slot,
      { priorExecutorId: EXECUTOR_A, exitReceiptId: EXIT_RECEIPT },
      executor,
    );
    slot = recoverIssuePermit(slot, recoveryKey, executor, {
      executorId: EXECUTOR_B,
      attemptId: ATTEMPT_2,
      permitId: PERMIT_2,
    });
    slot = acknowledgePermitIssue(slot, 'confirmed');
    authorizeOriginPermit(slot, PERMIT_2, EXECUTOR_B);
    assert.equal(slot.attemptCount, 2);
    assert.equal(slot.attempts.length, 2);
    assert.equal(slot.attempts[0].state, 'retired-unknown');
    assert.equal(slot.attempts[1].state, 'issued');
  });

  it('mismatched digest refuses before any transition', () => {
    const slot = baseSlot();
    const wrongKey = {
      originalId: ITEM_ID,
      expectedRequestDigest: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    };
    assertLibraryError(() => assertRecoveryDigest(slot, wrongKey), 'conflict');
    assertLibraryError(() => abandonEffectSlot(slot, wrongKey), 'conflict');
  });

  it('does not mint a fresh permit for verified or issued duplicates', () => {
    let slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    const replay = replayEffectPermit(slot);
    assert.equal(replay.permitId, PERMIT_1);
    assert.equal(replay.replayed, true);
    assertLibraryError(
      () =>
        issuePermit(slot, {
          executorId: EXECUTOR_A,
          attemptId: ATTEMPT_2,
          permitId: PERMIT_2,
        }),
      'not-eligible',
    );

    slot = markEffectReturned(slot, {
      permitId: PERMIT_1,
      executorId: EXECUTOR_A,
      outcomeCode: 'ok',
    });
    slot = settleEffectVerified(slot, {
      permitId: PERMIT_1,
      executorId: EXECUTOR_A,
      attemptNumber: 1,
      confirmedRef: REF,
    });
    assertLibraryError(() => replayEffectPermit(slot), 'not-eligible');
    assertLibraryError(
      () =>
        issuePermit(slot, {
          executorId: EXECUTOR_A,
          attemptId: ATTEMPT_2,
          permitId: PERMIT_2,
        }),
      'not-eligible',
    );
  });

  it('quarantine and abandon are terminal dispositions', () => {
    let slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    slot = quarantineEffectSlot(slot);
    assertLibraryError(
      () =>
        issuePermit(slot, {
          executorId: EXECUTOR_A,
          attemptId: ATTEMPT_2,
          permitId: PERMIT_2,
        }),
      'not-eligible',
    );

    const abandoned = abandonEffectSlot(baseSlot(), recoveryKey);
    assert.deepEqual(abandoned.held, { originalItemId: ITEM_ID, disposition: 'abandoned' });
    assertLibraryError(
      () =>
        issuePermit(abandoned.slot, {
          executorId: EXECUTOR_A,
          attemptId: ATTEMPT_1,
          permitId: PERMIT_1,
        }),
      'not-eligible',
    );
  });

  it('confirmed success of the current permit moves the slot to verified', () => {
    let slot = issueConfirmed(baseSlot(), PERMIT_1, ATTEMPT_1);
    slot = markEffectReturned(slot, {
      permitId: PERMIT_1,
      executorId: EXECUTOR_A,
      outcomeCode: 'ok',
    });
    slot = settleEffectVerified(slot, {
      permitId: PERMIT_1,
      executorId: EXECUTOR_A,
      attemptNumber: 1,
      confirmedRef: REF,
    });
    assert.equal(slot.attempts[0].state, 'verified');
    assertLibraryError(
      () =>
        settleEffectVerified(slot, {
          permitId: PERMIT_1,
          executorId: EXECUTOR_A,
          attemptNumber: 1,
          confirmedRef: REF,
        }),
      'conflict',
    );
  });
});