import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { filter, firstValueFrom, take } from 'rxjs';
import { createStoryUpdateHub } from '../dist/src/modules/stories/story-update-hub.js';
import {
  CacheLifecycle,
  DatabaseLifecycle,
  StoryUpdateHubLifecycle,
} from '../dist/src/bootstrap/api-providers.js';

function fakeConfig() {
  return {
    connectionString: 'postgres://hub-test/offscreen',
    max: 1,
    connectionTimeoutMillis: 1000,
    statement_timeout: 1000,
    idle_in_transaction_session_timeout: 1000,
    idleTimeoutMillis: 1000,
  };
}

function createFakeClientFactory(control) {
  return () => {
    const client = {
      listeners: {
        notification: [],
        error: [],
        end: [],
      },
      ended: false,
      async connect() {
        control.connectCount += 1;
        if (control.failNextConnect) {
          control.failNextConnect = false;
          throw new Error('listen connect failed');
        }
      },
      async query(sql) {
        control.queries.push(sql);
      },
      on(event, listener) {
        client.listeners[event].push(listener);
      },
      removeAllListeners() {
        client.listeners.notification = [];
        client.listeners.error = [];
        client.listeners.end = [];
      },
      async end() {
        client.ended = true;
        control.endCount += 1;
      },
      emit(event, payload) {
        for (const listener of client.listeners[event]) {
          listener(payload);
        }
      },
    };
    control.clients.push(client);
    return client;
  };
}

test('LISTEN disconnect reconnects and signals SSE clients to refresh (negative recovery)', async () => {
  const control = {
    connectCount: 0,
    endCount: 0,
    failNextConnect: false,
    queries: [],
    clients: [],
  };
  /** @type {Array<() => void>} */
  const scheduled = [];
  const hub = createStoryUpdateHub(fakeConfig(), {
    createClient: createFakeClientFactory(control),
    reconnectInitialMs: 1,
    reconnectMaxMs: 1,
    scheduleReconnect: (fn) => {
      scheduled.push(fn);
      return {
        cancel() {
          const index = scheduled.indexOf(fn);
          if (index >= 0) {
            scheduled.splice(index, 1);
          }
        },
      };
    },
  });

  await hub.start();
  assert.equal(hub.isListenerHealthy(), true);
  assert.equal(control.connectCount, 1);

  const storyId = randomUUID();
  const ownerId = randomUUID();
  const recovered = firstValueFrom(
    hub.subscribe({ ownerId, storyId }).pipe(
      filter((event) => event.type === 'listener-recovered'),
      take(1),
    ),
  );

  control.clients[0].emit('error', new Error('pg listen dropped'));
  assert.equal(hub.isListenerHealthy(), false);
  assert.equal(scheduled.length, 1);

  const run = scheduled.shift();
  assert.ok(run);
  run();

  const event = await recovered;
  assert.equal(event.type, 'listener-recovered');
  assert.equal(hub.isListenerHealthy(), true);
  assert.equal(control.connectCount, 2);
  assert.ok(control.queries.some((sql) => String(sql).startsWith('LISTEN ')));

  await hub.close();
});

test('closed hub does not reconnect after listen failure', async () => {
  const control = {
    connectCount: 0,
    endCount: 0,
    failNextConnect: false,
    queries: [],
    clients: [],
  };
  let scheduled = 0;
  const hub = createStoryUpdateHub(fakeConfig(), {
    createClient: createFakeClientFactory(control),
    scheduleReconnect: () => {
      scheduled += 1;
      return { cancel() {} };
    },
  });
  await hub.start();
  await hub.close();
  hub.simulateListenFailureForTests();
  assert.equal(scheduled, 0);
  assert.equal(hub.isListenerHealthy(), false);
});

// ---------------------------------------------------------------------------
// Close race and H01 physical-client custody
// ---------------------------------------------------------------------------

const CASE = { timeout: 5000 };
const CHANNEL = 'offscreen_story_view';

function gate() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(() => {});
  let enter;
  const entered = new Promise((res) => {
    enter = res;
  });
  return { promise, entered, resolve, reject, enter };
}

