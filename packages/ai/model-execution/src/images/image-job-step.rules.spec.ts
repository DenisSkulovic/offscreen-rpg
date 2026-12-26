// Specification: what the consumer's and provider's answers mean for the next step of a job
// (MEX-32, MEX-35, MEX-36, MEX-38).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { jobOf } from '../../test/fixtures/image-job.js';
import {
  decideNextStep,
  decideRefusal,
  decideSendRefusal,
  toJobStatus,
  toUnprovenEnding,
} from './image-job-step.rules.js';

it('MEX-32 a subject that may not go on is refused as stopped or gone', () => {
  assert.equal(decideRefusal('continue'), undefined);
  assert.equal(decideRefusal('stop'), 'stopped');
  assert.equal(decideRefusal('gone'), 'gone');
});

it('MEX-143 MEX-174 the send gate refuses for the subject first, then the margin, then the quote', () => {
  const row = jobOf({ deadline: '2026-06-01T12:10:00.000Z' });
  const facts = {
    admission: 'continue' as const,
    now: new Date('2026-06-01T12:08:00.000Z'),
    row,
    quoteMicrousd: 40_000n,
    reservedMicrousd: 40_000n,
  };
  const late = new Date('2026-06-01T12:08:00.001Z');
  assert.equal(decideSendRefusal(facts), undefined);
  assert.equal(decideSendRefusal({ ...facts, now: late }), 'deadline');
  assert.equal(
    decideSendRefusal({
      ...facts,
      admission: 'stop',
      now: late,
      quoteMicrousd: undefined,
    }),
    'stopped',
  );
  for (const quoteMicrousd of [undefined, 39_999n, 40_001n]) {
    assert.equal(
      decideSendRefusal({ ...facts, quoteMicrousd }),
      'prompt_unavailable',
    );
  }
});

it('MEX-150 MEX-152 a status read is waiting, completed, lost or failed with its charge', () => {
  for (const [kind, expected] of [
    ['queued', 'waiting'],
    ['running', 'waiting'],
    ['completed', 'completed'],
    ['not_found', 'lost'],
  ] as const) {
    assert.deepEqual(toJobStatus({ kind }), { kind: expected });
  }
  assert.deepEqual(toJobStatus({ kind: 'unavailable', reason: 'transport' }), {
    kind: 'waiting',
  });
  const charge = { state: 'unresolved', effectId: 'r' } as const;
  assert.deepEqual(toJobStatus({ kind: 'failed', errorType: 'e', charge }), {
    kind: 'failed',
    charge,
  });
});

it('MEX-38 MEX-151 the next step is another poll, a cancel after the deadline, or the finish with how it ended', () => {
  assert.deepEqual(decideNextStep({ kind: 'waiting' }, 7), {
    next: 'poll',
    pollMs: 7,
  });
  assert.deepEqual(decideNextStep({ kind: 'timeout' }, 7), { next: 'cancel' });
  for (const kind of ['completed', 'lost'] as const) {
    assert.deepEqual(decideNextStep({ kind }, 7), {
      next: 'finish',
      end: { kind },
    });
  }
});

it('MEX-36 an ending not proven unsent keeps a known id, and marks the submission unknown unless accepted', () => {
  assert.deepEqual(toUnprovenEnding(jobOf(), 'no_attempt'), {
    failure: 'no_attempt',
    submission: 'unknown',
  });
  assert.deepEqual(
    toUnprovenEnding(
      jobOf({ requestId: 'r', submission: 'accepted' }),
      'submission_unknown',
    ),
    { failure: 'submission_unknown', requestId: 'r' },
  );
});
