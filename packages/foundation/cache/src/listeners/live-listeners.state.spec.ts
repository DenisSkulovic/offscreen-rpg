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

/** Listeners whose next notice is awaited, named in the order in which they were told. */
function awaited(open: ReturnType<typeof setup>['open'], ...topics: string[]) {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  const told: string[] = [];
  const all = Promise.all(
    topics.map(async (topic) => {
      await open(topic).next();
      told.push(topic);
    }),
  );
  return { told, all };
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
  liveListeners.announceAll(1000);
  const next = Promise.all([a.next(), b.next()]);
  await vi.advanceTimersByTimeAsync(1000);
  const ofGap = await next;

  expect(ofTopic).toStrictEqual({ done: false, value: 'a' });
  expect(ofGap).toStrictEqual([
    { done: false, value: 'a' },
    { done: false, value: 'b' },
  ]);
});

test('CA-51 after a gap every listener is told within the given time, each at its own moment', async () => {
  vi.spyOn(Math, 'random').mockReturnValueOnce(0.2).mockReturnValueOnce(0.999);
  const { liveListeners, open } = setup();
  const { told, all } = awaited(open, 'a', 'b');

  liveListeners.announceAll(1000);
  await vi.advanceTimersByTimeAsync(199);
  const before = [...told];
  await vi.advanceTimersByTimeAsync(1);
  const first = [...told];
  await vi.advanceTimersByTimeAsync(800);
  await all;

  expect([before, first, told]).toStrictEqual([[], ['a'], ['a', 'b']]);
});

test('CA-51 a listener closed before its moment after a gap asks nothing', async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const { liveListeners } = setup();
  const permit = vi.fn(() => Promise.resolve(true));
  const listener = liveListeners.open({
    topic: 'a',
    holder: 'u',
    notice: 'a',
    signal: new AbortController().signal,
    tickMs: 60_000,
    pauseMs: 1000,
    permit,
  });
  const next = listener.next();

  liveListeners.announceAll(1000);
  await vi.advanceTimersByTimeAsync(100);
  await listener.return();
  await vi.advanceTimersByTimeAsync(1000);

  expect(await next).toStrictEqual({ done: true, value: 'left' });
  expect(permit).not.toHaveBeenCalled();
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
