// Specification: an admitted attempt's whole life: one execution, permission to go on, its end and the
// report of it (SP-45, SP-46, SP-50, SP-64, SP-80 to SP-85, SP-175, SP-202, SP-207, SP-224, SP-227).
// Usage is its fake and the rows are scripted; the locks are proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { AttemptCancellation } from './attempt-cancellation.state.js';

it('SP-50 the caller’s cancellation, before or during the turn, cancels it', () => {
  const outer = new AbortController();
  const during = new AttemptCancellation(outer.signal);
  assert.equal(during.signal.aborted, false);
  outer.abort();
  assert.equal(during.signal.aborted, true);
  assert.equal(new AttemptCancellation(outer.signal).signal.aborted, true);
});

it('SP-301 a stop from outside passes on its reason, before or during the turn, and cancels nothing', () => {
  const outer = new AbortController();
  const during = new AttemptCancellation(outer.signal);
  const reason = new Error('the Worker shuts down');
  outer.abort(reason);
  const before = new AttemptCancellation(outer.signal);
  for (const cancellation of [during, before]) {
    assert.ok(cancellation.signal.reason === reason, 'the outer reason');
    assert.equal(cancellation.wasStopped, false);
  }
});
