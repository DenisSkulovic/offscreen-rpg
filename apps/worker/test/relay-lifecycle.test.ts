import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRelayLifecycle } from '../src/runtime/relay-lifecycle';
import { runRelayWithCustody } from '../src/bootstrap/relay-custody';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(
  opts: { state?: string; shutdownThrows?: unknown; closeFails?: unknown } = {},
) {
  const events: string[] = [];
  const relay = deferred();
  const work = deferred();
  let state = opts.state ?? 'RUNNING';
  const lifecycle = createRelayLifecycle({
    abort: () => {
      // Abort is idempotent: record only the first call.
      if (!events.includes('abort')) events.push('abort');
      relay.resolve();
    },
    relay: relay.promise,
    work: work.promise,
    worker: {
      getState: () => state,
      shutdown: () => {
        events.push('shutdown');
        if ('shutdownThrows' in opts) throw opts.shutdownThrows;
        state = 'STOPPING';
        work.resolve();
      },
    },
    closeConnections: async () => {
      events.push('close');
      if ('closeFails' in opts) throw opts.closeFails;
    },
  });
  return { events, relay, work, lifecycle };
}

const flush = () => new Promise<void>((r) => setImmediate(r));

describe('relay lifecycle', () => {
  it('stops in order abort, relay, shutdown, work, close and memoizes', async () => {
    const { events, lifecycle } = setup();
    const a = lifecycle.stop();
    assert.equal(lifecycle.stop(), a);
    await a;
    await lifecycle.stop();
    assert.deepEqual(events, ['abort', 'shutdown', 'close']);
    await lifecycle.done;
  });

  it('does not shut down a worker that is not RUNNING', async () => {
    const { events, work, lifecycle } = setup({ state: 'STOPPED' });
    work.resolve();
    await lifecycle.stop();
    assert.deepEqual(events, ['abort', 'close']);
  });

  it('rejects done on unexpected relay failure and still cleans up', async () => {
    const { events, relay, lifecycle } = setup();
    const boom = new Error('relay');
    relay.reject(boom);
    await assert.rejects(lifecycle.done, (e) => e === boom);
    await assert.rejects(lifecycle.stop(), (e) => e === boom);
    assert.deepEqual(events, ['abort', 'shutdown', 'close']);
  });

  it('rejects done when Worker.run rejects and stop still closes', async () => {
    const { events, work, lifecycle } = setup({ state: 'STOPPED' });
    const boom = new Error('work');
    work.reject(boom);
    await assert.rejects(lifecycle.done, (e) => e === boom);
    await assert.rejects(lifecycle.stop(), (e) => e === boom);
    assert.deepEqual(events, ['abort', 'close']);
  });

  it('surfaces a connection close failure', async () => {
    const boom = new Error('close');
    const { lifecycle } = setup({ closeFails: boom });
    await assert.rejects(lifecycle.stop(), (e) => e === boom);
  });

  it('retains multiple distinct failures in order and dedupes references', async () => {
    const closeErr = new Error('close');
    const relayErr = new Error('relay');
    const { relay, work, lifecycle } = setup({
      state: 'STOPPED',
      closeFails: closeErr,
    });
    relay.reject(relayErr);
    work.reject(relayErr);
    await assert.rejects(lifecycle.stop(), (e) => {
      assert.ok(e instanceof AggregateError);
      assert.deepEqual(e.errors, [relayErr, closeErr]);
      return true;
    });
  });

  it('waits for work after a synchronous shutdown throw before closing', async () => {
    const shutdownErr = new Error('shutdown');
    const { events, work, lifecycle } = setup({ shutdownThrows: shutdownErr });
    let settled = false;
    const stop = lifecycle.stop().then(
      () => (settled = true),
      () => (settled = true),
    );
    try {
      await flush();
      assert.equal(settled, false);
      assert.deepEqual(events, ['abort', 'shutdown']);
    } finally {
      work.resolve();
    }
    await stop;
    assert.deepEqual(events, ['abort', 'shutdown', 'close']);
    await assert.rejects(lifecycle.stop(), (e) => e === shutdownErr);
  });
});

