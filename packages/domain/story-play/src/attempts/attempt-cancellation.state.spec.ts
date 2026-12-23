// Specification: an admitted attempt's whole life: one execution, permission to go on, its end and the
// report of it (SP-45, SP-46, SP-50, SP-64, SP-80 to SP-85, SP-175, SP-202, SP-207, SP-224, SP-227).
// Usage is its fake and the rows are scripted; the locks are proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { AttemptCancellation } from './attempt-cancellation.state.js';

it('SP-50 the caller’s cancellation, before or during the turn, cancels it', () => {
  const outer = new AbortController();
  const during = new AttemptCancellation(outer.signal);
  assert.equal(during.isCancelled, false);
  outer.abort();
  assert.equal(during.isCancelled, true);
  assert.equal(new AttemptCancellation(outer.signal).isCancelled, true);
});
