// Specification: one open listener of a topic (CA-50, CA-52 to CA-56, CA-65, CA-67 to CA-70).
import { expect, test, vi } from 'vitest';
import { LiveListener } from './live-listener.state.js';
import type { ListenerInput } from './live-listener.state.js';
import {
  deliver,
  listenerSetup,
  PAUSE_MS,
  TICK_MS,
  turn,
} from '../../test/fixtures/listener-setup.js';
import type { Ending } from '../../test/fixtures/listener-setup.js';

const TOLD = { done: false, value: 'told' };
const QUIET = { done: false, value: 'quiet' };
const LEFT = { done: true, value: 'left' };
const REFUSED = { done: true, value: 'refused' };

function setup(
  given: Partial<ListenerInput<string>> = {},
): ReturnType<typeof listenerSetup> {
  return listenerSetup(LiveListener, given);
}

test('CA-52 permission is asked only while the reader waits, and right before it is told', async () => {
  const { liveListener, checks, take, answer } = setup();

  liveListener.deliver();
  await turn();
  const beforeRead = checks.length;
  const { taken } = take();
  await turn();
  const duringRead = [checks.length, taken.with];
  await answer();

  expect(beforeRead).toBe(0);
  expect(duringRead).toStrictEqual([1, undefined]);
  expect(taken.with).toStrictEqual(TOLD);
});

test('CA-52 a change that waited for a slow reader is not told once the right is gone', async () => {
  const { liveListener, take, answer, pass, tellOne } = setup();
  await tellOne();
  liveListener.deliver();

  const second = take();
  await pass(PAUSE_MS);
  await answer(false);

  expect(second.taken.with).toStrictEqual(REFUSED);
});

test('CA-53 a change announced during a check is told by that answer, without a second check', async () => {
  const { liveListener, checks, take, answer } = setup();
  const first = take();
  await turn();
  liveListener.deliver();
  await turn();

  liveListener.deliver();
  await answer();
  const second = take();
  await turn();

  expect(first.taken.with).toStrictEqual(TOLD);
  expect([checks.length, second.taken.with]).toStrictEqual([0, undefined]);
  await liveListener.return();
});

test('CA-53 a change announced while the reader takes nothing is told at its next read', async () => {
  const { liveListener, take, answer, pass, tellOne } = setup();
  await tellOne();

  liveListener.deliver();
  await turn();
  const second = take();
  await pass(PAUSE_MS);
  await answer();

  expect(second.taken.with).toStrictEqual(TOLD);
});

test('CA-55 however many changes were announced, one is told', async () => {
  const { liveListener, take, answer } = setup();
  liveListener.deliver();
  liveListener.deliver();
  liveListener.deliver();
  const first = take();
  await turn();
  await answer();

  const second = take();
  await turn();

  expect(first.taken.with).toStrictEqual(TOLD);
  expect(second.taken.with).toBeUndefined();
  await liveListener.return();
});

test('CA-68 changes that follow a notice are told once, when its pause ends, and asked about only then', async () => {
  const { liveListener, checks, take, answer, pass, tellOne } = setup();
  await tellOne();
  const { taken } = take();
  liveListener.deliver();
  await pass(PAUSE_MS / 2);
  liveListener.deliver();
  await pass(PAUSE_MS / 2 - 1);
  const during = checks.length;

  await pass(1);
  const asked = checks.length;
  await answer();
  const third = take();
  await pass(PAUSE_MS);

  expect([during, asked]).toStrictEqual([0, 1]);
  expect(taken.with).toStrictEqual(TOLD);
  expect([checks.length, third.taken.with]).toStrictEqual([0, undefined]);
  await liveListener.return();
});

test('CA-68 a reader that took longer than the pause waits no further', async () => {
  const { liveListener, checks, take, pass, tellOne } = setup();
  await tellOne();
  liveListener.deliver();
  await pass(PAUSE_MS);

  take();
  await turn();

  expect(checks.length).toBe(1);
  await liveListener.return();
});

test('CA-68 CA-67 a quiet value starts no pause, and a pause brings no quiet value early', async () => {
  const { liveListener, checks, take, answer, pass, tellOne } = setup();
  await tellOne();
  const quiet = take();
  await pass(TICK_MS - 1);
  const early = checks.length;
  await pass(1);
  await answer();

  take();
  liveListener.deliver();
  await turn();

  expect([early, quiet.taken.with]).toStrictEqual([0, QUIET]);
  expect(checks.length).toBe(1);
  await liveListener.return();
});

test('CA-68 CA-56 a caller that leaves during a pause ends the listener at once and leaves no timer', async () => {
  const controller = new AbortController();
  const { liveListener, checks, take, tellOne } = setup({
    signal: controller.signal,
  });
  await tellOne();
  liveListener.deliver();
  const { taken } = take();
  await turn();

  controller.abort();
  await turn();

  expect(taken.with).toStrictEqual(LEFT);
  expect([checks.length, vi.getTimerCount()]).toStrictEqual([0, 0]);
});

test('CA-54 CA-67 a reader that waits a tick without a change is told quiet after a yes', async () => {
  const { checks, take, answer, tick, liveListener } = setup();
  const { taken } = take();
  await turn();
  const beforeTick = checks.length;

  await tick();
  await answer();

  expect(beforeTick).toBe(0);
  expect(taken.with).toStrictEqual(QUIET);
  await liveListener.return();
});

test('CA-67 without a quiet value a yes at a tick tells nothing, and the next tick asks again', async () => {
  const { checks, take, answer, tick, liveListener } = setup({
    quiet: undefined,
  });
  const { taken } = take();
  await turn();
  await tick();
  await answer();

  await tick();

  expect([checks.length, taken.with]).toStrictEqual([1, undefined]);
  await liveListener.return();
});

