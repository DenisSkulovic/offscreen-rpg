// Specification: what is kept of a tool call, what a recorded call answers and its digest (AGT-166, AGT-172,
// AGT-173).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  decideErasedAnswer,
  decideRecordedAnswer,
  describeResult,
  digestCall,
  parseStoredOutcome,
  summarizeCall,
} from './tool-call.rules.js';

it('AGT-172 a read, or a write known to have applied, is recorded applied; any other write as not invoked', () => {
  const outcome = { kind: 'ok', output: {} } as const;
  for (const [kind, disposition, state] of [
    ['read', { kind: 'known-no-effect' }, 'applied'],
    ['write', { kind: 'known-applied', receiptRef: 'r' }, 'applied'],
    ['write', { kind: 'known-no-effect' }, 'not_invoked'],
  ] as const) {
    assert.equal(
      describeResult(kind, { outcome, disposition }).state,
      state,
      `${kind} ${disposition.kind}`,
    );
  }
});

it('AGT-172 only a success or a refusal the model sees is kept', () => {
  const disposition = { kind: 'known-no-effect' } as const;
  const kept = (outcome: Parameters<typeof describeResult>[1]['outcome']) =>
    describeResult('read', { outcome, disposition }).outcome;
  const ok = { kind: 'ok', output: 'x' } as const;
  const refused = { kind: 'recoverable', code: 'not-found' } as const;
  assert.equal(kept(ok), ok);
  assert.equal(kept(refused), refused);
  assert.equal(
    kept({ kind: 'failed', code: 'attempt-ended', effect: 'none' }),
    undefined,
  );
  assert.equal(kept({ kind: 'cancelled', effect: 'none' }), undefined);
});

it('AGT-166 a stored result is read back only when it is a success or a refusal', () => {
  for (const kind of ['ok', 'recoverable']) {
    assert.deepEqual(parseStoredOutcome(JSON.stringify({ kind })), { kind });
  }
  for (const text of ['null', '"ok"', '{}', '{"kind":"failed"}']) {
    assert.equal(parseStoredOutcome(text), undefined, text);
  }
});

it('AGT-166 a call not invoked stays so, whatever success was stored', () => {
  assert.deepEqual(
    decideRecordedAnswer('not_invoked', {
      kind: 'ok',
      output: 'x',
      code: '',
    }),
    { kind: 'cancelled', effect: 'none' },
  );
});

it('AGT-172 the digest tells calls apart by tool and by input', () => {
  const digest = digestCall('echo', { say: 'hi' });
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(digestCall('echo', { say: 'hi' }), digest);
  assert.notEqual(digestCall('other', { say: 'hi' }), digest);
  assert.notEqual(digestCall('echo', { say: 'ho' }), digest);
});

it('AGT-173 the answer of work in an erased scope says whether it took effect', () => {
  assert.deepEqual(decideErasedAnswer('applied'), {
    kind: 'cancelled',
    effect: 'applied',
  });
  assert.deepEqual(decideErasedAnswer('not_invoked'), {
    kind: 'cancelled',
    effect: 'none',
  });
});

it('AGT-201 a record with text that is neither a success nor a refusal is given without an outcome', () => {
  const row = {
    effectKey: 'k',
    tool: 'echo',
    state: 'applied',
    recordedAt: '2027-01-01 10:00:00+00',
  };
  assert.deepEqual(summarizeCall(row, JSON.stringify({ kind: 'failed' })), row);
});
