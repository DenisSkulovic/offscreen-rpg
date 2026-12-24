import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { Worker } from 'node:worker_threads';
import {
  BoundedMatcher,
  type BoundedMatchOptions,
} from './bounded-matcher.state.js';
import { BoundedMatchStopped } from './grep.errors.js';

const match = { line: 1, column: 0, text: 'x' };

/** A worker that starts no thread: the case plays the thread's side by hand. */
function fakeWorker() {
  const value: unknown = Object.create(Worker.prototype);
  assert.ok(value instanceof Worker);
  const posted: unknown[] = [];
  value.postMessage = (message: unknown) => {
    posted.push(message);
  };
  const terminate = vi.fn(() => Promise.resolve(0));
  value.terminate = terminate;
  return { worker: value, posted, terminate };
}

function start(over: Partial<BoundedMatchOptions> = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const thread = fakeWorker();
  const release = vi.fn();
  const matcher = new BoundedMatcher(
    thread.worker,
    { source: 'x', flags: 'g', deadlineAt: 1300, ...over },
    release,
  );
  return {
    ...thread,
    matcher,
    release,
    pass: (ms: number) => {
      now += ms;
    },
  };
}

const stopped = (reason: string) => (error: unknown) =>
  error instanceof BoundedMatchStopped && error.reason === reason;

test('DC-56 the thread is given the pattern, then one body at a time with its bounds', async () => {
  const { matcher, worker, posted } = start();
  const first = matcher.matchBody('one', { maxCountPerFile: 2 });
  await assert.rejects(matcher.matchBody('two'), /one body at a time/);
  worker.emit('message', { id: 99, matches: [] });
  worker.emit('message', {
    id: 1,
    matches: [match],
    truncatedBy: 'maxCountPerFile',
  });
  assert.deepEqual(await first, {
    matches: [match],
    truncatedBy: 'maxCountPerFile',
  });
  const second = matcher.matchBody('two');
  worker.emit('message', { id: 2, matches: [] });
  assert.deepEqual(await second, { matches: [] });
  assert.deepEqual(posted, [
    { type: 'init', source: 'x', flags: 'g' },
    { type: 'body', id: 1, text: 'one', bounds: { maxCountPerFile: 2 } },
    { type: 'body', id: 2, text: 'two', bounds: {} },
  ]);
});

test('DC-56 DC-90 the deadline ends the thread, fails the waiting body and releases the permit once', async () => {
  const { matcher, terminate, release } = start();
  const pending = matcher.matchBody('a');
  vi.advanceTimersByTime(299);
  assert.equal(terminate.mock.calls.length, 0);
  vi.advanceTimersByTime(1);
  await assert.rejects(pending, stopped('deadline'));
  await assert.rejects(matcher.matchBody('b'), stopped('deadline'));
  await matcher.close();
  await matcher.close();
  assert.equal(terminate.mock.calls.length, 1);
  assert.equal(release.mock.calls.length, 1);
});

test('DC-56 a body asked for at the deadline is refused and never sent', async () => {
  const { matcher, posted, pass } = start();
  pass(300);
  await assert.rejects(matcher.matchBody('a'), stopped('deadline'));
  assert.equal(posted.length, 1);
});

test('DC-56 an abort ends the thread and later bodies are refused with the same reason', async () => {
  const controller = new AbortController();
  const { matcher, terminate } = start({ signal: controller.signal });
  const pending = matcher.matchBody('a');
  controller.abort();
  await assert.rejects(pending, stopped('aborted'));
  await assert.rejects(matcher.matchBody('b'), stopped('aborted'));
  assert.equal(terminate.mock.calls.length, 1);
});

test('DC-56 a matcher started with an aborted signal is stopped at once', async () => {
  const { matcher, terminate } = start({ signal: AbortSignal.abort() });
  await assert.rejects(matcher.matchBody('a'), stopped('aborted'));
  assert.equal(terminate.mock.calls.length, 1);
});

test('DC-56 an exit, a stack overflow or a thread out of memory is a resource stop', async () => {
  const ends: [string, (worker: Worker) => void][] = [
    ['exit', (worker) => worker.emit('exit', 1)],
    ['stack', (worker) => worker.emit('error', new RangeError('stack'))],
    [
      'memory',
      (worker) =>
        worker.emit(
          'error',
          Object.assign(new Error('oom'), {
            code: 'ERR_WORKER_OUT_OF_MEMORY',
          }),
        ),
    ],
  ];
  let first = true;
  for (const [label, end] of ends) {
    if (!first) {
      vi.useRealTimers();
    }
    first = false;
    const { matcher, worker } = start();
    const pending = matcher.matchBody('a');
    end(worker);
    await assert.rejects(pending, stopped('resource'), label);
  }
});

test('DC-56 any other thread error reaches the caller, for the waiting body and later ones', async () => {
  const { matcher, worker, terminate } = start();
  const pending = matcher.matchBody('a');
  const broken = new Error('broken');
  worker.emit('error', broken);
  worker.emit('exit', 1);
  await assert.rejects(pending, (error: unknown) => error === broken);
  await assert.rejects(
    matcher.matchBody('b'),
    (error: unknown) => error === broken,
  );
  assert.equal(terminate.mock.calls.length, 1);
});

test('DC-56 closing releases the permit even when ending the thread fails', async () => {
  const { matcher, release, worker } = start();
  worker.terminate = () => Promise.reject(new Error('no'));
  await matcher.close();
  assert.equal(release.mock.calls.length, 1);
});
