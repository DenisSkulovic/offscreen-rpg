// Specification: one developer's pending change hint (SP-148).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ChangeSubscription } from './change-subscription.state.js';

it('SP-148 hints not yet taken are one, also a hint that came before the wait', async () => {
  const subscription = new ChangeSubscription('s');
  const controller = new AbortController();
  subscription.hint();
  subscription.hint();
  assert.equal(await subscription.take(controller.signal), true);
  const next = subscription.take(controller.signal);
  controller.abort();
  subscription.end();
  assert.equal(await next, false);
});

it('SP-148 a caller that left is told nothing, even with a hint pending', async () => {
  const subscription = new ChangeSubscription('s');
  subscription.hint();
  assert.equal(await subscription.take(AbortSignal.abort()), false);
});
