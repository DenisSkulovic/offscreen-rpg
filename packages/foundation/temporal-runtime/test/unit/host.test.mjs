import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as root from '../../dist/index.js';
import { openHostWithDependencies, openWorkerHostWithDependencies } from '../../dist/host.js';

const tick = () => new Promise((r) => setImmediate(r));

function deferred() {
  const d = {};
  d.promise = new Promise((resolve, reject) => {
    d.resolve = resolve;
    d.reject = reject;
  });
  return d;
}

function setup(over = {}) {
  const log = [];
  const conn = (name, closeFail) => ({
    close: async () => {
      log.push(`close:${name}`);
      if (closeFail) throw closeFail;
    },
  });
  const native = conn('native', over.nativeCloseFail);
  const clientConn = conn('client', over.clientCloseFail);
  const workers = [];
  const deps = {
    connectNative: async (a) => {
      log.push(`native:${a}`);
      if (over.nativeFail) throw over.nativeFail;
      return native;
    },
    connectClient: async (a) => {
      log.push(`clientConn:${a}`);
      if (over.clientConnFail) throw over.clientConnFail;
      return clientConn;
    },
    createClient: (c, ns) => {
      log.push(`client:${ns}`);
      if (over.clientFail) throw over.clientFail;
      assert.equal(c, clientConn);
      return { fakeClient: true, ns };
    },
    createWorker: async (opts) => {
      log.push('create');
      if (over.createGate) await over.createGate.promise;
      if (over.createFail) throw over.createFail;
      const run = deferred();
      const w = {
        opts,
        shutdowns: 0,
        run: () => {
          if (over.runThrow) throw over.runThrow;
          return w.runD.promise;
        },
        runD: run,
        status: { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING' },
        statusReads: 0,
        getStatus: () => {
          w.statusReads++;
          if (over.statusThrow) throw over.statusThrow;
          return w.status;
        },
        shutdown: () => {
          w.shutdowns++;
          log.push('shutdown');
          if (over.shutdownThrow) throw over.shutdownThrow;
          if (!over.holdShutdown) run.resolve();
        },
      };
      workers.push(w);
      return w;
    },
  };
  return { deps, log, workers, native, clientConn };
}

const OPEN = { address: ' host:7233 ', namespace: ' ns ' };
const START = { taskQueue: ' q ', workflowsPath: '/w.js' };
const open = (s) => openHostWithDependencies(OPEN, s.deps);
const workerDeps = (s) => ({ connectNative: s.deps.connectNative, createWorker: s.deps.createWorker });
const openWorker = (s) => openWorkerHostWithDependencies(OPEN, workerDeps(s));

test('importing the package performs no I/O and exposes host acquisition entrypoints', () => {
  assert.deepEqual(Object.keys(root).sort(), ['openTemporalHost', 'openTemporalWorkerHost'].sort());
});

test('invalid open options refuse before acquisition', async () => {
  for (const bad of [null, { address: ' ', namespace: 'n' }, { address: 'a', namespace: '' }, { address: 1, namespace: 'n' }]) {
    const s = setup();
    await assert.rejects(openHostWithDependencies(bad, s.deps));
    assert.deepEqual(s.log, []);
  }
});

test('acquisition order, trimmed values, client bound to namespace', async () => {
  const s = setup();
  const host = await open(s);
  assert.deepEqual(s.log, ['native:host:7233', 'clientConn:host:7233', 'client:ns']);
  assert.equal(host.client.ns, 'ns');
});

test('invalid worker options refuse before Worker create and keep host idle', async () => {
  const s = setup();
  const host = await open(s);
  for (const bad of [
    {},
    { taskQueue: ' ', workflowsPath: 'x' },
    { taskQueue: 'q' },
    { taskQueue: 'q', workflowsPath: 'x', workflowBundle: {} },
    { taskQueue: 'q', workflowsPath: 'x', connection: {} },
    { taskQueue: 'q', workflowsPath: 'x', namespace: undefined },
    null,
  ]) {
    await assert.rejects(host.startWorker(bad));
  }
  assert.ok(!s.log.includes('create'));
  const { termination } = await host.startWorker(START);
  assert.equal(s.workers[0].opts.taskQueue, 'q');
  assert.equal(s.workers[0].opts.namespace, 'ns');
  assert.equal(s.workers[0].opts.connection, s.native);
  assert.notEqual(s.workers[0].opts, START);
  await host.stopWorker();
  await termination;
  await host.close();
});

test('partial acquisition: client connection failure closes native', async () => {
  const boom = new Error('boom');
  const s = setup({ clientConnFail: boom });
  await assert.rejects(open(s), (e) => e === boom);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:native']);
});

test('partial acquisition: client construction failure aggregates cleanup failures, primary first', async () => {
  const boom = new Error('boom');
  const c1 = new Error('c1');
  const c2 = new Error('c2');
  const s = setup({ clientFail: boom, clientCloseFail: c1, nativeCloseFail: c2 });
  await assert.rejects(open(s), (e) => {
    assert.ok(e instanceof AggregateError);
    assert.deepEqual(e.errors, [boom, c1, c2]);
    return true;
  });
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client', 'close:native']);
});

test('normal create/run/stop/replace/close with fresh generation', async () => {
  const s = setup();
  const host = await open(s);
  const a = await host.startWorker(START);
  await host.stopWorker();
  await a.termination;
  const stop1 = host.stopWorker();
  assert.equal(host.stopWorker(), stop1, 'idle after stop returns the same receipt');
  const b = await host.startWorker(START);
  assert.equal(s.workers.length, 2);
  assert.notEqual(a.termination, b.termination);
  const fresh = host.stopWorker();
  assert.notEqual(fresh, stop1);
  await fresh;
  await b.termination;
  await host.close();
  assert.equal(s.workers[0].shutdowns, 1);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client', 'close:native']);
});

test('stop before any start is a no-op; start after close and stop after close refuse', async () => {
  const s = setup();
  const host = await open(s);
  await host.stopWorker();
  await host.close();
  await assert.rejects(host.startWorker(START));
  await assert.rejects(host.stopWorker());
});

test('overlap: start during starting, stop/close during starting, start during running refuse', async () => {
  const gate = deferred();
  const s = setup({ createGate: gate });
  const host = await open(s);
  const starting = host.startWorker(START);
  await assert.rejects(host.startWorker(START));
  await assert.rejects(host.stopWorker());
  await assert.rejects(host.close());
  gate.resolve();
  const { termination } = await starting;
  await assert.rejects(host.startWorker(START));
  await host.close();
  await termination;
});

test('stop overlap: repeated stop shares promise, start and close refuse while stopping', async () => {
  const s = setup({ holdShutdown: true });
  const host = await open(s);
  const { termination } = await host.startWorker(START);
  const stop = host.stopWorker();
  assert.equal(host.stopWorker(), stop);
  await assert.rejects(host.startWorker(START));
  await assert.rejects(host.close());
  await tick();
  assert.equal(s.workers[0].shutdowns, 1);
  let settled = false;
  stop.then(() => (settled = true));
  await tick();
  assert.equal(settled, false);
  s.workers[0].runD.resolve();
  await stop;
  await termination;
  assert.equal(s.workers[0].shutdowns, 1);
  await host.close();
});

test('close while running stops the worker, repeated close shares result', async () => {
  const s = setup({ holdShutdown: true });
  const host = await open(s);
  const { termination } = await host.startWorker(START);
  const c = host.close();
  assert.equal(host.close(), c);
  assert.equal(s.workers[0].shutdowns, 1);
  await tick();
  assert.ok(!s.log.includes('close:native'), 'native stays open until quiescence');
  s.workers[0].runD.resolve();
  await c;
  await termination;
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client', 'close:native']);
  assert.equal(host.close(), c);
});

test('Worker.create failure closes acquired connections, aggregates close failures, no restart', async () => {
  const boom = new Error('create');
  const c1 = new Error('c1');
  const s = setup({ createFail: boom, clientCloseFail: c1 });
  const host = await open(s);
  let err;
  await host.startWorker(START).catch((e) => (err = e));
  assert.ok(err instanceof AggregateError);
  assert.deepEqual(err.errors, [boom, c1]);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client', 'close:native']);
  await assert.rejects(host.startWorker(START));
  await assert.rejects(host.close(), (e) => e === err);
  assert.equal(s.log.filter((l) => l === 'close:native').length, 1);
});

test('synchronous run throw is unsafe: no native close, no restart, close rejects with primary', async () => {
  const boom = new Error('runthrow');
  const s = setup({ runThrow: boom });
  const host = await open(s);
  await assert.rejects(host.startWorker(START), (e) => e === boom);
  await assert.rejects(host.startWorker(START));
  await assert.rejects(host.close(), (e) => e === boom);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client']);
});

test('asynchronous run failure is visible on termination, unsafe, no unhandled rejection', async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const s = setup();
    const host = await open(s);
    const { termination } = await host.startWorker(START);
    const boom = new Error('async');
    s.workers[0].runD.reject(boom);
    await tick();
    await tick();
    await assert.rejects(termination, (e) => e === boom);
    await assert.rejects(host.startWorker(START));
    await assert.rejects(host.stopWorker(), (e) => e === boom);
    await assert.rejects(host.close(), (e) => e === boom);
    assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client']);
    await tick();
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('unobserved unexpected failure produces no unhandled rejection', async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const s = setup();
    const host = await open(s);
    await host.startWorker(START); // termination ignored
    s.workers[0].runD.reject(new Error('ignored'));
    await tick();
    await tick();
    await tick();
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('early normal termination is failure but quiescent: close releases both and rejects', async () => {
  const s = setup();
  const host = await open(s);
  const { termination } = await host.startWorker(START);
  s.workers[0].runD.resolve();
  await assert.rejects(termination, /ended unexpectedly/);
  await assert.rejects(host.startWorker(START));
  await assert.rejects(host.close(), /ended unexpectedly/);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client', 'close:native']);
});

test('shutdown exception leaves quiescence unestablished: no native close, no restart', async () => {
  const boom = new Error('shutdown');
  const s = setup({ shutdownThrow: boom });
  const host = await open(s);
  await host.startWorker(START);
  await assert.rejects(host.stopWorker(), (e) => e === boom);
  await assert.rejects(host.stopWorker(), (e) => e === boom);
  await assert.rejects(host.startWorker(START));
  assert.equal(s.workers[0].shutdowns, 1);
  await assert.rejects(host.close(), (e) => e === boom);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client']);
});

test('run rejection during stop is unsafe; close failure aggregates after primary', async () => {
  const boom = new Error('run');
  const c1 = new Error('c1');
  const s = setup({ holdShutdown: true, clientCloseFail: c1 });
  const host = await open(s);
  const { termination } = await host.startWorker(START);
  const stop = host.stopWorker();
  s.workers[0].runD.reject(boom);
  await assert.rejects(stop, (e) => e === boom);
  await assert.rejects(termination, (e) => e === boom);
  await assert.rejects(host.close(), (e) => {
    assert.ok(e instanceof AggregateError);
    assert.deepEqual(e.errors, [boom, c1]);
    return true;
  });
  assert.ok(!s.log.includes('close:native'));
});

test('close cleanup failures aggregate independently and native close is attempted', async () => {
  const c1 = new Error('c1');
  const c2 = new Error('c2');
  const s = setup({ clientCloseFail: c1, nativeCloseFail: c2 });
  const host = await open(s);
  await assert.rejects(host.close(), (e) => {
    assert.ok(e instanceof AggregateError);
    assert.deepEqual(e.errors, [c1, c2]);
    return true;
  });
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client', 'close:native']);
});

test('a single cleanup failure is thrown unwrapped and never retried', async () => {
  const c1 = new Error('c1');
  const s = setup({ nativeCloseFail: c1 });
  const host = await open(s);
  const p = host.close();
  await assert.rejects(p, (e) => e === c1);
  await assert.rejects(host.close(), (e) => e === c1);
  assert.equal(s.log.filter((l) => l === 'close:native').length, 1);
});

test('getWorkerStatus is null while idle and while start is pending', async () => {
  const createGate = deferred();
  const s = setup({ createGate });
  const host = await open(s);
  assert.equal(host.getWorkerStatus(), null);
  const starting = host.startWorker(START);
  await tick();
  assert.equal(host.getWorkerStatus(), null);
  createGate.resolve();
  const { termination } = await starting;
  assert.notEqual(host.getWorkerStatus(), null);
  await host.stopWorker();
  await termination;
  await host.close();
});

test('getWorkerStatus returns a copy of the three fields and reflects current values', async () => {
  const s = setup();
  const host = await open(s);
  await host.startWorker(START);
  const w = s.workers[0];
  w.status = { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING', extra: 'hidden' };
  const first = host.getWorkerStatus();
  assert.deepEqual(first, { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING' });
  assert.notEqual(first, w.status);
  assert.equal(w.statusReads, 1);
  w.status = { runState: 'DRAINING', workflowPollerState: 'SHUTDOWN', activityPollerState: 'NOT_POLLING' };
  const second = host.getWorkerStatus();
  assert.deepEqual(second, { runState: 'DRAINING', workflowPollerState: 'SHUTDOWN', activityPollerState: 'NOT_POLLING' });
  assert.deepEqual(first, { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING' });
  assert.equal(w.statusReads, 2);
  await host.stopWorker();
  await host.close();
});

test('mutating a returned status copy cannot mutate the worker status', async () => {
  const s = setup();
  const host = await open(s);
  await host.startWorker(START);
  const w = s.workers[0];
  const snap = host.getWorkerStatus();
  snap.runState = 'STOPPED';
  snap.workflowPollerState = 'SHUTDOWN';
  assert.deepEqual(w.status, { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING' });
  assert.deepEqual(host.getWorkerStatus(), { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING' });
  await host.stopWorker();
  await host.close();
});

test('a prior generation is never observed after stop or in a second generation', async () => {
  const s = setup();
  const host = await open(s);
  await host.startWorker(START);
  s.workers[0].status = { runState: 'RUNNING', workflowPollerState: 'POLLING', activityPollerState: 'POLLING' };
  await host.stopWorker();
  const reads = s.workers[0].statusReads;
  assert.equal(host.getWorkerStatus(), null);
  await host.startWorker(START);
  s.workers[0].status = { runState: 'STOPPED', workflowPollerState: 'SHUTDOWN', activityPollerState: 'SHUTDOWN' };
  s.workers[1].status = { runState: 'INITIALIZED', workflowPollerState: 'NOT_POLLING', activityPollerState: 'NOT_POLLING' };
  assert.deepEqual(host.getWorkerStatus(), { runState: 'INITIALIZED', workflowPollerState: 'NOT_POLLING', activityPollerState: 'NOT_POLLING' });
  assert.equal(s.workers[0].statusReads, reads);
  await host.stopWorker();
  assert.equal(host.getWorkerStatus(), null);
  await host.close();
});

test('getWorkerStatus is null while stopping, closed and failed, without reading the worker', async () => {
  const s = setup({ holdShutdown: true });
  const host = await open(s);
  const { termination } = await host.startWorker(START);
  const stop = host.stopWorker();
  assert.equal(host.getWorkerStatus(), null);
  s.workers[0].runD.resolve();
  await stop;
  await termination;
  await host.close();
  assert.equal(host.getWorkerStatus(), null);
  assert.equal(s.workers[0].statusReads, 0);

  const f = setup();
  const failing = await open(f);
  const t = (await failing.startWorker(START)).termination;
  f.workers[0].runD.resolve();
  await assert.rejects(t);
  assert.equal(failing.getWorkerStatus(), null);
  assert.equal(f.workers[0].statusReads, 0);
  await assert.rejects(failing.close());
  assert.equal(failing.getWorkerStatus(), null);
});

test('a throwing native status read returns null without changing host state', async () => {
  const s = setup({ statusThrow: new Error('status boom') });
  const host = await open(s);
  const { termination } = await host.startWorker(START);
  assert.equal(host.getWorkerStatus(), null);
  assert.equal(s.workers[0].statusReads, 1);
  await assert.rejects(host.startWorker(START), /while running/);
  await host.stopWorker();
  await termination;
  await host.close();
});

const ACT = {
  doOne: async () => 'one',
  doTwo: async () => 'two',
};

test('Worker registration: activity-only succeeds without workflow sources', async () => {
  const s = setup();
  const host = await open(s);
  const opts = { taskQueue: ' q ', activities: ACT };
  const { termination } = await host.startWorker(opts);
  assert.equal(s.workers.length, 1);
  assert.equal(s.workers[0].opts.workflowsPath, undefined);
  assert.equal(s.workers[0].opts.workflowBundle, undefined);
  await host.stopWorker();
  await termination;
  await host.close();
});

test('Worker registration: activities reach native Worker create unchanged', async () => {
  const s = setup();
  const host = await open(s);
  const opts = { taskQueue: 'q', activities: ACT };
  const { termination } = await host.startWorker(opts);
  assert.equal(s.workers[0].opts.activities, ACT);
  assert.equal(s.workers[0].opts.activities.doOne, ACT.doOne);
  await host.stopWorker();
  await termination;
  await host.close();
});

test('Worker registration: workflow path, bundle and combined remain accepted', async () => {
  const s = setup();
  const host = await open(s);
  const pathOnly = { taskQueue: 'q', workflowsPath: '/w.js' };
  const { termination: t1 } = await host.startWorker(pathOnly);
  await host.stopWorker();
  await t1;

  const bundleOnly = { taskQueue: 'q', workflowBundle: { codePath: '/bundle.js' } };
  const { termination: t2 } = await host.startWorker(bundleOnly);
  await host.stopWorker();
  await t2;

  const combined = { taskQueue: 'q', workflowsPath: '/w.js', activities: { act: async () => {} } };
  const { termination: t3 } = await host.startWorker(combined);
  assert.equal(s.workers[2].opts.activities.act, combined.activities.act);
  await host.stopWorker();
  await t3;
  await host.close();
  assert.equal(s.workers.length, 3);
});

test('Worker registration: empty activities without workflows refuse before Worker create', async () => {
  const s = setup();
  const host = await open(s);
  for (const bad of [
    { taskQueue: 'q' },
    { taskQueue: 'q', activities: null },
    { taskQueue: 'q', activities: {} },
    { taskQueue: 'q', activities: { notFn: 1 } },
  ]) {
    await assert.rejects(host.startWorker(bad));
  }
  assert.ok(!s.log.includes('create'));
  await host.close();
});

test('Worker registration: both workflow sources refuse before Worker create', async () => {
  const s = setup();
  const host = await open(s);
  await assert.rejects(host.startWorker({ taskQueue: 'q', workflowsPath: '/w.js', workflowBundle: {} }));
  assert.ok(!s.log.includes('create'));
  await host.close();
});

test('worker-only acquisition opens native without client connection or Client', async () => {
  const s = setup();
  const host = await openWorker(s);
  assert.deepEqual(s.log, ['native:host:7233']);
  assert.equal('client' in host, false);
  await host.close();
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:native']);
});

test('worker-only invalid open options refuse before acquisition', async () => {
  for (const bad of [null, { address: ' ', namespace: 'n' }, { address: 'a', namespace: '' }, { address: 1, namespace: 'n' }]) {
    const s = setup();
    await assert.rejects(openWorkerHostWithDependencies(bad, workerDeps(s)));
    assert.deepEqual(s.log, []);
  }
});

test('worker-only acquisition does not create a Worker', async () => {
  const s = setup();
  const host = await openWorker(s);
  assert.equal(s.workers.length, 0);
  assert.ok(!s.log.includes('create'));
  await host.close();
});

test('worker-only host supports activity-only and workflow registration', async () => {
  const s = setup();
  const host = await openWorker(s);
  const { termination: t1 } = await host.startWorker({ taskQueue: 'q', activities: ACT });
  await host.stopWorker();
  await t1;
  const { termination: t2 } = await host.startWorker(START);
  assert.equal(s.workers[1].opts.workflowsPath, '/w.js');
  await host.stopWorker();
  await t2;
  await host.close();
  assert.equal(s.workers.length, 2);
});

test('worker-only normal stop and close release native exactly once', async () => {
  const s = setup();
  const host = await openWorker(s);
  const { termination } = await host.startWorker(START);
  await host.stopWorker();
  await termination;
  await host.close();
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:native']);
  assert.equal(s.log.filter((l) => l === 'close:native').length, 1);
});

test('worker-only repeated close shares result', async () => {
  const s = setup();
  const host = await openWorker(s);
  const c = host.close();
  assert.equal(host.close(), c);
  await c;
  assert.equal(host.close(), c);
});

test('worker-only Worker.create failure closes native only', async () => {
  const boom = new Error('create');
  const c1 = new Error('c1');
  const s = setup({ createFail: boom, nativeCloseFail: c1 });
  const host = await openWorker(s);
  let err;
  await host.startWorker(START).catch((e) => (err = e));
  assert.ok(err instanceof AggregateError);
  assert.deepEqual(err.errors, [boom, c1]);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:native']);
  assert.ok(!s.log.includes('close:client'));
});

test('worker-only failed native acquisition propagates original error', async () => {
  const boom = new Error('native');
  const s = setup({ nativeFail: boom });
  await assert.rejects(openWorker(s), (e) => e === boom);
  assert.deepEqual(s.log, ['native:host:7233']);
});

test('worker-only unknown quiescence prevents unsafe native close', async () => {
  const boom = new Error('runthrow');
  const s = setup({ runThrow: boom });
  const host = await openWorker(s);
  await assert.rejects(host.startWorker(START), (e) => e === boom);
  await assert.rejects(host.close(), (e) => e === boom);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), []);
});

test('Worker registration: activity-only participates in normal stop, termination and close', async () => {
  const s = setup();
  const host = await open(s);
  const a = await host.startWorker({ taskQueue: 'q', activities: ACT });
  await host.stopWorker();
  await a.termination;
  const stop1 = host.stopWorker();
  assert.equal(host.stopWorker(), stop1, 'idle after stop returns the same receipt');
  const b = await host.startWorker({ taskQueue: 'q', activities: ACT });
  assert.equal(s.workers.length, 2);
  assert.notEqual(a.termination, b.termination);
  const fresh = host.stopWorker();
  assert.notEqual(fresh, stop1);
  await fresh;
  await b.termination;
  await host.close();
  assert.equal(s.workers[0].shutdowns, 1);
  assert.deepEqual(s.log.filter((l) => l.startsWith('close')), ['close:client', 'close:native']);
});
