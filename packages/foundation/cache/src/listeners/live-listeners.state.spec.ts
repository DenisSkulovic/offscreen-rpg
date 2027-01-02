// Specification: the open listeners of one consumer. A notice reaches those of its topic (CA-51),
// and those a holder has open are counted (CA-57).
import { expect, test, vi } from 'vitest';
import { LiveListeners } from './live-listeners.state.js';

function setup() {
  const liveListeners = new LiveListeners<string>();
  const open = (
    topic: string,
    holder = 'u',
    signal = new AbortController().signal,
  ) =>
    liveListeners.open({
      topic,
      holder,
      notice: topic,
      signal,
      tickMs: 60_000,
      pauseMs: 1000,
      permit: () => Promise.resolve(true),
    });
  return { liveListeners, open };
}

test('CA-51 a notice reaches the listeners of its topic, and a gap reaches all', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  const { liveListeners, open } = setup();
  const a = open('a');
  const b = open('b');

  liveListeners.announce('a');
  const ofTopic = await a.next();
  liveListeners.announceAll();
  const next = Promise.all([a.next(), b.next()]);
  await vi.advanceTimersByTimeAsync(1000);
  const ofGap = await next;

  expect(ofTopic).toStrictEqual({ done: false, value: 'a' });
  expect(ofGap).toStrictEqual([
    { done: false, value: 'a' },
    { done: false, value: 'b' },
  ]);
});

test('CA-50 CA-57 open listeners are counted, in all and for one holder of one topic, until they leave', async () => {
  const { liveListeners, open } = setup();
  const first = open('a');
  open('a');
  open('b');
  open('a', 'other');

  const whileOpen = [liveListeners.size, liveListeners.count('u', 'a')];
  await first.return();
  const afterLeaving = liveListeners.count('u', 'a');
  open('a', 'u', AbortSignal.abort());

  expect(whileOpen).toStrictEqual([4, 2]);
  expect(afterLeaving).toBe(1);
  expect(liveListeners.size).toBe(3);
});
