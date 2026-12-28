// Specification: one open listener of a topic (SP-148, SP-180). Lost rights, abort and the periodic
// recheck are proved in progress.service.spec and inspection.service.spec.
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import { LiveListener } from './live-listener.state.js';

const turn = () => new Promise((resolve) => setImmediate(resolve));
const TOLD = { done: false, value: 'told' };
const ENDED = { done: true, value: undefined };

function listening(queued = 2, signal = new AbortController().signal) {
  const checks: ((allowed: boolean) => void)[] = [];
  const closed: LiveListener<string>[] = [];
  const listener = new LiveListener<string>(
    {
      topic: 's',
      holder: 'u',
      notice: 'told',
      signal,
      queued,
      recheckMs: 60_000,
      permit: () => new Promise((resolve) => checks.push(resolve)),
    },
    (one) => closed.push(one),
  );
  const answer = async () => {
    checks.shift()?.(true);
    await turn();
  };
  return { listener, checks, closed, answer };
}

it('SP-180 a notice that arrives during a check is delivered when it ends, without a second check', async () => {
  const { listener, checks, answer } = listening();
  listener.deliver();
  listener.deliver();
  assert.equal(checks.length, 1);
  await answer();
  assert.deepEqual(await listener.next(), TOLD);
  await listener.return();
});

it('SP-180 unread notices are kept up to the bound', async () => {
  const { listener, answer } = listening();
  for (let n = 0; n < 3; n += 1) {
    listener.deliver();
    await answer();
  }
  await listener.return();
  const taken: boolean[] = [];
  for (let n = 0; n < 3; n += 1) {
    taken.push((await listener.next()).done === true);
  }
  assert.deepEqual(taken, [false, false, true]);
});

it('SP-148 notices not yet taken are one where one may wait, also before the first wait', async () => {
  const controller = new AbortController();
  const { listener, answer } = listening(1, controller.signal);
  listener.deliver();
  await answer();
  listener.deliver();
  await answer();
  assert.deepEqual(await listener.next(), TOLD);
  const next = listener.next();
  controller.abort();
  assert.deepEqual(await next, ENDED);
});

it('SP-148 a caller that left is told nothing, even with a notice waiting', async () => {
  const controller = new AbortController();
  const { listener, answer } = listening(1, controller.signal);
  listener.deliver();
  await answer();
  controller.abort();
  assert.deepEqual(await listener.next(), ENDED);
});

it('SP-180 SP-198 a listener is released once, and a notice after it checks nothing', async () => {
  const controller = new AbortController();
  const { listener, checks, closed } = listening(2, controller.signal);
  await listener.return();
  controller.abort();
  listener.close();
  listener.deliver();
  assert.deepEqual(closed, [listener]);
  assert.equal(checks.length, 0);
});

it('SP-180 a notice waiting on a periodic check is not lost to the next periodic check', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    const { listener, answer } = listening();
    vi.advanceTimersByTime(60_000);
    listener.deliver();
    vi.advanceTimersByTime(60_000);
    await answer();
    await listener.return();
    assert.equal((await listener.next()).done, false);
  } finally {
    vi.useRealTimers();
  }
});