function pass(g) {
  if (!g) {
    return undefined;
  }
  g.enter();
  return g.promise;
}

/** Real EventEmitter semantics: an unhandled `error` event throws. */
function gatedHarness(gatesFor = () => ({})) {
  const clients = [];
  const scheduled = [];
  const h = {
    clients,
    scheduled,
    createClient() {
      const index = clients.length;
      const emitter = new EventEmitter();
      const gates = gatesFor(index) ?? {};
      const client = {
        index,
        emitter,
        gates,
        connects: 0,
        ended: 0,
        queries: [],
        async connect() {
          client.connects += 1;
          await pass(gates.connect);
        },
        async query(sql) {
          client.queries.push(sql);
          if (sql.startsWith('LISTEN')) {
            await pass(gates.listen);
          }
        },
        on(event, listener) {
          emitter.on(event, listener);
        },
        async end() {
          client.ended += 1;
          await pass(gates.end);
        },
      };
      clients.push(client);
      return client;
    },
    scheduleReconnect(fn) {
      scheduled.push(fn);
      return {
        cancel() {
          const at = scheduled.indexOf(fn);
          if (at >= 0) {
            scheduled.splice(at, 1);
          }
        },
      };
    },
  };
  h.hub = createStoryUpdateHub(fakeConfig(), {
    createClient: h.createClient,
    reconnectInitialMs: 1,
    reconnectMaxMs: 1,
    scheduleReconnect: h.scheduleReconnect,
  });
  return h;
}

function observe(promise) {
  const o = {
    settled: false,
    ok: undefined,
    value: undefined,
    error: undefined,
  };
  o.done = promise.then(
    (value) => {
      o.settled = true;
      o.ok = true;
      o.value = value;
    },
    (error) => {
      o.settled = true;
      o.ok = false;
      o.error = error;
    },
  );
  return o;
}

