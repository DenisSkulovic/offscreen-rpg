import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeReconnectDelayMs,
  parseRedisConnectionEnv,
} from '../../../src/redis/redis-config.js';
import {
  createLazyRedisLifecycleClient,
  createRedisConnection,
  type RedisClientFactory,
  type RedisLifecycleClient,
} from '../../../src/redis/redis-connection.js';

type FakeClientOptions = Readonly<{
  shouldFailConnect?: (attempt: number) => boolean;
}>;

function failConnectOnce(): (attempt: number) => boolean {
  let failed = false;
  return (_attempt) => {
    if (failed) {
      return false;
    }
    failed = true;
    return true;
  };
}

type FakeClient = RedisLifecycleClient &
  Readonly<{
    connectAttempts: number;
    simulateError(): void;
    simulateEnd(): void;
  }>;

function createFakeClient(options: FakeClientOptions = {}): FakeClient {
  let open = false;
  let ready = false;
  let connectAttempts = 0;
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  const emit = (event: string) => {
    for (const listener of listeners.get(event) ?? []) {
      listener();
    }
  };

  return {
    get connectAttempts() {
      return connectAttempts;
    },
    get isOpen() {
      return open;
    },
    get isReady() {
      return ready;
    },
    async connect() {
      connectAttempts += 1;
      if (options.shouldFailConnect?.(connectAttempts)) {
        throw new Error('FakeRedisConnectFailed');
      }
      open = true;
      ready = true;
      emit('ready');
    },
    async close() {
      open = false;
      ready = false;
      emit('end');
    },
    on(event, listener) {
      let bucket = listeners.get(event);
      if (!bucket) {
        bucket = new Set();
        listeners.set(event, bucket);
      }
      bucket.add(listener);
    },
    off(event, listener) {
      listeners.get(event)?.delete(listener);
    },
    simulateError() {
      emit('error');
    },
    simulateEnd() {
      open = false;
      ready = false;
      emit('end');
    },
  };
}

function fakeFactory(
  options: FakeClientOptions,
  holder: { current: FakeClient | null; creations?: number },
): RedisClientFactory {
  return (settings) => {
    void settings;
    holder.creations = (holder.creations ?? 0) + 1;
    const client = createFakeClient(options);
    holder.current = client;
    return client;
  };
}

type TimerJob = Readonly<{ delayMs: number; run: () => void; id: number }>;

function createControllableTimers() {
  const jobs: TimerJob[] = [];
  let nextId = 0;
  return {
    jobs,
    setTimer(fn: () => void, delayMs: number) {
      const id = nextId;
      nextId += 1;
      jobs.push({ delayMs, run: fn, id });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer(handle: ReturnType<typeof setTimeout>) {
      const id = handle as unknown as number;
      const index = jobs.findIndex((job) => job.id === id);
      if (index >= 0) {
        jobs.splice(index, 1);
      }
    },
    async runNext() {
      jobs.sort((left, right) => left.delayMs - right.delayMs);
      const next = jobs.shift();
      next?.run();
      await Promise.resolve();
    },
    async runAll() {
      while (jobs.length > 0) {
        await this.runNext();
      }
    },
  };
}

const configuredEnv = {
  REDIS_URL: 'redis://127.0.0.1:6379',
  REDIS_CONNECT_TIMEOUT_MS: '100',
} as const;

test('unconfigured Redis resolves to disabled without opening a client', async () => {
  const connection = createRedisConnection(
    { REDIS_KEY_PREFIX: 'offscreen' },
    { clientFactory: () => assert.fail('client must not be created') },
  );
  assert.equal(connection.state, 'disabled');
  assert.equal(connection.settings, null);
  await connection.start();
  assert.equal(connection.state, 'disabled');
  assert.equal(connection.admitsTraffic(), false);
  await connection.close();
  assert.equal(connection.state, 'disabled');
});

test('invalid configuration fails explicitly', () => {
  assert.throws(
    () =>
      parseRedisConnectionEnv({
        REDIS_URL: 'redis://127.0.0.1:6379',
        REDIS_KEY_PREFIX: 'INVALID PREFIX',
      }),
    /REDIS_KEY_PREFIX/,
  );
});

test('reconnect delay stays within the documented 250ms–15s jittered band', () => {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const delay = computeReconnectDelayMs(attempt, () => 0.5);
    assert.ok(delay >= 250 && delay <= 15_000);
  }
});