describe('runRelayWithCustody', () => {
  function custody(
    o: {
      startError?: { e: unknown };
      stopError?: unknown;
      dbError?: unknown;
      stopGate?: Promise<void>;
    } = {},
  ) {
    const events: string[] = [];
    const reports: [string, unknown][] = [];
    const done = deferred();
    let stopCalls = 0;
    let handler: (() => void) | undefined;
    const args = {
      database: {
        close: async () => {
          events.push('db');
          if (o.dbError !== undefined) throw o.dbError;
        },
      },
      start: async () => {
        if (o.startError) throw o.startError.e;
        return {
          done: done.promise,
          stop: async () => {
            stopCalls++;
            events.push('runtime');
            if (o.stopGate) await o.stopGate;
            if (o.stopError !== undefined) throw o.stopError;
          },
        };
      },
      registerStop: (h: () => void) => {
        handler = h;
        events.push('register');
        return () => events.push('unregister');
      },
      reportCleanup: (r: 'runtime' | 'database' | 'signals', e: unknown) => {
        reports.push([r, e]);
      },
    };
    return {
      args,
      events,
      reports,
      done,
      stopCalls: () => stopCalls,
      signal: () => handler?.(),
    };
  }
  const tick = () => new Promise((r) => setImmediate(r));

  it('start failure with DB cleanup rejection preserves the sentinel', async () => {
    const primary = new Error('start');
    const c = custody({ startError: { e: primary }, dbError: new Error('db') });
    await assert.rejects(runRelayWithCustody(c.args), (e) => e === primary);
    assert.equal(c.stopCalls(), 0);
    assert.equal(c.reports[0]?.[0], 'database');
  });

  it('done rejection keeps primary and reports stop and DB failures', async () => {
    const primary = new Error('done');
    const c = custody({ stopError: new Error('s'), dbError: new Error('d') });
    const p = runRelayWithCustody(c.args);
    await tick();
    c.done.reject(primary);
    await assert.rejects(p, (e) => e === primary);
    assert.deepEqual(
      c.reports.map((r) => r[0]),
      ['runtime', 'database'],
    );
  });

  it('no primary surfaces first cleanup error and reports the rest', async () => {
    const s = new Error('s');
    const c = custody({ stopError: s, dbError: new Error('d') });
    const p = runRelayWithCustody(c.args);
    await tick();
    c.done.resolve();
    await assert.rejects(p, (e) => e === s);
    assert.deepEqual(
      c.reports.map((r) => r[0]),
      ['database'],
    );
  });

  it('preserves an undefined rejection', async () => {
    const c = custody();
    const p = runRelayWithCustody(c.args);
    await tick();
    c.done.reject(undefined);
    await assert.rejects(p, (e) => e === undefined);
  });

  it('repeated stop requests run one stop; unregister only after DB close', async () => {
    const gate = deferred();
    const c = custody({ stopGate: gate.promise });
    let settled = false;
    const p = runRelayWithCustody(c.args).then(() => (settled = true));
    await tick();
    c.signal();
    c.signal();
    c.done.resolve();
    await tick();
    assert.equal(c.stopCalls(), 1);
    assert.deepEqual(c.events, ['register', 'runtime']);
    assert.equal(settled, false);
    gate.resolve();
    await p;
    assert.equal(c.stopCalls(), 1);
    assert.deepEqual(c.events, ['register', 'runtime', 'db', 'unregister']);
  });

  it('a rejected signal-initiated stop is observed, not unhandled', async () => {
    const s = new Error('s');
    const c = custody({ stopError: s });
    const p = runRelayWithCustody(c.args);
    await tick();
    c.signal();
    c.done.resolve();
    await assert.rejects(p, (e) => e === s);
  });

  it('successful path closes runtime then DB then unregisters', async () => {
    const c = custody();
    const p = runRelayWithCustody(c.args);
    await tick();
    c.done.resolve();
    await p;
    assert.deepEqual(c.events, ['register', 'runtime', 'db', 'unregister']);
  });

  it('registerStop throwing stops runtime then DB', async () => {
    const c = custody();
    const boom = new Error('reg');
    c.args.registerStop = () => {
      throw boom;
    };
    await assert.rejects(runRelayWithCustody(c.args), (e) => e === boom);
    assert.deepEqual(c.events, ['runtime', 'db']);
  });
});
