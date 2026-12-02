import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client, Connection } from '@temporalio/client';
import { createClientConnection, namespaceRefusal } from '../../dist/client.js';

const OPTS = { address: 'localhost:7233', namespace: 'ns-a', connectTimeout: 1000 };

// Wraps the real lazy Connection (no I/O at creation) and instruments only
// ensureConnected/close on that instance. No native success is faked.
function harness({ ensure, close } = {}) {
  const counts = { lazy: 0, ensure: 0, close: 0 };
  const realLazy = Connection.lazy;
  Connection.lazy = (o) => {
    counts.lazy += 1;
    const c = realLazy.call(Connection, o);
    c.ensureConnected = async () => {
      counts.ensure += 1;
      if (ensure) await ensure();
    };
    c.close = async () => {
      counts.close += 1;
      if (close) await close();
    };
    return c;
  };
  return { counts, restore: () => { Connection.lazy = realLazy; } };
}

async function withHarness(over, fn) {
  const h = harness(over);
  try {
    return await fn(h.counts);
  } finally {
    h.restore();
  }
}

test('creation is lazy: no ensureConnected, no close', () =>
  withHarness({}, async (c) => {
    createClientConnection(OPTS);
    assert.deepEqual(c, { lazy: 1, ensure: 0, close: 0 });
  }));

test('connect runs one ensureConnected and yields one Client, shared', () =>
  withHarness({}, async (c) => {
    const o = createClientConnection(OPTS);
    const [a, b] = await Promise.all([o.connect(), o.connect()]);
    assert.equal(a, b);
    assert.ok(a instanceof Client);
    assert.equal(c.ensure, 1);
    assert.equal(await o.connect(), a);
    assert.equal(c.ensure, 1);
  }));

test('connect rejection retains owner; close still once', () =>
  withHarness({ ensure: async () => { throw new Error('boom'); } }, async (c) => {
    const o = createClientConnection(OPTS);
    await assert.rejects(o.connect(), /boom/);
    assert.equal(c.close, 0);
    await o.close();
    await o.close();
    assert.equal(c.close, 1);
  }));

test('repeated close coalesces to one native close', () =>
  withHarness({}, async (c) => {
    const o = createClientConnection(OPTS);
    const p1 = o.close();
    const p2 = o.close();
    assert.equal(p1, p2);
    await Promise.all([p1, p2]);
    await o.close();
    assert.equal(c.close, 1);
  }));

test('connect after close refuses without ensureConnected', () =>
  withHarness({}, async (c) => {
    const o = createClientConnection(OPTS);
    await o.close();
    await assert.rejects(o.connect(), /closed/);
    assert.equal(c.ensure, 0);
    assert.equal(c.close, 1);
  }));

test('close failure is propagated and not retried', () =>
  withHarness({ close: async () => { throw new Error('close-fail'); } }, async (c) => {
    const o = createClientConnection(OPTS);
    await assert.rejects(o.close(), /close-fail/);
    await assert.rejects(o.close(), /close-fail/);
    assert.equal(c.close, 1);
  }));

test('invalid options are refused before any native creation', () =>
  withHarness({}, async (c) => {
    assert.throws(() => createClientConnection({ ...OPTS, namespace: ' ' }), /namespace/);
    assert.throws(() => createClientConnection({ ...OPTS, connectTimeout: 0 }), /connectTimeout/);
    assert.equal(c.lazy, 0);
  }));

test('namespaceRefusal admits only exact name, id and REGISTERED', () => {
  const exp = { namespace: 'ns-a', namespaceId: 'id-1' };
  const r = (info) => namespaceRefusal({ namespaceInfo: info }, exp);
  assert.equal(r({ name: 'ns-a', id: 'id-1', state: 1 }), null);
  assert.equal(r({ name: 'ns-a', id: 'id-1', state: 'NAMESPACE_STATE_REGISTERED' }), null);
  assert.equal(r({ name: 'ns-b', id: 'id-1', state: 1 }), 'namespace-mismatch');
  assert.equal(r({ name: 'ns-a', id: 'id-2', state: 1 }), 'namespace-mismatch');
  assert.equal(r({ name: 'ns-a', id: 'id-1', state: 2 }), 'namespace-state');
  assert.equal(r({ name: 'ns-a', id: 'id-1' }), 'namespace-state');
  assert.equal(namespaceRefusal({}, exp), 'namespace-unreadable');
  assert.equal(namespaceRefusal(null, exp), 'namespace-unreadable');
});
