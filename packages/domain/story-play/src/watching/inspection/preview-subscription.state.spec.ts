// Specification: one developer's queue of preview batches (SP-149). The bound and the waiting are
// proved in preview.rules.spec and inspection.service.spec.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { PreviewSubscription } from './preview-subscription.state.js';

it('SP-149 pieces after a gap are kept and come as the next batch, and none reach a caller that left', async () => {
  const subscription = new PreviewSubscription();
  const { signal } = new AbortController();
  for (const number of [1, 2, 4]) {
    subscription.push({
      step: 1,
      from: number,
      to: number,
      text: String(number),
    });
  }
  assert.deepEqual(await subscription.take(signal), {
    step: 1,
    from: 1,
    to: 2,
    text: '12',
  });
  assert.equal(await subscription.take(AbortSignal.abort()), undefined);
  assert.deepEqual(await subscription.take(signal), {
    step: 1,
    from: 4,
    to: 4,
    text: '4',
  });
});
