// Specification: whether a reply's output may be kept and what the settlement makes of the call
// (MEX-15, MEX-16).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { StepOutcome } from '@offscreen/models/execution';
import { sentOutcome } from '../../test/fixtures/call-world.js';
import { isAcceptable, toSettledResult } from './settlement.rules.js';
import type { Closed } from './record/model-call.types.js';

const proposals = {
  kind: 'proposals' as const,
  calls: [{ toolCallId: 'c1', toolName: 'look', input: { a: 1 } }],
  responseMessages: [],
};

it('MEX-70 only an answer or proposals with confirmed cleanup and no cancellation are kept', () => {
  assert.equal(isAcceptable(sentOutcome(), false), true);
  assert.equal(isAcceptable(sentOutcome({ result: proposals }), false), true);
  assert.equal(isAcceptable(sentOutcome(), true), false);
  assert.equal(
    isAcceptable(sentOutcome({ cleanup: 'unconfirmed' }), false),
    false,
  );
  for (const result of [
    { kind: 'refused', code: 'final_only_proposal' },
    { kind: 'failed', code: 'empty_answer' },
    { kind: 'unknown', code: 'native_threw' },
    { kind: 'cancelled', code: 'caller_abort' },
  ] as const) {
    assert.equal(
      isAcceptable(sentOutcome({ result }), false),
      false,
      result.kind,
    );
  }
});

const toClosed = (kind: Closed['kind']): Closed =>
  kind === 'accepted' ? { kind, digest: 'd'.repeat(64) } : { kind };

const settled = (
  done: Closed['kind'],
  over: {
    outcome?: StepOutcome;
    cancelled?: boolean;
    cutOff?: boolean;
  } = {},
) =>
  toSettledResult(toClosed(done), {
    outcome: sentOutcome(),
    cancelled: false,
    cutOff: false,
    callId: 'call-1',
    resultText: 'text',
    ...over,
  });

it('MEX-16 MEX-73 a committed digest is the accepted result, and an undecided settlement is passed on', () => {
  assert.deepEqual(settled('accepted'), {
    kind: 'accepted',
    callId: 'call-1',
    digest: 'd'.repeat(64),
    resultText: 'text',
  });
  assert.equal(settled('changed'), 'changed');
  assert.equal(settled('usage-refused'), 'usage-refused');
});

it('MEX-71 MEX-72 an unused result fails as cancelled, deadline or model_failure, and only cancelled proposals are handed back', () => {
  const offered = sentOutcome({ result: proposals });
  assert.deepEqual(settled('stopped', { outcome: offered }), {
    kind: 'failed',
    reason: 'cancelled',
    unusedCalls: [{ toolCallId: 'c1', toolName: 'look', input: { a: 1 } }],
  });
  assert.deepEqual(settled('settled', { cancelled: true, cutOff: true }), {
    kind: 'failed',
    reason: 'cancelled',
  });
  assert.deepEqual(settled('settled', { outcome: offered }), {
    kind: 'failed',
    reason: 'model_failure',
  });
  assert.deepEqual(settled('settled', { cutOff: true }), {
    kind: 'failed',
    reason: 'deadline',
  });
  assert.deepEqual(
    settled('settled', {
      outcome: sentOutcome({
        result: { kind: 'failed', code: 'deadline_exhausted' },
      }),
    }),
    { kind: 'failed', reason: 'deadline' },
  );
});
