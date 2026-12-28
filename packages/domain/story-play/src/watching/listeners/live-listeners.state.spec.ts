// Specification: the open listeners of one service. A notice reaches those of its topic (SP-180),
// and those a holder has open are counted (SP-198).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { LiveListeners } from './live-listeners.state.js';

const turn = () => new Promise((resolve) => setImmediate(resolve));

function opened(signal = new AbortController().signal) {
  const listeners = new LiveListeners<string>();
  const open = (topic: string, holder = 'u', left = signal) =>
    listeners.open({
      topic,
      holder,
      notice: topic,
      signal: left,
      queued: 1,
      permit: () => Promise.resolve(true),
    });
  return { listeners, open };
}

it('SP-180 SP-148 a notice reaches the listeners of its topic, and a gap reaches all', async () => {
  const { listeners, open } = opened();
  const a = open('a');
  const b = open('b');
  listeners.announce('a');
  await turn();
  assert.deepEqual(await a.next(), { done: false, value: 'a' });
  listeners.announceAll();
  await turn();
  assert.deepEqual(await a.next(), { done: false, value: 'a' });
  assert.deepEqual(await b.next(), { done: false, value: 'b' });
});

it('SP-198 open listeners are counted, in all and for one holder of one topic, until they leave', async () => {
  const { listeners, open } = opened();
  const first = open('a');
  open('a');
  open('b');
  open('a', 'other');
  assert.equal(listeners.size, 4);
  assert.equal(listeners.count('u', 'a'), 2);
  await first.return();
  assert.equal(listeners.count('u', 'a'), 1);
  open('a', 'u', AbortSignal.abort());
  assert.equal(listeners.size, 3);
});
