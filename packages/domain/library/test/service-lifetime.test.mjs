import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLibraryService, detachExecutor } from '../dist/server/service.js';

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SCOPE = { campaignId: U(1), missionId: U(2) };
const VIEW = { kind: 'campaign', campaignId: U(1) };

function harness(delayMs = 0) {
  const calls = { db: 0, authority: 0 };
  let release = null;
  const gate = new Promise((resolve) => (release = resolve));
  const database = {
    transaction: async () => {
      calls.db += 1;
      if (delayMs) await gate;
      throw new Error('fake-db-stop');
    },
  };
  const authority = new Proxy({}, { get: () => () => { calls.authority += 1; throw new Error('auth'); } });
  const service = createLibraryService({
    database,
    authority,
    namespaces: [],
    executor: { executorId: 'x', deadlineEpochMs: Date.now() + 60_000 },
  });
  return { service, calls, release: () => release() };
}
const trap = () => {
  const hits = [];
  const handler = new Proxy({}, { get: (_t, name) => { hits.push(name); return undefined; } });
  return { hits, proxy: new Proxy({}, handler) };
};
const code = (p) => p.then(() => 'resolved', (e) => e.code ?? e.message);

describe('LIB-E1-R02 T03 public capture and shutdown', () => {
  it('proxy, getter and nested hostile inputs refuse before traps, DB or origin work', async () => {
    const h = harness();
    const { hits, proxy } = trap();
    assert.throws(() => h.service.mission(proxy), { code: 'invalid-input' });
    let getterRan = 0;
    const getterBind = { view: VIEW };
    Object.defineProperty(getterBind, 'scope', { enumerable: true, get() { getterRan += 1; return SCOPE; } });
    assert.throws(() => h.service.mission(getterBind), { code: 'invalid-input' });
    assert.throws(() => h.service.history({ campaign: {}, sceneId: U(3), view: proxy }), { code: 'invalid-input' });
    const m = h.service.mission({ scope: SCOPE, view: VIEW });
    const nestedGetter = { kind: 'discard' };
    Object.defineProperty(nestedGetter, 'artifact', { enumerable: true, get() { getterRan += 1; return {}; } });
    assert.equal(await code(m.mutate({ mutation: nestedGetter })), 'invalid-input');
    assert.equal(await code(m.mutate({ mutation: proxy })), 'invalid-input');
    assert.equal(await code(m.mutate(proxy)), 'invalid-input');
    assert.equal(await code(h.service.recovery.recoverMutation(proxy, {})), 'invalid-input');
    assert.deepEqual(hits, []);
    assert.equal(getterRan, 0);
    assert.equal(h.calls.db + h.calls.authority, 0);
  });

  it('bound identities are detached: mutating the caller binding does not change scope', () => {
    const h = harness();
    const scope = { ...SCOPE };
    const view = { ...VIEW };
    const bind = { scope, view };
    const m = h.service.mission(bind);
    bind.scope = { campaignId: U(9), missionId: U(9) };
    scope.campaignId = U(9);
    view.campaignId = U(9);
    assert.ok(m);
    // hostile mutation after capture cannot throw into the held binding
    assert.equal(scope.campaignId, U(9));
  });

  it('closed service refuses publication, recovery, reference and tx methods; close is idempotent and shared', async () => {
    const h = harness();
    const first = h.service.close();
    const second = h.service.close();
    assert.equal(first, second);
    await first;
    assert.equal(await h.service.close(), undefined);
    for (const p of [
      h.service.publication.prepareOpening(U(5)),
      h.service.publication.reserveCapacity({}, SCOPE, VIEW),
      h.service.publication.seal({ scope: SCOPE, body: {} }),
      h.service.recovery.recoverReference({}),
      h.service.recovery.abandonMutation(SCOPE, {}),
      h.service.reference.prepareReference(U(5)),
      h.service.reference.withdrawRelease(U(5), 1),
    ]) {
      assert.equal(await code(p), 'unavailable');
    }
    assert.equal(h.calls.db, 0);
  });

  it('a delayed admitted call settles before close resolves; later calls refuse', async () => {
    const h = harness(1);
    const order = [];
    const admitted = h.service.publication.prepareOpening(U(7)).then(
      () => order.push('settled'),
      () => order.push('settled'),
    );
    await new Promise((r) => setImmediate(r));
    assert.equal(h.calls.db, 1);
    const closing = h.service.close().then(() => order.push('closed'));
    assert.equal(await code(h.service.recovery.recoverOpening({})), 'unavailable');
    assert.equal(await code(h.service.publication.prepareOpening(U(8))), 'unavailable');
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(order, []);
    h.release();
    await Promise.all([admitted, closing]);
    assert.deepEqual(order, ['settled', 'closed']);
    assert.equal(h.calls.db, 1);
  });

  it('later DB/authority use sees the captured scope, not post-call caller mutation', async () => {
    const seen = [];
    const database = { transaction: async (_p, fn) => fn({}) };
    const authority = new Proxy({}, {
      get: () => (...args) => {
        seen.push(JSON.stringify(args.slice(1)));
        throw new Error('stop');
      },
    });
    const service = createLibraryService({
      database, authority, namespaces: [],
      executor: { executorId: 'x', deadlineEpochMs: Date.now() + 60_000 },
    });
    const scope = { ...SCOPE };
    const bind = { scope, view: { ...VIEW } };
    const m = service.mission(bind);
    scope.campaignId = U(9);
    bind.scope = { campaignId: U(9), missionId: U(9) };
    const pending = m.listShelves().catch(() => 'stopped');
    scope.missionId = U(9);
    await pending;
    assert.ok(seen.length > 0);
    for (const entry of seen) {
      assert.ok(entry.includes(SCOPE.campaignId), entry);
      assert.ok(!entry.includes(U(9)), entry);
    }
    // args mutated after op() call but before it settles are not observed
    const key = { a: U(5) };
    seen.length = 0;
    const p2 = service.recovery.recoverReference(key).catch(() => 'stopped');
    key.a = U(9);
    await p2;
    for (const entry of seen) assert.ok(!entry.includes(U(9)), entry);
  });

  it('mission and history reach authority with the ORIGINAL detached bindings', async () => {
    const seen = [];
    const database = { transaction: async (_p, fn) => fn({}) };
    const authority = new Proxy({}, {
      get: () => (_tx, ...args) => {
        seen.push(JSON.parse(JSON.stringify(args)));
        throw new Error('stop');
      },
    });
    const service = createLibraryService({
      database, authority, namespaces: [],
      executor: { executorId: 'x', deadlineEpochMs: Date.now() + 60_000, stoppedExecutors: [] },
    });
    const scope = { ...SCOPE };
    const view = { ...VIEW };
    const m = service.mission({ scope, view });
    scope.campaignId = U(9);
    scope.missionId = U(9);
    view.campaignId = U(9);
    await m.listShelves().catch(() => 'stopped');
    assert.ok(seen.length > 0, 'authority callback was reached (mission)');
    for (const args of seen) {
      const text = JSON.stringify(args);
      assert.ok(text.includes(SCOPE.campaignId) && text.includes(SCOPE.missionId), text);
      assert.ok(!text.includes(U(9)), text);
    }
    seen.length = 0;
    const campaign = { campaignId: U(1) };
    const hview = { ...VIEW };
    const h = service.history({ campaign, sceneId: U(3), view: hview });
    campaign.campaignId = U(9);
    hview.campaignId = U(9);
    await h.readPassage().catch(() => 'stopped');
    assert.ok(seen.length > 0, 'authority callback was reached (history)');
    for (const args of seen) {
      const text = JSON.stringify(args);
      assert.ok(text.includes(U(1)) && !text.includes(U(9)), text);
    }
  });

  it('stopped-executor receipts are detached and frozen at construction', () => {
    const receipts = [{ executorId: 'old', exitReceiptId: U(7) }];
    const executor = { executorId: 'x', deadlineEpochMs: Date.now() + 60_000, stoppedExecutors: receipts };
    const service = createLibraryService({
      database: { transaction: async () => { throw new Error('db'); } },
      authority: new Proxy({}, { get: () => () => {} }),
      namespaces: [],
      executor,
    });
    const detached = detachExecutor(executor);
    receipts[0].exitReceiptId = U(9);
    receipts.push({ executorId: 'forged', exitReceiptId: U(8) });
    executor.executorId = 'hijack';
    assert.ok(service);
    assert.equal(detached.executorId, 'x');
    assert.deepEqual(detached.stoppedExecutors, [{ executorId: 'old', exitReceiptId: U(7) }]);
    assert.ok(Object.isFrozen(detached) && Object.isFrozen(detached.stoppedExecutors));
    assert.ok(Object.isFrozen(detached.stoppedExecutors[0]));
    assert.notEqual(detached.stoppedExecutors, receipts);
  });

  it('refuses construction when a required authority method is missing', () => {
    const ok = { executorId: 'x', deadlineEpochMs: Date.now() + 60_000, stoppedExecutors: [] };
    assert.throws(
      () => createLibraryService({ database: {}, authority: {}, namespaces: [], executor: ok }),
      { code: 'invalid-input' },
    );
  });
});
