import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { LibraryError } from '../dist/server/capture.js';
import {
  acknowledgePermitIssue,
  createReservedEffectSlot,
  issuePermit,
  markEffectReturned,
  quarantineEffectSlot,
  recoverIssuePermit,
  retireHolderForRecovery,
  settleEffectVerified,
} from '../dist/internal/effects.js';

const ITEM = '00000000-0000-4000-8000-000000000101';
const DIGEST = '630fe93aa2cfc4650eadf9f5cdfb668d7116d71356e5297bc235515a0606e485';
const BAD_DIGEST = 'f'.repeat(64);
const P = (n) => `00000000-0000-4000-8000-00000000020${n}`;
const A = (n) => `00000000-0000-4000-8000-00000000030${n}`;
const EX = 'executor-a';
const EXIT = '00000000-0000-4000-8000-000000000401';
const REF = {
  documentId: '00000000-0000-4000-8000-000000000501',
  revisionId: '9502c5004bdddacf10959f2063b4fe78eafaa1e61cdf3d040d49d1f73dbea023',
  generation: 1,
};
const key = { originalId: ITEM, expectedRequestDigest: DIGEST };
const stopped = { executorId: EX, stoppedExecutors: [{ executorId: EX, exitReceiptId: EXIT }] };
const live = { executorId: 'executor-b', stoppedExecutors: [] };

const base = () =>
  createReservedEffectSlot({ originalItemId: ITEM, originalCanonical: '{"k":1}', originalDigest: DIGEST });
const issue = (slot, n) =>
  acknowledgePermitIssue(issuePermit(slot, { executorId: EX, attemptId: A(n), permitId: P(n) }), 'confirmed');
const refuses = (fn, code) =>
  assert.throws(fn, (e) => e instanceof LibraryError && (code === undefined || e.code === code));
const input = (n) => ({ executorId: 'executor-b', attemptId: A(n), permitId: P(n) });

describe('LIB-E1-R03 T02 permit custody (runtime, pure state machine)', () => {
  it('ordinary duplicate while issued issues no new permit', () => {
    const s = issue(base(), 1);
    refuses(() => issuePermit(s, input(2)), 'not-eligible');
    assert.equal(s.attemptCount, 1);
  });
  it('ordinary duplicate after returned uncertain or busy refuses', () => {
    for (const outcome of ['unavailable', 'busy']) {
      const s = markEffectReturned(issue(base(), 1), { permitId: P(1), executorId: EX, outcomeCode: outcome });
      refuses(() => issuePermit(s, input(2)), 'not-eligible');
    }
  });
  it('ordinary duplicate after retired holder refuses', () => {
    const s = retireHolderForRecovery(issue(base(), 1), { priorExecutorId: EX, exitReceiptId: EXIT }, stopped);
    refuses(() => issuePermit(s, input(2)), 'not-eligible');
  });
  it('explicit recovery issues attempt two and it settles successfully', () => {
    const r = markEffectReturned(issue(base(), 1), { permitId: P(1), executorId: EX, outcomeCode: 'busy' });
    const s2 = acknowledgePermitIssue(recoverIssuePermit(r, key, live, input(2)), 'confirmed');
    assert.equal(s2.attemptCount, 2);
    const ret = markEffectReturned(s2, { permitId: P(2), executorId: 'executor-b', outcomeCode: 'verified' });
    const done = settleEffectVerified(ret, {
      permitId: P(2), executorId: 'executor-b', attemptNumber: 2, confirmedRef: REF,
    });
    assert.equal(done.attempts[1].state, 'verified');
  });
  it('third attempt refuses', () => {
    let r = markEffectReturned(issue(base(), 1), { permitId: P(1), executorId: EX, outcomeCode: 'busy' });
    let s2 = acknowledgePermitIssue(recoverIssuePermit(r, key, live, input(2)), 'confirmed');
    s2 = markEffectReturned(s2, { permitId: P(2), executorId: 'executor-b', outcomeCode: 'busy' });
    refuses(() => recoverIssuePermit(s2, key, live, input(3)), 'not-eligible');
  });
  it('live holder takeover refuses', () => {
    refuses(() => recoverIssuePermit(issue(base(), 1), key, live, input(2)), 'not-eligible');
  });
  it('changed original request digest refuses before any permit', () => {
    const r = markEffectReturned(issue(base(), 1), { permitId: P(1), executorId: EX, outcomeCode: 'busy' });
    refuses(() => recoverIssuePermit(r, { ...key, expectedRequestDigest: BAD_DIGEST }, live, input(2)));
  });
  it('stale attempt callback cannot settle or quarantine the current attempt', () => {
    const r = markEffectReturned(issue(base(), 1), { permitId: P(1), executorId: EX, outcomeCode: 'busy' });
    const s2 = acknowledgePermitIssue(recoverIssuePermit(r, key, live, input(2)), 'confirmed');
    refuses(() => markEffectReturned(s2, { permitId: P(1), executorId: EX, outcomeCode: 'verified' }), 'conflict');
    refuses(() => settleEffectVerified(s2, { permitId: P(1), executorId: EX, attemptNumber: 1, confirmedRef: REF }), 'conflict');
    refuses(() => quarantineEffectSlot(s2, { permitId: P(1), attemptNumber: 1 }), 'conflict');
    assert.equal(quarantineEffectSlot(s2, { permitId: P(2), attemptNumber: 2 }).disposition, 'quarantined');
  });
});