function collect(hub, args = {}) {
  const state = { events: [], completed: false, error: undefined };
  const subscription = hub
    .subscribe({ ownerId: randomUUID(), storyId: randomUUID(), ...args })
    .subscribe({
      next: (event) => state.events.push(event),
      complete: () => {
        state.completed = true;
      },
      error: (error) => {
        state.error = error;
      },
    });
  state.subscription = subscription;
  return state;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function validNotification() {
  return {
    channel: CHANNEL,
    payload: JSON.stringify({
      eventId: randomUUID(),
      storyId: randomUUID(),
      viewVersion: 1,
      kind: 'committed-view',
    }),
  };
}

function listenQueries(client) {
  return client.queries.filter((sql) => sql.startsWith('LISTEN'));
}

test(
  'close before pending initial connect settles waits and ends the candidate once',
  CASE,
  async () => {
    const gates = [{ connect: gate() }];
    const h = gatedHarness((i) => gates[i]);
    const sub = collect(h.hub);
    const start = observe(h.hub.start());
    await gates[0].connect.entered;
    const close = observe(h.hub.close());
    await flush();
    assert.equal(close.settled, false, 'no early close resolution');
    gates[0].connect.resolve();
    await Promise.all([start.done, close.done]);
    assert.equal(close.ok, true);
    assert.equal(h.clients.length, 1);
    assert.equal(h.clients[0].ended, 1);
    assert.equal(listenQueries(h.clients[0]).length, 0);
    assert.equal(h.hub.isListenerHealthy(), false);
    assert.equal(h.scheduled.length, 0);
    assert.equal(
      sub.events.some((e) => e.type === 'listener-recovered'),
      false,
    );
    h.clients[0].emitter.emit('error', new Error('late'));
    h.clients[0].emitter.emit('notification', validNotification());
    assert.equal(sub.events.length, 0);
  },
);

test(
  'close while reconnect is in progress waits, ends new candidate once, no recovery or later reconnect',
  CASE,
  async () => {
    const gates = [{}, { connect: gate() }];
    const h = gatedHarness((i) => gates[i]);
    await h.hub.start();
    const sub = collect(h.hub);
    h.clients[0].emitter.emit('error', new Error('dropped'));
    assert.equal(h.scheduled.length, 1);
    h.scheduled.shift()();
    await gates[1].connect.entered;
    const close = observe(h.hub.close());
    await flush();
    assert.equal(close.settled, false);
    gates[1].connect.resolve();
    await close.done;
    assert.equal(close.ok, true);
    assert.equal(h.clients[0].ended, 1);
    assert.equal(h.clients.length, 2);
    assert.equal(h.clients[1].ended, 1);
    assert.equal(listenQueries(h.clients[1]).length, 0);
    assert.equal(h.hub.isListenerHealthy(), false);
    assert.equal(h.scheduled.length, 0);
    assert.equal(
      sub.events.some((e) => e.type === 'listener-recovered'),
      false,
    );
  },
);

test(
  'close twice shares the identical promise; healthy close unlistens and ends once',
  CASE,
  async () => {
    const h = gatedHarness();
    await h.hub.start();
    const first = h.hub.close();
    const second = h.hub.close();
    assert.equal(first, second);
    await first;
    assert.equal(h.hub.close(), first);
    assert.equal(h.clients[0].ended, 1);
    assert.ok(h.clients[0].queries.some((sql) => sql.startsWith('UNLISTEN')));
  },
);

test(
  'healthy close end rejection surfaces and creates no fresh connection',
  CASE,
  async () => {
    const sentinel = new Error('end refused');
    const gates = [{ end: gate() }];
    const h = gatedHarness((i) => gates[i]);
    await h.hub.start();
    const close = observe(h.hub.close());
    await gates[0].end.entered;
    assert.equal(close.settled, false);
    gates[0].end.reject(sentinel);
    await close.done;
    assert.equal(close.ok, false);
    assert.equal(close.error, sentinel);
    assert.equal(h.clients.length, 1);
    assert.equal(h.clients[0].ended, 1);
  },
);

test(
  'H01 row 1: prior reconnect end rejects while close is pending',
  CASE,
  async () => {
    const sentinel = new Error('prior end refused');
    const gates = [{ end: gate() }];
    const h = gatedHarness((i) => gates[i]);
    await h.hub.start();
    const sub = collect(h.hub);
    h.clients[0].emitter.emit('error', new Error('dropped'));
    assert.equal(h.scheduled.length, 1);
    const stale = h.scheduled[0];
    h.scheduled.shift()();
    await gates[0].end.entered;
    const first = h.hub.close();
    const second = h.hub.close();
    assert.equal(first, second);
    const a = observe(first);
    const b = observe(second);
    await flush();
    assert.equal(a.settled, false, 'no early close resolution');
    assert.doesNotThrow(() =>
      h.clients[0].emitter.emit('error', new Error('during disposal')),
    );
    assert.equal(h.scheduled.length, 0);
    gates[0].end.reject(sentinel);
    await Promise.all([a.done, b.done]);
    assert.equal(a.ok, false);
    assert.equal(a.error, sentinel);
    assert.equal(b.error, sentinel);
    assert.equal(h.clients.length, 1, 'no replacement client');
    assert.equal(h.clients[0].ended, 1);
    assert.equal(h.hub.isListenerHealthy(), false);
    assert.doesNotThrow(() =>
      h.clients[0].emitter.emit('error', new Error('late')),
    );
    h.clients[0].emitter.emit('notification', validNotification());
    stale();
    await flush();
    assert.equal(h.clients.length, 1);
    assert.equal(h.scheduled.length, 0);
    assert.equal(h.clients[0].ended, 1);
    assert.equal(
      sub.events.filter((e) => e.type !== 'heartbeat').length,
      0,
      'no recovery or story notification',
    );
  },
);

for (const phase of ['connect', 'listen']) {
  test(
    `H01 row 2: ${phase} acquisition rejects and its end also rejects while close is pending`,
    CASE,
    async () => {
      const primary = new Error(`${phase} primary`);
      const secondary = new Error(`${phase} secondary`);
      const gates = [{ [phase]: gate(), end: gate() }];
      const h = gatedHarness((i) => gates[i]);
      const sub = collect(h.hub);
      const start = observe(h.hub.start());
      await gates[0][phase].entered;
      const candidate = h.clients[0];
      assert.ok(
        candidate.emitter.listenerCount('error') >= 1,
        'error listener precedes connect',
      );
      assert.doesNotThrow(() =>
        candidate.emitter.emit('error', new Error('early')),
      );
      gates[0][phase].reject(primary);
      await gates[0].end.entered;
      const first = h.hub.close();
      const second = h.hub.close();
      assert.equal(first, second);
      const close = observe(first);
      assert.doesNotThrow(() =>
        candidate.emitter.emit('error', new Error('disposing')),
      );
      await flush();
      assert.equal(close.settled, false);
      gates[0].end.reject(secondary);
      await Promise.all([start.done, close.done]);
      assert.equal(start.ok, false);
      assert.equal(start.error, primary);
      assert.equal(close.ok, false);
      assert.equal(close.error, secondary);
      assert.equal(candidate.ended, 1);
      assert.equal(h.clients.length, 1);
      assert.equal(h.hub.isListenerHealthy(), false);
      assert.equal(h.scheduled.length, 0);
      assert.doesNotThrow(() =>
        candidate.emitter.emit('error', new Error('late')),
      );
      candidate.emitter.emit('notification', validNotification());
      assert.equal(sub.events.length, 0);
    },
  );
}

for (const phase of ['connect', 'listen']) {
  test(
    `H01 row 3: close during successful ${phase}, candidate end rejects`,
    CASE,
    async () => {
      const sentinel = undefined;
      const gates = [{ [phase]: gate(), end: gate() }];
      const h = gatedHarness((i) => gates[i]);
      const sub = collect(h.hub);
      const start = observe(h.hub.start());
      await gates[0][phase].entered;
      const candidate = h.clients[0];
      const close = observe(h.hub.close());
      await flush();
      assert.equal(close.settled, false);
      gates[0][phase].resolve();
      await gates[0].end.entered;
      assert.doesNotThrow(() =>
        candidate.emitter.emit('error', new Error('disposing')),
      );
      gates[0].end.reject(sentinel);
      await Promise.all([start.done, close.done]);
      assert.equal(close.ok, false);
      assert.equal(close.error, sentinel);
      assert.equal(candidate.ended, 1, 'no second acquisition-failure cleanup');
      assert.equal(
        listenQueries(candidate).length,
        phase === 'connect' ? 0 : 1,
      );
      assert.equal(
        candidate.queries.some((q) => q.startsWith('UNLISTEN')),
        false,
      );
      assert.equal(h.clients.length, 1);
      assert.equal(h.hub.isListenerHealthy(), false);
      assert.equal(h.scheduled.length, 0);
      assert.doesNotThrow(() =>
        candidate.emitter.emit('error', new Error('late')),
      );
      assert.equal(sub.events.length, 0);
    },
  );
}

test(
  'H01 row 4a: failed prior end before shutdown stops reconnect and later close rejects the same error',
  CASE,
  async () => {
    const sentinel = new Error('prior end refused');
    const gates = [{ end: gate() }];
    const h = gatedHarness((i) => gates[i]);
    await h.hub.start();
    h.clients[0].emitter.emit('error', new Error('dropped'));
    h.scheduled.shift()();
    await gates[0].end.entered;
    gates[0].end.reject(sentinel);
    await flush();
    assert.equal(h.scheduled.length, 0);
    assert.equal(h.clients.length, 1);
    assert.equal(h.clients[0].ended, 1);
    assert.equal(h.hub.isListenerHealthy(), false);
    assert.doesNotThrow(() =>
      h.clients[0].emitter.emit('error', new Error('late')),
    );
    assert.equal(h.scheduled.length, 0);
    const close = observe(h.hub.close());
    await close.done;
    assert.equal(close.ok, false);
    assert.equal(close.error, sentinel);
    assert.equal(h.clients[0].ended, 1);
    assert.equal(h.clients.length, 1);
  },
);

test(
  'H01 row 4b: failed reconnect candidate end before shutdown stops reconnect and later close rejects the same error',
  CASE,
  async () => {
    const primary = new Error('connect refused');
    const secondary = new Error('candidate end refused');
    const gates = [{}, { connect: gate(), end: gate() }];
    const h = gatedHarness((i) => gates[i]);
    await h.hub.start();
    h.clients[0].emitter.emit('error', new Error('dropped'));
    h.scheduled.shift()();
    await gates[1].connect.entered;
    gates[1].connect.reject(primary);
    await gates[1].end.entered;
    gates[1].end.reject(secondary);
    await flush();
    assert.equal(h.scheduled.length, 0);
    assert.equal(h.clients.length, 2);
    assert.equal(h.clients[1].ended, 1);
    assert.doesNotThrow(() =>
      h.clients[1].emitter.emit('error', new Error('late')),
    );
    assert.equal(h.scheduled.length, 0);
    const close = observe(h.hub.close());
    await close.done;
    assert.equal(close.ok, false);
    assert.equal(close.error, secondary);
    assert.equal(h.clients[1].ended, 1);
    assert.equal(h.clients[0].ended, 1);
    assert.equal(h.clients.length, 2);
  },
);

test(
  'H01 positive control: confirmed end keeps bounded reconnect after acquisition failure',
  CASE,
  async () => {
    const gates = [{}, { connect: gate() }];
    const h = gatedHarness((i) => gates[i]);
    await h.hub.start();
    const sub = collect(h.hub);
    h.clients[0].emitter.emit('error', new Error('dropped'));
    h.scheduled.shift()();
    await gates[1].connect.entered;
    gates[1].connect.reject(new Error('refused'));
    await flush();
    assert.equal(h.scheduled.length, 1, 'bounded backoff retained');
    h.scheduled.shift()();
    await flush();
    assert.equal(h.clients.length, 3);
    assert.equal(h.hub.isListenerHealthy(), true);
    assert.ok(sub.events.some((e) => e.type === 'listener-recovered'));
    await h.hub.close();
  },
);

test(
  'close terminates the whole observable, including heartbeats, and refuses late subscribers',
  CASE,
  async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    try {
      const h = gatedHarness();
      await h.hub.start();
      let authCalls = 0;
      const sub = collect(h.hub, {
        stillAuthorized: async () => {
          authCalls += 1;
          return true;
        },
      });
      const lateObservable = h.hub.subscribe({
        ownerId: randomUUID(),
        storyId: randomUUID(),
      });
      await h.hub.close();
      assert.equal(sub.completed, true);
      t.mock.timers.tick(30_000);
      await flush();
      assert.equal(authCalls, 0);
      assert.equal(
        sub.events.some((e) => e.type === 'heartbeat'),
        false,
      );
      assert.throws(() =>
        h.hub.subscribe({ ownerId: randomUUID(), storyId: randomUUID() }),
      );
      let lateCompleted = false;
      lateObservable.subscribe({ complete: () => (lateCompleted = true) });
      assert.equal(lateCompleted, true);
    } finally {
      t.mock.timers.reset();
    }
  },
);

