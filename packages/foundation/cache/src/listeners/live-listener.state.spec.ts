// Specification: one open listener of a topic (CA-50, CA-52 to CA-56, CA-65, CA-67, CA-68).
import { expect, test, vi } from 'vitest';
import { LiveListener } from './live-listener.state.js';
import type { ListenerInput } from './live-listener.state.js';

const TICK_MS = 60_000;
const PAUSE_MS = 1000;
const TOLD = { done: false, value: 'told' };
const QUIET = { done: false, value: 'quiet' };
const LEFT = { done: true, value: 'left' };
const REFUSED = { done: true, value: 'refused' };

async function turn(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

function setup(given: Partial<ListenerInput<string>> = {}) {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
  });
  const checks: ((allowed: boolean) => void)[] = [];
  const closed: LiveListener<string>[] = [];
  const liveListener = new LiveListener<string>(
    {
      topic: 's',
      holder: 'u',
      notice: 'told',
      quiet: 'quiet',
      signal: new AbortController().signal,
      tickMs: TICK_MS,
      pauseMs: PAUSE_MS,
      permit: () => new Promise((resolve) => checks.push(resolve)),
      ...given,
    },
    (one) => closed.push(one),
  );
  /** Takes the next value, and what has arrived of it so far. */
  const take = () => {
    const taken: { with?: IteratorResult<string, string> } = {};
    const next = liveListener.next().then((result) => (taken.with = result));
    return { taken, next };
  };
  const answer = async (allowed = true) => {
    checks.shift()?.(allowed);
    await turn();
  };
  const pass = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
  };
  const tick = () => pass(TICK_MS);
  /** A change, read and told. */
  const tellOne = async () => {
    const first = take();
    liveListener.deliver();
    await turn();
    await answer();
    await first.next;
  };
  return { liveListener, checks, closed, take, answer, pass, tick, tellOne };
}

/** Whatever ends a listener, and the reason it then gives. */
interface Ending {
  readonly how: string;
  readonly end: (one: LiveListener<string>, abort: AbortController) => unknown;
  readonly permit?: () => Promise<boolean>;
  readonly why: 'left' | 'refused' | 'unanswered';
}

function deliver(one: LiveListener<string>): void {
  one.deliver();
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
    const { liveListener, closed } = setup({ signal: abort.signal, permit });

    await end(liveListener, abort);
    const first = await liveListener.next();
    abort.abort();
    const again = await liveListener.return();

    const expected = { done: true, value: why };
    expect([first, again]).toStrictEqual([expected, expected]);
    expect(closed).toStrictEqual([liveListener]);
  },
);
