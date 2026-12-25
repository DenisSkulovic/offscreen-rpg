import { expect, test, vi } from 'vitest';
import { PreviewHandoffState } from './preview-handoff.state.js';
import type { PreviewHandoffOptions } from './preview-handoff.state.js';

const OPTIONS = { maxChunks: 3, maxBytes: 100, drainMs: 20 };

/** Lets the publisher take what it can; no clock. */
async function tick() {
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
}

async function stall() {
  return await new Promise<never>(() => undefined);
}

/** A handoff to a publisher that keeps each piece and answers with `answer`. */
function setup(
  answer: () => Promise<unknown> = () => Promise.resolve(),
  changes: Partial<PreviewHandoffOptions<string>> = {},
) {
  const published: string[] = [];
  const previewHandoffState = new PreviewHandoffState<string>({
    ...OPTIONS,
    publish: async (chunk) => {
      published.push(chunk);
      return await answer();
    },
    ...changes,
  });
  return { previewHandoffState, published };
}

test('MOD-32 MOD-83 pieces are published in order after the offer returned, also once the queue ran empty', async () => {
  const { previewHandoffState, published } = setup();

  previewHandoffState.offer('a', 1);
  previewHandoffState.offer('b', 1);
  const publishedWhileOffering = [...published];
  await tick();
  previewHandoffState.offer('c', 1);
  await tick();

  expect(publishedWhileOffering).toStrictEqual([]);
  expect(published).toStrictEqual(['a', 'b', 'c']);
  expect(previewHandoffState.state()).toBe('on');
});

test.each([
  { offered: 3, state: 'on' },
  { offered: 4, state: 'off' },
  { offered: 5, state: 'off' },
])(
  'MOD-83 MOD-84 with a publisher that never settles, $offered offers in a queue of three return and leave preview $state',
  ({ offered, state }) => {
    const { previewHandoffState } = setup(stall);

    Array.from({ length: offered }, () => 'a').forEach((piece) => {
      previewHandoffState.offer(piece, 1);
    });

    expect(previewHandoffState.state()).toBe(state);
  },
);

test.each([
  { sizes: [60, 40], state: 'on' },
  { sizes: [60, 41], state: 'off' },
  { sizes: [101], state: 'off' },
])(
  'MOD-84 waiting pieces of $sizes bytes in a queue of 100 leave preview $state',
  ({ sizes, state }) => {
    const { previewHandoffState } = setup();

    sizes.forEach((size) => {
      previewHandoffState.offer('a', size);
    });

    expect(previewHandoffState.state()).toBe(state);
  },
);

test('MOD-84 a published piece no longer counts among the waiting bytes', async () => {
  const { previewHandoffState, published } = setup();

  previewHandoffState.offer('a', 100);
  await tick();
  previewHandoffState.offer('b', 100);
  await tick();

  expect(published).toStrictEqual(['a', 'b']);
  expect(previewHandoffState.state()).toBe('on');
});

test.each([
  {
    publisher: 'fails',
    answer: async () => await Promise.reject(new Error('down')),
  },
  {
    publisher: 'refuses',
    answer: async () => await Promise.resolve(false),
  },
])(
  'MOD-84 a publisher that $publisher turns preview off: what waits and what comes later are dropped',
  async ({ answer }) => {
    const { previewHandoffState, published } = setup(answer);

    previewHandoffState.offer('a', 1);
    previewHandoffState.offer('b', 1);
    await tick();
    previewHandoffState.offer('c', 1);
    await tick();

    expect(published).toStrictEqual(['a']);
    expect(previewHandoffState.state()).toBe('off');
  },
);

test('MOD-87 a drain waits its bound and not longer, and then drops what remains', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const publisher = { free: (): void => undefined };
  const drained = vi.fn<() => void>();
  const { previewHandoffState, published } = setup(
    () =>
      new Promise<void>((resolve) => {
        publisher.free = resolve;
      }),
  );

  previewHandoffState.offer('a', 1);
  previewHandoffState.offer('b', 1);
  const draining = previewHandoffState.drain().then(drained);
  await tick();
  vi.advanceTimersByTime(19);
  await tick();
  const drainedEarly = drained.mock.calls.length;
  vi.advanceTimersByTime(1);
  await draining;
  publisher.free();
  await tick();

  expect(drainedEarly).toBe(0);
  expect(previewHandoffState.state()).toBe('off');
  expect(published).toStrictEqual(['a']);
});

test('MOD-87 a drain that ends before its bound ends its timer', async () => {
  const slept: number[] = [];
  const ended: string[] = [];
  const { previewHandoffState } = setup(undefined, {
    sleep: async (ms, signal) =>
      await new Promise((resolve) => {
        slept.push(ms);
        signal.addEventListener('abort', () => {
          ended.push('timer');
          resolve(false);
        });
      }),
  });

  previewHandoffState.offer('a', 1);
  await previewHandoffState.drain();

  expect(slept).toStrictEqual([20]);
  expect(ended).toStrictEqual(['timer']);
});

test.each([
  { bad: { maxChunks: 0 } },
  { bad: { maxChunks: 1.5 } },
  { bad: { maxBytes: 0 } },
  { bad: { maxBytes: 1.5 } },
  { bad: { drainMs: 0 } },
  { bad: { drainMs: Number.NaN } },
  { bad: { drainMs: Infinity } },
])(
  'MOD-84 MOD-87 a queue or drain without a bound, $bad, is refused',
  ({ bad }) => {
    const make = () => setup(undefined, bad);

    expect(make).toThrow(new RangeError('invalid preview handoff options'));
  },
);
