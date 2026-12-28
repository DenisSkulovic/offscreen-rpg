// Specification: one open listener of a topic (CA-52 to CA-56).
import { expect, test, vi } from 'vitest';
import { LiveListener } from './live-listener.state.js';

const TOLD = { done: false, value: 'told' };
const ENDED = { done: true, value: undefined };

async function turn(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

function setup(given: { queued?: number; signal?: AbortSignal } = {}) {
  const checks: ((allowed: boolean) => void)[] = [];
  const closed: LiveListener<string>[] = [];
  const liveListener = new LiveListener<string>(
    {
      topic: 's',
      holder: 'u',
      notice: 'told',
      signal: given.signal ?? new AbortController().signal,
      queued: given.queued ?? 2,
      recheckMs: 60_000,
      permit: () => new Promise((resolve) => checks.push(resolve)),
    },
    (one) => closed.push(one),
  );
  const answer = async (allowed = true) => {
    checks.shift()?.(allowed);
    await turn();
  };
  return { liveListener, checks, closed, answer };
}

test('CA-53 a notice that arrives during a check is delivered when it ends, without a second check', async () => {
  const { liveListener, checks, answer } = setup();

  liveListener.deliver();
  liveListener.deliver();
  const asked = checks.length;
  await answer();

  expect(asked).toBe(1);
  expect(await liveListener.next()).toStrictEqual(TOLD);
  await liveListener.return();
});

test('CA-55 unread notices are kept up to the bound', async () => {
  const { liveListener, answer } = setup();
  liveListener.deliver();
  await answer();
  liveListener.deliver();
  await answer();
  liveListener.deliver();
  await answer();

  await liveListener.return();
  const taken = [
    await liveListener.next(),
    await liveListener.next(),
    await liveListener.next(),
  ];

  expect(taken).toStrictEqual([TOLD, TOLD, ENDED]);
});

test('CA-55 CA-56 notices not yet taken are one where one may wait, also before the first wait', async () => {
  const controller = new AbortController();
  const { liveListener, answer } = setup({
    queued: 1,
    signal: controller.signal,
  });
  liveListener.deliver();
  await answer();
  liveListener.deliver();
  await answer();

  const first = await liveListener.next();
  const next = liveListener.next();
  controller.abort();

  expect(first).toStrictEqual(TOLD);
  expect(await next).toStrictEqual(ENDED);
});

test('CA-56 a caller that left is told nothing, even with a notice waiting', async () => {
  const controller = new AbortController();
  const { liveListener, answer } = setup({
    queued: 1,
    signal: controller.signal,
  });
  liveListener.deliver();
  await answer();

  controller.abort();

  expect(await liveListener.next()).toStrictEqual(ENDED);
});

test('CA-56 a listener is released once, and a notice after it checks nothing', async () => {
  const controller = new AbortController();
  const { liveListener, checks, closed } = setup({ signal: controller.signal });

  await liveListener.return();
  controller.abort();
  liveListener.close();
  liveListener.deliver();

  expect(closed).toStrictEqual([liveListener]);
  expect(checks).toHaveLength(0);
});

test('CA-54 a notice waiting on a periodic check is not lost to the next periodic check', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const { liveListener, answer } = setup();

  vi.advanceTimersByTime(60_000);
  liveListener.deliver();
  vi.advanceTimersByTime(60_000);
  await answer();
  await liveListener.return();

  expect(await liveListener.next()).toStrictEqual(TOLD);
});

test('CA-54 the periodic ask tells nothing, and ends a listener of a quiet topic that may not listen', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const { liveListener, answer } = setup();
  vi.advanceTimersByTime(60_000);
  await answer();

  const next = liveListener.next();
  vi.advanceTimersByTime(60_000);
  await answer(false);

  expect(await next).toStrictEqual(ENDED);
});

test.each([
  { check: 'refused', permit: () => Promise.resolve(false) },
  { check: 'failed', permit: () => Promise.reject(new Error('unreadable')) },
])(
  'CA-52 a $check permission ends the listener, and that notice is not kept',
  async ({ permit }) => {
    const closed: LiveListener<string>[] = [];
    const liveListener = new LiveListener<string>(
      {
        topic: 's',
        holder: 'u',
        notice: 'told',
        signal: new AbortController().signal,
        queued: 2,
        permit,
      },
      (one) => closed.push(one),
    );

    liveListener.deliver();

    expect(await liveListener.next()).toStrictEqual(ENDED);
    expect(closed).toStrictEqual([liveListener]);
  },
);
