// Specification: one change subscription (SP-180). Lost rights, abort and the periodic recheck are
// proved in progress.service.spec.
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import { Subscription } from './subscription.state.js';

const turn = () => new Promise((resolve) => setImmediate(resolve));

function subscribed() {
  const checks: ((allowed: boolean) => void)[] = [];
  const closed: Subscription[] = [];
  const controller = new AbortController();
  const subscription = new Subscription({
    actor: { userId: 'u' },
    storyId: 's',
    signal: controller.signal,
    recheckMs: 60_000,
    queuedNotices: 2,
    readAllowed: () => new Promise((resolve) => checks.push(resolve)),
    onClose: (one) => closed.push(one),
  });
  const answer = async () => {
    checks.shift()?.(true);
    await turn();
  };
  return { subscription, checks, closed, controller, answer };
}

it('SP-180 a notice that arrives during a check is delivered when it ends, without a second check', async () => {
  const { subscription, checks, answer } = subscribed();
  subscription.deliver();
  subscription.deliver();
  assert.equal(checks.length, 1);
  await answer();
  assert.deepEqual(await subscription.next(), {
    done: false,
    value: { storyId: 's' },
  });
  await subscription.return();
});

it('SP-180 unread notices are kept up to the bound', async () => {
  const { subscription, answer } = subscribed();
  for (let n = 0; n < 3; n += 1) {
    subscription.deliver();
    await answer();
  }
  await subscription.return();
  const taken: boolean[] = [];
  for (let n = 0; n < 3; n += 1) {
    taken.push((await subscription.next()).done === true);
  }
  assert.deepEqual(taken, [false, false, true]);
});

it('SP-180 SP-198 a subscription is released once, and a notice after it checks nothing', async () => {
  const { subscription, checks, closed, controller } = subscribed();
  await subscription.return();
  controller.abort();
  subscription.close();
  subscription.deliver();
  assert.deepEqual(closed, [subscription]);
  assert.equal(checks.length, 0);
});

it('SP-180 a notice waiting on a periodic check is not lost to the next periodic check', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const { subscription, answer } = subscribed();
    vi.advanceTimersByTime(60_000);
    subscription.deliver();
    vi.advanceTimersByTime(60_000);
    await answer();
    await subscription.return();
    assert.equal((await subscription.next()).done, false);
  } finally {
    vi.useRealTimers();
  }
});