test(
  'denied heartbeat authorization completes the whole subscriber, releases its allocation and leaves other streams active',
  CASE,
  async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    try {
      const h = gatedHarness();
      await h.hub.start();
      let revokedCalls = 0;
      let revokedAllowed = true;
      const revoked = collect(h.hub, {
        stillAuthorized: async () => {
          revokedCalls += 1;
          return revokedAllowed;
        },
      });
      let otherCalls = 0;
      const other = collect(h.hub, {
        stillAuthorized: async () => {
          otherCalls += 1;
          return true;
        },
      });
      assert.equal(h.hub.activeStreamCount(), 2);

      // Positive control: authorized heartbeat keeps the stream open.
      t.mock.timers.tick(15_000);
      await flush();
      assert.equal(revokedCalls, 1);
      assert.equal(
        revoked.events.filter((e) => e.type === 'heartbeat').length,
        1,
      );
      assert.equal(revoked.completed, false);

      // Revocation: the entire subscriber completes, not just its subject.
      revokedAllowed = false;
      t.mock.timers.tick(15_000);
      await flush();
      assert.equal(revokedCalls, 2);
      assert.equal(revoked.completed, true);
      assert.equal(revoked.error, undefined);
      assert.equal(h.hub.activeStreamCount(), 1, 'allocation released');

      // No further authorization or events after revocation.
      const eventsAfter = revoked.events.length;
      t.mock.timers.tick(60_000);
      await flush();
      assert.equal(revokedCalls, 2);
      assert.equal(revoked.events.length, eventsAfter);

      // The other authorized stream is unaffected.
      assert.equal(other.completed, false);
      assert.ok(otherCalls >= 3, 'other stream keeps authorizing');
      assert.ok(
        other.events.filter((e) => e.type === 'heartbeat').length >= 3,
        'other stream keeps emitting heartbeats',
      );
      await h.hub.close();
      assert.equal(other.completed, true);
    } finally {
      t.mock.timers.reset();
    }
  },
);

