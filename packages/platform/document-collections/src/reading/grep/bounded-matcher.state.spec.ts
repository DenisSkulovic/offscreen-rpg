import { expect, test, vi } from 'vitest';
import { Worker } from 'node:worker_threads';
import { BoundedMatcher } from './bounded-matcher.state.js';
import type { BoundedMatchOptions } from './bounded-matcher.state.js';
import { BoundedMatchStopped } from './grep.errors.js';

const match = { line: 1, column: 0, text: 'x' };
const DEADLINE = new BoundedMatchStopped('deadline');
const ABORTED = new BoundedMatchStopped('aborted');

/** A worker that starts no thread: the case plays the side of the thread by hand. */
function makeWorker() {
  const worker: unknown = Object.create(Worker.prototype);
  expect.assert(worker instanceof Worker);
  const posted: unknown[] = [];
  worker.postMessage = (message: unknown) => {
    posted.push(message);
  };
  const terminate = vi.fn(() => Promise.resolve(0));
  worker.terminate = terminate;
  return { worker, posted, terminate };
}

/** A matcher 300 ms before its deadline. */
function setup(given: Partial<BoundedMatchOptions> = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const thread = makeWorker();
  const release = vi.fn();
  const matcher = new BoundedMatcher(
    thread.worker,
    { source: 'x', flags: 'g', deadlineAt: 1300, ...given },
    release,
  );
  return { ...thread, matcher, release, clock };
}

test('DC-56 a thread is given the pattern, then each body with its bounds', async () => {
  const { matcher, worker, posted } = setup();
  const found = matcher.matchBody('one', { maxCountPerFile: 2 });

  worker.emit('message', {
    id: 1,
    matches: [match],
    truncatedBy: 'maxCountPerFile',
  });

  expect(await found).toStrictEqual({
    matches: [match],
    truncatedBy: 'maxCountPerFile',
  });
  expect(posted).toStrictEqual([
    { type: 'init', source: 'x', flags: 'g' },
    { type: 'body', id: 1, text: 'one', bounds: { maxCountPerFile: 2 } },
  ]);
});

test('DC-56 an answer to another body is not taken for the one asked', async () => {
  const { matcher, worker } = setup();
  const found = matcher.matchBody('one');

  worker.emit('message', { id: 99, matches: [match] });
  worker.emit('message', { id: 1, matches: [] });

  expect(await found).toStrictEqual({ matches: [] });
});

test('DC-56 a second body is refused while one is being matched', async () => {
  const { matcher, worker } = setup();
  const first = matcher.matchBody('one');

  const second = matcher.matchBody('two');

  await expect(second).rejects.toThrow('one body at a time');
  worker.emit('message', { id: 1, matches: [] });
  expect(await first).toStrictEqual({ matches: [] });
});

test('DC-56 DC-90 before its deadline a matcher keeps its thread', () => {
  const { terminate } = setup();

  vi.advanceTimersByTime(299);

  expect(terminate).not.toHaveBeenCalled();
});

test('DC-56 DC-90 the deadline ends the thread and refuses the waiting body and later ones', async () => {
  const { matcher, terminate } = setup();
  const waiting = matcher.matchBody('a');

  vi.advanceTimersByTime(300);

  await expect(waiting).rejects.toThrow(DEADLINE);
  await expect(matcher.matchBody('b')).rejects.toThrow(DEADLINE);
  expect(terminate).toHaveBeenCalledTimes(1);
});

test('DC-56 a matcher that is stopped and closed twice ends its thread and gives back its permit once', async () => {
  const { matcher, terminate, release } = setup();
  vi.advanceTimersByTime(300);

  await Promise.all([matcher.close(), matcher.close()]);

  expect(terminate).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
});

test('DC-56 DC-90 a body asked for at the deadline is refused and not sent', async () => {
  const { matcher, posted, clock } = setup();
  clock.mockReturnValue(1300);

  const asked = matcher.matchBody('a');

  await expect(asked).rejects.toThrow(DEADLINE);
  expect(posted).toStrictEqual([{ type: 'init', source: 'x', flags: 'g' }]);
});

test('DC-56 an abort ends the thread and refuses the waiting body and later ones', async () => {
  const controller = new AbortController();
  const { matcher, terminate } = setup({ signal: controller.signal });
  const waiting = matcher.matchBody('a');

  controller.abort();

  await expect(waiting).rejects.toThrow(ABORTED);
  await expect(matcher.matchBody('b')).rejects.toThrow(ABORTED);
  expect(terminate).toHaveBeenCalledTimes(1);
});

test('DC-56 a matcher of an operation that is already aborted ends its thread at once', async () => {
  const { matcher, terminate } = setup({ signal: AbortSignal.abort() });

  const asked = matcher.matchBody('a');

  await expect(asked).rejects.toThrow(ABORTED);
  expect(terminate).toHaveBeenCalledTimes(1);
});

test.each([
  { name: 'exits', event: 'exit', cause: 1 },
  {
    name: 'overflows its stack',
    event: 'error',
    cause: new RangeError('stack'),
  },
  {
    name: 'runs out of memory',
    event: 'error',
    cause: Object.assign(new Error('memory'), {
      code: 'ERR_WORKER_OUT_OF_MEMORY',
    }),
  },
])(
  'DC-56 a thread that $name is a stop for want of resources',
  async ({ event, cause }) => {
    const { matcher, worker } = setup();
    const waiting = matcher.matchBody('a');

    worker.emit(event, cause);

    await expect(waiting).rejects.toThrow(new BoundedMatchStopped('resource'));
  },
);

test('DC-56 any other error of the thread reaches the caller, for the waiting body and later ones', async () => {
  const { matcher, worker, terminate } = setup();
  const broken = new Error('broken');
  const refusal = matcher.matchBody('a').catch((error: unknown) => error);

  worker.emit('error', broken);
  worker.emit('exit', 1);

  expect(await refusal).toBe(broken);
  await expect(matcher.matchBody('b')).rejects.toBe(broken);
  expect(terminate).toHaveBeenCalledTimes(1);
});

test('DC-56 a thread that cannot be ended is an error of the close, and the permit is given back', async () => {
  const { matcher, terminate, release } = setup();
  terminate.mockRejectedValue(new Error('not ended'));

  const closing = matcher.close();

  await expect(closing).rejects.toThrow('not ended');
  expect(release).toHaveBeenCalledTimes(1);
});
