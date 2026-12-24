import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { onTestFinished, test, vi } from 'vitest';
import { exchange, status } from '../../test/fixtures/in-memory.js';
import { nextTurn, settled } from '../../test/fixtures/turns.js';
import { HealthServer, type HealthProbes } from './health.server.js';

const probes = (given: Partial<HealthProbes> = {}): HealthProbes => ({
  live: () => true,
  started: () => true,
  ready: () => Promise.resolve(true),
  ...given,
});

const serve = (given: Partial<HealthProbes> = {}, boundMs = 1_000) =>
  new HealthServer().createServer(probes(given), boundMs);

/** Runs `work`, then returns the rejections nothing handled. */
async function unhandled(work: () => Promise<void>): Promise<unknown[]> {
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => {
    rejections.push(reason);
  };
  process.on('unhandledRejection', onRejection);
  try {
    await work();
    await nextTurn();
  } finally {
    process.off('unhandledRejection', onRejection);
  }
  return rejections;
}

test('WRK-27 WRK-29: the health paths follow their probes, without a body, and other paths are 404', async () => {
  const server = serve({
    started: () => false,
    ready: () => Promise.reject(new Error('down')),
  });
  for (const [path, expected] of [
    ['/livez', 200],
    ['/startupz', 503],
    ['/readyz', 503],
    ['/other', 404],
    ['/livez?x=1', 404],
    ['/', 404],
  ] as const) {
    assert.deepEqual(await exchange(server, path), {
      status: expected,
      body: '',
    });
  }
});

test('WRK-27: each path asks its own probe', async () => {
  const server = serve({
    live: () => false,
    ready: () => Promise.resolve(false),
  });
  assert.equal(await status(server, '/livez'), 503);
  assert.equal(await status(server, '/startupz'), 200);
  assert.equal(await status(server, '/readyz'), 503);
  assert.equal(await status(serve(), '/readyz'), 200);
});

test('WRK-29 WRK-32: a failing readiness check answers 503 without an unhandled rejection', async () => {
  const rejections = await unhandled(async () => {
    for (const ready of [
      () => Promise.reject(new Error('probe failed')),
      (): Promise<boolean> => {
        throw new Error('probe failed');
      },
    ]) {
      assert.equal(await status(serve({ ready }), '/readyz'), 503);
    }
  });
  assert.equal(rejections.length, 0);
});

test('WRK-30: a readiness check that does not finish in time answers 503', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const server = serve({ ready: () => new Promise(() => undefined) }, 200);
  const answer = status(server, '/readyz');
  for (let turns = 0; turns < 10; turns += 1) {
    await nextTurn();
  }
  vi.advanceTimersByTime(199);
  assert.equal(await settled(answer), false);
  vi.advanceTimersByTime(1);
  assert.equal(await answer, 503);
});

test('WRK-32: a failed health response ends without an unhandled rejection', async () => {
  let responseDestroyed = false;
  const rejections = await unhandled(async () => {
    const server = serve();
    server.prependListener('request', (_request, response) => {
      const destroy = response.destroy.bind(response);
      response.destroy = (error) => {
        responseDestroyed = true;
        return destroy(error);
      };
      response.writeHead = () => {
        throw new Error('writeHead failed');
      };
    });
    // The destroyed response ends the connection before a status arrives.
    await assert.rejects(status(server, '/livez'));
  });
  assert.equal(responseDestroyed, true);
  assert.equal(rejections.length, 0);
});

test('WRK-32: a probe answering after its response ended is dropped', async () => {
  let answer: (ready: boolean) => void = () => undefined;
  let writes = 0;
  const rejections = await unhandled(async () => {
    const server = serve({
      ready: () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        }),
    });
    server.prependListener('request', (_request, response) => {
      response.end();
      const writeHead = response.writeHead.bind(response);
      response.writeHead = (code: number) => {
        writes += 1;
        return writeHead(code);
      };
    });
    assert.equal(await status(server, '/readyz'), 200);
    answer(false);
  });
  assert.equal(writes, 0);
  assert.equal(rejections.length, 0);
});

/** A listener answered here, so that no port is taken. */
const listening = (failure?: Error) =>
  function listen(this: Server, ...args: unknown[]) {
    queueMicrotask(() => {
      const done = args.at(-1);
      if (failure) {
        this.emit('error', failure);
      } else if (typeof done === 'function') {
        Reflect.apply(done, this, []);
      }
    });
    return this;
  };

test('WRK-27: the health surface listens on the configured host and port', async () => {
  const listen = vi
    .spyOn(Server.prototype, 'listen')
    .mockImplementation(listening());
  const server = await new HealthServer().listen(
    probes(),
    '127.0.0.2',
    8082,
    1_000,
  );
  assert.equal(listen.mock.calls.length, 1);
  assert.deepEqual(listen.mock.calls[0]?.slice(0, 2), [8082, '127.0.0.2']);
  assert.equal(await status(server, '/livez'), 200);
});

test('WRK-23: a health surface that cannot listen rejects with the failure', async () => {
  const failure = new Error('EADDRINUSE');
  vi.spyOn(Server.prototype, 'listen').mockImplementation(listening(failure));
  await assert.rejects(
    new HealthServer().listen(probes(), '127.0.0.1', 1, 1_000),
    (error) => error === failure,
  );
});

test('WRK-30: listening carries the readiness bound to the surface', async () => {
  vi.spyOn(Server.prototype, 'listen').mockImplementation(listening());
  const server = await new HealthServer().listen(
    probes({ ready: () => new Promise(() => undefined) }),
    '127.0.0.1',
    1,
    200,
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const answer = status(server, '/readyz');
  for (let turns = 0; turns < 10; turns += 1) {
    await nextTurn();
  }
  vi.advanceTimersByTime(200);
  assert.equal(await answer, 503);
});