describe('LIB-E1-R03 T02 server rules (source-structure only; NOT runtime-proven)', () => {
  const context = readFileSync(new URL('../src/server/workbench/context.ts', import.meta.url), 'utf8');
  const reservation = readFileSync(new URL('../src/server/workbench/reservation.ts', import.meta.url), 'utf8');
  const artifacts = readFileSync(new URL('../src/server/workbench/artifacts.ts', import.meta.url), 'utf8');
  const mutationState = readFileSync(new URL('../src/server/workbench/mutation-state.ts', import.meta.url), 'utf8');
  const dispatch = readFileSync(new URL('../src/server/workbench/dispatch.ts', import.meta.url), 'utf8');
  const settlement = readFileSync(new URL('../src/server/workbench/settlement.ts', import.meta.url), 'utf8');
  it('settlement has no attempt-ceiling rejection; quarantine is bound to the permit; busy is returned', () => {
    assert.ok(!context.includes('slot.attemptCount >= 2 && current'));
    assert.ok(!reservation.includes('slot.attemptCount >= 2 && current'));
    assert.ok(!artifacts.includes('slot.attemptCount >= 2 && current'));
    assert.ok(!mutationState.includes('slot.attemptCount >= 2 && current'));
    assert.ok(!dispatch.includes('slot.attemptCount >= 2 && current'));
    assert.ok(!settlement.includes('slot.attemptCount >= 2 && current'));
    assert.match(dispatch, /quarantineEffectSlot\(slot, expected\)/);
    assert.match(dispatch, /code === 'unavailable' \|\| code === 'busy'/);
  });
});

describe('LIB-E1-R03 T02 recovery revalidation (source-order structure; NOT runtime-proven)', () => {
  const src = readFileSync(new URL('../src/server/workbench/recovery.ts', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('async function issueRecoveredMutationPermit('), src.indexOf('export async function recoverMutation('));
  const at = (needle) => {
    const i = body.indexOf(needle);
    assert.ok(i >= 0, needle);
    return i;
  };
  it('off-lock evidence + namespace validation precede the permit transaction and recoverIssuePermit', () => {
    const permit = at('recoverIssuePermit(');
    const tx = at("libraryPolicy('mutation'");
    for (const n of ['loadPendingMutationContext(', 'verifyMutationConsultationsOffLock(', 'resolveNamespace(']) {
      assert.ok(at(n) < tx && at(n) < permit, n);
    }
  });
  it('in-tx checks precede recoverIssuePermit', () => {
    const permit = at('recoverIssuePermit(');
    for (const n of ['assertInvocationBinding(', 'pendingInvocationId !== request.invocationId', 'stageRow.fence !== mutationRow.expectedFence', 'grantTuplesFromStageRow(stageRow)', 'assertNamespaceBinding(', 'record.capturedGrantTuples', 'mutationRow.requestCanonical !== recoveryCommitment.canonical']) {
      assert.ok(at(n) < permit, n);
    }
  });
});