test('CA-54 a listener of a quiet topic ends at a tick once it may not listen', async () => {
  const { take, answer, tick } = setup();
  const { taken } = take();
  await turn();

  await tick();
  await answer(false);

  expect(taken.with).toStrictEqual(REFUSED);
});

test('CA-53 ticks that pass while permission is asked bring no second ask', async () => {
  const { liveListener, checks, take, tick } = setup();
  take();
  await turn();
  await tick();
  const asked = checks.length;

  await tick();
  await tick();

  expect([asked, checks.length]).toStrictEqual([1, 1]);
  await liveListener.return();
});

test('CA-56 a caller that leaves during a check is told nothing', async () => {
  const controller = new AbortController();
  const { liveListener, take, answer } = setup({ signal: controller.signal });
  liveListener.deliver();
  const { taken } = take();
  await turn();

  controller.abort();
  await answer();

  expect(taken.with).toStrictEqual(LEFT);
});

test('CA-50 CA-56 a listener is released once, and asks nothing afterwards', async () => {
  const controller = new AbortController();
  const { liveListener, checks, closed, tick } = setup({
    signal: controller.signal,
  });

  await liveListener.return();
  controller.abort();
  liveListener.close();
  liveListener.deliver();
  const after = await liveListener.next();
  await tick();

  expect(closed).toStrictEqual([liveListener]);
  expect([checks.length, after]).toStrictEqual([0, LEFT]);
});

test('CA-69 a check without an answer tells nothing, and a new change brings the next one no sooner', async () => {
  const { liveListener, checks, failOne, answer, pass } = setup();
  const { taken } = await failOne();
  liveListener.deliver();
  await pass(TICK_MS - 1);
  const early = [checks.length, taken.with];

  await pass(1);
  const asked = checks.length;
  await answer();

  expect(early).toStrictEqual([0, undefined]);
  expect([asked, taken.with]).toStrictEqual([1, TOLD]);
  await liveListener.return();
});

test.each([
  { meanwhile: 'a change', announce: deliver, gives: TOLD },
  { meanwhile: 'nothing', announce: () => undefined, gives: QUIET },
])(
  'CA-69 CA-67 a quiet tick without an answer is asked again a tick later, also when $meanwhile comes meanwhile',
  async ({ announce, gives }) => {
    const { liveListener, checks, take, answer, fail, pass, tick } = setup();
    const { taken } = take();
    await turn();
    await tick();
    await fail();
    announce(liveListener);
    await pass(TICK_MS - 1);
    const early = [checks.length, taken.with];

    await pass(1);
    await answer();

    expect(early).toStrictEqual([0, undefined]);
    expect(taken.with).toStrictEqual(gives);
    await liveListener.return();
  },
);

test.each([
  { second: 'no answer', reply: 'fail', why: 'unanswered' },
  { second: 'a no', reply: 'refuse', why: 'refused' },
] as const)(
  'CA-70 CA-52 CA-65 $second right after an ask without an answer ends the listener as $why',
  async ({ reply, why }) => {
    const { failOne, tick, ...checked } = setup();
    const { taken } = await failOne();
    const afterOne = taken.with;

    await tick();
    await checked[reply]();

    expect(afterOne).toBeUndefined();
    expect(taken.with).toStrictEqual({ done: true, value: why });
    expect(vi.getTimerCount()).toBe(0);
  },
);

test('CA-70 a yes starts the count of asks without an answer anew', async () => {
  const { liveListener, failOne, take, answer, fail, pass, tick } = setup();
  await failOne();
  await tick();
  await answer();
  const second = take();
  liveListener.deliver();
  await pass(PAUSE_MS);
  await fail();
  const kept = second.taken.with;

  await tick();
  await answer();

  expect(kept).toBeUndefined();
  expect(second.taken.with).toStrictEqual(TOLD);
  await liveListener.return();
});

test('CA-69 CA-56 a caller that leaves before the next ask ends the listener at once and leaves no timer', async () => {
  const controller = new AbortController();
  const { failOne, checks } = setup({ signal: controller.signal });
  const { taken } = await failOne();

  controller.abort();
  await turn();

  expect(taken.with).toStrictEqual(LEFT);
  expect([checks.length, vi.getTimerCount()]).toStrictEqual([0, 0]);
});

test.each<Ending>([
  {
    how: 'signal aborted',
    end: (_, abort) => {
      abort.abort();
    },
    why: 'left',
  },
  {
    how: 'reader returned',
    end: (one) => one.return(),
    why: 'left',
  },
  {
    how: 'listener was closed',
    end: (one) => {
      one.close();
    },
    why: 'left',
  },
  {
    how: 'permission was refused',
    end: deliver,
    permit: () => Promise.resolve(false),
    why: 'refused',
  },
  {
    how: 'permission failed',
    end: deliver,
    permit: () => Promise.reject(new Error('unreadable')),
    why: 'unanswered',
  },
])(
  'CA-52 CA-65 a listener whose $how tells nothing, says $why, and keeps saying it',
  async ({ end, permit = () => Promise.resolve(true), why }) => {
    const abort = new AbortController();
    const { liveListener, closed, tick } = setup({
      signal: abort.signal,
      permit,
    });

    await end(liveListener, abort);
    const next = liveListener.next();
    await tick();
    const first = await next;
    abort.abort();
    const again = await liveListener.return();

    const expected = { done: true, value: why };
    expect([first, again]).toStrictEqual([expected, expected]);
    expect(closed).toStrictEqual([liveListener]);
  },
);
