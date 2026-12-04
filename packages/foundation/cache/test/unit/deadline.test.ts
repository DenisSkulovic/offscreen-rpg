import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RedisClient } from '../../src/client.js';
import { RedisDeadlineError, withRedisDeadline } from '../../src/deadline.js';

/** Minimal seam for the caller utility only; it makes no claim about SDK behavior. */
function fakeClient() {
  const signals: AbortSignal[] = [];
  const scoped = { tag: 'scoped' };
  const client = {
    withAbortSignal(signal: AbortSignal) {
      signals.push(signal);
      return scoped;
    },
  };
  return { client: client as unknown as RedisClient, signals, scoped };
}

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);
process.on('unhandledRejection', onUnhandled);
const settleTimers = () => new Promise((resolve) => setTimeout(resolve, 150));

test('fast success dispatches once on the scoped client and is never aborted later', async () => {
  const { client, signals, scoped } = fakeClient();
  let dispatches = 0;
  const value = await withRedisDeadline(client, async (redis) => {
    dispatches += 1;
    assert.equal(redis as unknown, scoped);
    return 'ok';
  });
  assert.equal(value, 'ok');
  assert.equal(dispatches, 1);
  await settleTimers();
  assert.equal(signals[0]?.aborted, false, 'timer cleared on completion');
});

test('native rejection is propagated by identity', async () => {
  const { client } = fakeClient();
  const failure = new Error('native');
  await assert.rejects(
    withRedisDeadline(client, () => Promise.reject(failure)),
    (error) => error === failure,
  );
});

test('synchronous dispatch throws propagate and clear the timer', async () => {
  const { client, signals } = fakeClient();
  const failure = new Error('sync');
  await assert.rejects(
    withRedisDeadline(client, () => {
      throw failure;
    }),
    (error) => error === failure,
  );
  await settleTimers();
  assert.equal(signals[0]?.aborted, false);
});

test('a pending command rejects as RedisDeadlineError, aborts the signal and dispatches exactly once', async () => {
  const { client, signals } = fakeClient();
  let dispatches = 0;
  const started = Date.now();
  await assert.rejects(
    withRedisDeadline(client, () => {
      dispatches += 1;
      return new Promise<string>(() => undefined);
    }),
    (error) =>
      error instanceof RedisDeadlineError &&
      error.name === 'RedisDeadlineError' &&
      error.message === 'Redis caller deadline exceeded',
  );
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 50 && elapsed < 1000, `elapsed ${elapsed}`);
  assert.equal(dispatches, 1);
  assert.equal(signals[0]?.aborted, true);
});

test('late success and late rejection after the deadline are observed without unhandled rejections', async () => {
  const { client } = fakeClient();
  let resolveLate!: (value: string) => void;
  let rejectLate!: (error: Error) => void;
  const late = new Promise<string>((resolve) => (resolveLate = resolve));
  const lateFailure = new Promise<string>((_, reject) => (rejectLate = reject));
  await assert.rejects(
    withRedisDeadline(client, () => late),
    RedisDeadlineError,
  );
  await assert.rejects(
    withRedisDeadline(client, () => lateFailure),
    RedisDeadlineError,
  );
  resolveLate('late');
  rejectLate(new Error('late failure'));
  await settleTimers();
  assert.deepEqual(unhandled, []);
});

test('teardown', () => {
  process.off('unhandledRejection', onUnhandled);
});