test(
  'close waits for a pending heartbeat authorization and starts no further authorization',
  CASE,
  async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const auth = gate();
    try {
      const h = gatedHarness();
      await h.hub.start();
      let authCalls = 0;
      const sub = collect(h.hub, {
        stillAuthorized: () => {
          authCalls += 1;
          return auth.promise;
        },
      });
      t.mock.timers.tick(15_000);
      assert.equal(authCalls, 1);
      const close = observe(h.hub.close());
      await flush();
      assert.equal(close.settled, false, 'close waits for authorization');
      t.mock.timers.tick(30_000);
      assert.equal(authCalls, 1, 'no additional authorization after closure');
      auth.resolve(true);
      await close.done;
      assert.equal(close.ok, true);
      assert.equal(authCalls, 1);
      assert.equal(sub.completed, true);
      assert.equal(
        sub.events.some((e) => e.type === 'heartbeat'),
        false,
      );
    } finally {
      auth.resolve(true);
      t.mock.timers.reset();
    }
  },
);

test(
  'lifecycle provider closes the hub before shutdown and records failure redacted without throwing',
  CASE,
  async () => {
    assert.equal(
      StoryUpdateHubLifecycle.prototype.onApplicationShutdown,
      undefined,
    );
    assert.equal(
      typeof StoryUpdateHubLifecycle.prototype.beforeApplicationShutdown,
      'function',
    );
    assert.equal(
      typeof DatabaseLifecycle.prototype.onApplicationShutdown,
      'function',
    );
    assert.equal(
      typeof CacheLifecycle.prototype.onApplicationShutdown,
      'function',
    );
    let closes = 0;
    const ok = new StoryUpdateHubLifecycle({
      close: async () => {
        closes += 1;
      },
    });
    await ok.beforeApplicationShutdown();
    assert.equal(closes, 1);
    await new StoryUpdateHubLifecycle(null).beforeApplicationShutdown();

    const priorExit = process.exitCode;
    const realWrite = process.stderr.write;
    const lines = [];
    process.stderr.write = (chunk) => {
      lines.push(String(chunk));
      return true;
    };
    try {
      process.exitCode = undefined;
      const secret = 'postgres://user:hunter2@host/db';
      const failing = new StoryUpdateHubLifecycle({
        close: () => Promise.reject(new Error(secret)),
      });
      await failing.beforeApplicationShutdown();
      assert.ok(process.exitCode);
      const text = lines.join('');
      assert.ok(text.includes('api.database.listener_cleanup_failed'));
      assert.equal(text.includes('hunter2'), false);
    } finally {
      process.stderr.write = realWrite;
      process.exitCode = priorExit;
    }
  },
);

test('source retains abortOnError false and Database/Cache lifecycle shutdown hooks', () => {
  const app = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');
  assert.match(app, /abortOnError:\s*false/);
  const providers = readFileSync(
    new URL('../src/bootstrap/api-providers.ts', import.meta.url),
    'utf8',
  );
  for (const name of ['DatabaseLifecycle', 'CacheLifecycle']) {
    assert.match(
      providers,
      new RegExp(
        `class ${name} \\{[\\s\\S]*?onApplicationShutdown\\(\\)[\\s\\S]*?\\n\\}`,
      ),
    );
  }
  assert.match(providers, /beforeApplicationShutdown\(\)/);
});
