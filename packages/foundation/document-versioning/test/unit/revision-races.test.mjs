// DV-E1-03 T03 (DV-A3 races + DV-A4 uncertainty/admission/aliases). Deterministic barriers only; no sleeps.
// Two DocumentVersioning instances share one memory origin through separate views, each with its own barrier
// placed immediately before the atomic conditional insert.
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import test from 'node:test';
import { DocumentVersioning } from '../../dist/index.js';
import {
  DOC, DOC2, DOC3, DOC4, DOC5, MAX_PHYSICAL, SCHEMA_A,
  createMemoryOrigin, deltaObject, installChain, keyOf, largeBody, mdRecord, rejectsWith, settle, sha, snapshotObject,
} from '../fixtures/memory-origin.mjs';

const md = (body) => ({ kind: 'markdown', body });
const gk = (doc = DOC) => `document-versioning/v1/${doc}/genesis.bin`;
const OCT = 'application/octet-stream';

function pair() {
  const origin = createMemoryOrigin();
  const vA = origin.view('A');
  const vB = origin.view('B');
  return { origin, vA, vB, svcA: new DocumentVersioning(vA), svcB: new DocumentVersioning(vB) };
}
const opsVia = (origin, via) => origin.trace.filter((t) => t.via === via).map((t) => `${t.op} ${t.key}`);
const putsVia = (origin, via) => origin.trace.filter((t) => t.via === via && t.op === 'put');

/** Waits for n parked arrivals, failing fast (no hang) if any of the calls settles first. */
async function parked(gate, n, calls) {
  const early = Promise.race(calls.map((p) => p.then(() => 'settled', () => 'settled')));
  const first = await Promise.race([gate.arrived(n).then(() => 'parked'), early]);
  assert.equal(first, 'parked', 'a call settled before reaching the barrier');
}

// ---------------------------------------------------------------- DV-A3

for (const order of ['A then B', 'B then A']) {
  test(`race: identical genesis from two instances converges (${order})`, async () => {
    const { origin, vA, vB, svcA, svcB } = pair();
    const gA = vA.hold('put');
    const gB = vB.hold('put');
    const pA = svcA.create({ documentId: DOC, content: md('Alpha lore.') });
    const pB = svcB.create({ documentId: DOC, content: md('Alpha lore.') });
    await parked(gA, 1, [pA, pB]);
    await parked(gB, 1, [pA, pB]);
    assert.equal(origin.map.size, 0, 'nothing inserted before the barrier opens');
    const [firstGate, firstP, secondGate, secondP] = order === 'A then B' ? [gA, pA, gB, pB] : [gB, pB, gA, pA];
    firstGate.release(0);
    const first = await firstP;
    assert.equal(origin.map.size, 1);
    secondGate.release(0);
    const second = await secondP;
    const expected = mdRecord(DOC, 1, null, 'Alpha lore.').ref;
    assert.deepEqual(first, expected);
    assert.deepEqual(second, expected);
    const puts = origin.trace.filter((t) => t.op === 'put');
    const [firstVia, secondVia] = order === 'A then B' ? ['A', 'B'] : ['B', 'A'];
    assert.equal(puts.find((t) => t.via === firstVia).result, 'written'); // trace is call order, release order decides
    assert.equal(puts.find((t) => t.via === secondVia).result, 'already-exists');
    assert.equal(origin.count('get'), 2);
    assert.equal(origin.map.size, 1);
    await settle();
    origin.assertQuiescent(gA, gB);
    origin.assertNoExists();
  });

  test(`race: different genesis for one UUID, exactly one wins, loser identity-conflict (${order})`, async () => {
    const { origin, vA, vB, svcA, svcB } = pair();
    const gA = vA.hold('put');
    const gB = vB.hold('put');
    const pA = svcA.create({ documentId: DOC, content: md('Version A') });
    const pB = svcB.create({ documentId: DOC, content: md('Version B') });
    await parked(gA, 1, [pA, pB]);
    await parked(gB, 1, [pA, pB]);
    const aFirst = order === 'A then B';
    (aFirst ? gA : gB).release(0);
    await (aFirst ? pA : pB).catch(() => {});
    (aFirst ? gB : gA).release(0);
    const [winnerP, loserP, winnerBody] = aFirst ? [pA, pB, 'Version A'] : [pB, pA, 'Version B'];
    assert.deepEqual(await winnerP, mdRecord(DOC, 1, null, winnerBody).ref);
    await rejectsWith(loserP, 'identity-conflict');
    const stored = inflateSync(origin.raw(gk()).subarray(13));
    assert.deepEqual(stored, mdRecord(DOC, 1, null, winnerBody).bytes);
    assert.equal(origin.count('put'), 2);
    assert.equal(origin.count('get'), 2);
    assert.equal(origin.map.size, 1);
    await settle();
    origin.assertQuiescent(gA, gB);
  });

  test(`race: divergent child siblings both succeed at the same generation (${order})`, async () => {
    const { origin, vA, vB, svcA, svcB } = pair();
    const parent = await svcA.create({ documentId: DOC, content: md('root') });
    origin.resetTrace();
    const gA = vA.hold('put');
    const gB = vB.hold('put');
    const pA = svcA.revise({ documentId: DOC, expectedParent: parent, content: md('branch A') });
    const pB = svcB.revise({ documentId: DOC, expectedParent: parent, content: md('branch B') });
    await parked(gA, 1, [pA, pB]);
    await parked(gB, 1, [pA, pB]);
    const aFirst = order === 'A then B';
    (aFirst ? gA : gB).release(0);
    await (aFirst ? pA : pB);
    (aFirst ? gB : gA).release(0);
    const [a, b] = await Promise.all([pA, pB]);
    const root = mdRecord(DOC, 1, null, 'root').ref;
    assert.deepEqual(a, mdRecord(DOC, 2, root, 'branch A').ref);
    assert.deepEqual(b, mdRecord(DOC, 2, root, 'branch B').ref);
    assert.equal(a.generation, b.generation);
    assert.notEqual(a.revisionId, b.revisionId);
    assert.deepEqual(origin.trace.filter((t) => t.op === 'put').map((t) => t.result), ['written', 'written']);
    assert.equal(origin.map.size, 3);
    assert.equal((await svcA.read(b)).record.content.body, 'branch B');
    assert.equal((await svcB.read(a)).record.content.body, 'branch A');
    await settle();
    origin.assertQuiescent(gA, gB);
  });
}

const winners = {
  'independent snapshot': async ({ g4 }) => ({ bytes: await snapshotObject(g4), tag: 0, readbackAnchor: null }),
  'delta with a different valid snapshot anchor (gen 2)': async ({ g2, g4 }) => ({
    bytes: await deltaObject(g2, g4), tag: 1, readbackAnchor: keyOf(g2.ref),
  }),
};

for (const [label, build] of Object.entries(winners)) {
  for (const order of ['competitor first', 'service first']) {
    test(`race: preconstructed ${label} at the exact child key, ${order}`, async () => {
      const { origin, vA, vB, svcA } = pair();
      const { g1, g2, g3 } = await installChain(origin);
      const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
      const win = await build({ g2, g4 });
      const key = keyOf(g4.ref);
      origin.resetTrace();
      const gA = vA.hold('put');
      const gB = vB.hold('put');
      const service = svcA.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) });
      const competitor = vB.putIfAbsent(key, win.bytes, OCT);
      await parked(gA, 1, [service, competitor]);
      await parked(gB, 1, [service, competitor]);
      assert.equal(origin.map.has(key), false);
      const prefix = [`get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${key}`, `get ${key}`];
      if (order === 'competitor first') {
        gB.release(0);
        assert.equal(await competitor, 'written');
        gA.release(0);
        assert.deepEqual(await service, g4.ref); // no false conflict
        const proposed = putsVia(origin, 'A')[0];
        assert.equal(proposed.result, 'already-exists');
        assert.notEqual(proposed.sha, sha(win.bytes), 'proposed bytes differ from the winner');
        assert.deepEqual(origin.raw(key), win.bytes); // no overwrite
        assert.equal(origin.tag(key), win.tag);
        assert.deepEqual(opsVia(origin, 'A'), win.readbackAnchor ? [...prefix, `get ${win.readbackAnchor}`] : prefix);
        assert.equal(origin.count('get'), win.readbackAnchor ? 4 : 3);
      } else {
        gA.release(0);
        assert.deepEqual(await service, g4.ref);
        const proposed = putsVia(origin, 'A')[0];
        assert.equal(proposed.result, 'written');
        assert.notEqual(proposed.sha, sha(win.bytes), 'competing bytes differ from the proposed bytes');
        assert.equal(origin.tag(key), 1); // service itself chose a delta for the large incremental edit
        assert.deepEqual(opsVia(origin, 'A'), [...prefix, `get ${keyOf(g1.ref)}`]);
        gB.release(0);
        assert.equal(await competitor, 'already-exists');
        assert.equal(sha(origin.raw(key)), proposed.sha); // competitor never overwrote
      }
      // either way the persisted object is a valid revision that fresh readers reconstruct
      assert.deepEqual(Buffer.from((await new DocumentVersioning(origin.store).read(g4.ref)).bytes), g4.bytes);
      await settle();
      origin.assertQuiescent(gA, gB);
      origin.assertNoExists();
    });
  }
}

test('race: wrong logical bytes at the child key is corrupt and never overwritten', async () => {
  const { origin, vA, vB, svcA } = pair();
  const { g1, g3 } = await installChain(origin);
  const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
  const wrong = mdRecord(DOC, 4, g3.ref, largeBody(4)); // valid record, different logical bytes than the key's hash
  const key = keyOf(g4.ref);
  origin.resetTrace();
  const gA = vA.hold('put');
  const service = svcA.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) });
  await parked(gA, 1, [service]);
  assert.equal(await vB.putIfAbsent(key, await snapshotObject(wrong), OCT), 'written');
  gA.release(0);
  await rejectsWith(service, 'corrupt');
  assert.deepEqual(opsVia(origin, 'A'), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${key}`, `get ${key}`,
  ]);
  assert.deepEqual(origin.raw(key), await snapshotObject(wrong));
  await settle();
  origin.assertQuiescent(gA);
});

test('no global current/selection/list/delete surface on the service', () => {
  const names = Object.getOwnPropertyNames(DocumentVersioning.prototype).filter((n) => !/^(do[A-Z]|withAdmission$)/.test(n));
  assert.deepEqual(names.sort(), ['compare', 'constructor', 'create', 'read', 'revise']);
  assert.deepEqual(Object.keys(new DocumentVersioning(createMemoryOrigin().store)).sort(), ['inFlight', 'store']);
});

// ---------------------------------------------------------------- DV-A4 uncertainty

test('uncertainty: before-put unavailable leaves no object; exact retry converges; one reconstruction attempt', async () => {
  const { origin, vA, svcA } = pair();
  vA.fail('put', { key: gk(), mode: 'before', code: 'unavailable', cause: 'SECRET /var/data/path' });
  await rejectsWith(svcA.create({ documentId: DOC, content: md('Alpha lore.') }), 'unavailable');
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.equal(origin.trace[1].result, 'missing');
  assert.equal(origin.map.size, 0);
  origin.resetTrace();
  const ref = await svcA.create({ documentId: DOC, content: md('Alpha lore.') });
  assert.deepEqual(ref, mdRecord(DOC, 1, null, 'Alpha lore.').ref);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.deepEqual([...origin.map.keys()], [gk()]);
  origin.assertNoExists();
});

test('uncertainty: after-commit throw (object present) is verified by one readback and succeeds, create and delta revise', async () => {
  const { origin, vA, svcA } = pair();
  vA.fail('put', { key: gk(), mode: 'after', code: 'unavailable' });
  const ref = await svcA.create({ documentId: DOC, content: md('Alpha lore.') });
  assert.deepEqual(ref, mdRecord(DOC, 1, null, 'Alpha lore.').ref);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.equal(origin.trace[0].result, 'written+threw-after');

  const chain = pair();
  const { g1, g3 } = await installChain(chain.origin);
  const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
  chain.vA.fail('put', { key: keyOf(g4.ref), mode: 'after', code: 'unavailable' });
  chain.origin.resetTrace();
  assert.deepEqual(await chain.svcA.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) }), g4.ref);
  assert.deepEqual(chain.origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g1.ref)}`,
  ]);
});

test('uncertainty: readback missing or unavailable after an acknowledged put is unavailable, never success/no-write; retry converges', async () => {
  for (const code of ['missing', 'unavailable', 'raw']) {
    const { origin, vA, svcA } = pair();
    vA.fail('get', { key: gk(), code, cause: 'SECRET-transport' });
    await rejectsWith(svcA.create({ documentId: DOC, content: md('Alpha lore.') }), 'unavailable');
    assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]); // one reconstruction attempt only
    assert.equal(origin.trace[0].result, 'written');
    assert.ok(origin.map.has(gk()), 'the object is there even though the outcome was reported unavailable');
    origin.resetTrace();
    assert.deepEqual(await svcA.create({ documentId: DOC, content: md('Alpha lore.') }), mdRecord(DOC, 1, null, 'Alpha lore.').ref);
    assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
    assert.equal(origin.trace[0].result, 'already-exists');
  }
});

test('uncertainty: acknowledged revise write then missing or unavailable winner anchor is unavailable (one readback)', async () => {
  for (const code of ['missing', 'unavailable']) {
    const { origin, vA, svcA } = pair();
    const { g1, g3 } = await installChain(origin);
    const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
    // GET order: parent g3, parent anchor g1, readback g4, readback anchor g1 -> fault the 2nd access of g1.
    vA.fail('get', { key: keyOf(g1.ref), skip: 1, code });
    origin.resetTrace();
    await rejectsWith(svcA.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) }), 'unavailable');
    assert.deepEqual(origin.ops(), [
      `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g1.ref)}`,
    ]);
    assert.equal(origin.trace[2].result, 'written');
    assert.equal(origin.count('put'), 1);
  }
});

test('uncertainty: winner delta whose own anchor was removed is unavailable after the conditional put loses', async () => {
  const { origin, vA, svcA } = pair();
  const { g1, g2, g3 } = await installChain(origin);
  const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
  origin.put(keyOf(g4.ref), await deltaObject(g2, g4));
  origin.remove(keyOf(g2.ref)); // not needed by the parent (anchored at g1)
  origin.resetTrace();
  await rejectsWith(svcA.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) }), 'unavailable');
  assert.deepEqual(opsVia(origin, 'A'), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g2.ref)}`,
  ]);
});

test('uncertainty: malformed winner is corrupt (one readback, nothing overwritten)', async () => {
  const { origin, svcA } = pair();
  origin.put(gk(), Buffer.from('definitely not an envelope'));
  const before = origin.snapshot();
  await rejectsWith(svcA.create({ documentId: DOC, content: md('Alpha lore.') }), 'corrupt');
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.deepEqual(origin.snapshot(), before);
  // a valid envelope whose record is not a genesis for this document is corrupt too
  const o2 = pair();
  const notGenesis = mdRecord(DOC, 2, mdRecord(DOC, 1, null, 'p').ref, 'q');
  o2.origin.put(gk(), await snapshotObject(notGenesis));
  await rejectsWith(o2.svcA.create({ documentId: DOC, content: md('Alpha lore.') }), 'corrupt');
  const o3 = pair();
  const otherDoc = mdRecord(DOC2, 1, null, 'z');
  o3.origin.put(gk(), await snapshotObject(otherDoc));
  await rejectsWith(o3.svcA.create({ documentId: DOC, content: md('Alpha lore.') }), 'corrupt');
  // malformed winner at a child key
  const o4 = pair();
  const { g1, g3 } = await installChain(o4.origin);
  const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
  o4.origin.put(keyOf(g4.ref), Buffer.from('ODV1 but truncated'));
  o4.origin.resetTrace();
  await rejectsWith(o4.svcA.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) }), 'corrupt');
  assert.deepEqual(opsVia(o4.origin, 'A'), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`,
  ]);
});

test('uncertainty: lost outcome with a valid alternate representation succeeds after exactly one readback incl. its own anchor', async () => {
  const { origin, vA, svcA } = pair();
  const { g1, g2, g3 } = await installChain(origin);
  const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
  origin.put(keyOf(g4.ref), await deltaObject(g2, g4)); // someone else's valid alternate bytes
  vA.fail('put', { key: keyOf(g4.ref), mode: 'before', code: 'unavailable' }); // our write outcome is lost
  origin.resetTrace();
  assert.deepEqual(await svcA.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) }), g4.ref);
  assert.deepEqual(origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g2.ref)}`,
  ]);
  assert.equal(origin.trace[2].result, 'threw-before');
});

test('transport faults never leak: raw errors, causes and paths are sanitized to fixed codes', async () => {
  const { origin, vA, svcA } = pair();
  const ref = await svcA.create({ documentId: DOC, content: md('x') });
  vA.fail('get', { key: gk(), code: 'raw', cause: 'SECRET raw failure' });
  const e = await rejectsWith(svcA.read(ref), 'unavailable');
  assert.ok(!JSON.stringify([e.message, e.code, e.name]).includes('SECRET'));
  vA.fail('put', { key: keyOf(mdRecord(DOC, 2, ref, 'y').ref), mode: 'before', code: 'raw', cause: 'SECRET raw failure' });
  await rejectsWith(svcA.revise({ documentId: DOC, expectedParent: ref, content: md('y') }), 'unavailable');
  assert.equal(origin.count('exists'), 0);
});

// ---------------------------------------------------------------- DV-A4 aliasing

test('aliasing: create input mutated while the PUT is deferred leaves the captured original stored', async () => {
  const { origin, vA, svcA } = pair();
  const gA = vA.hold('put');
  const input = { documentId: DOC, content: { kind: 'markdown', body: 'Original' } };
  const inner = input.content;
  const p = svcA.create(input);
  await parked(gA, 1, [p]);
  inner.body = 'MUTATED';
  input.content = md('swapped');
  input.documentId = DOC2;
  gA.release(0);
  const ref = await p;
  const original = mdRecord(DOC, 1, null, 'Original');
  assert.deepEqual(ref, original.ref);
  assert.deepEqual(inflateSync(origin.raw(gk()).subarray(13)), original.bytes);
  assert.equal(origin.map.has(gk(DOC2)), false);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
});

for (const hold of ['get', 'put']) {
  test(`aliasing: revise input, ref wrapper and nested JSON mutated while the ${hold.toUpperCase()} is deferred`, async () => {
    const { origin, vA, svcA } = pair();
    const parent = await svcA.create({ documentId: DOC, content: { kind: 'json', schemaId: SCHEMA_A, data: { a: 1 } } });
    const stable = { ...parent };
    origin.resetTrace();
    const g = vA.hold(hold);
    const expectedParent = { ...parent };
    const data = { a: 2, nested: { list: [1, 2] } };
    const input = { documentId: DOC, expectedParent, content: { kind: 'json', schemaId: SCHEMA_A, data } };
    const p = svcA.revise(input);
    await parked(g, 1, [p]);
    data.a = 99;
    data.nested.list.push(3);
    data.extra = true;
    expectedParent.revisionId = sha('mutated parent');
    expectedParent.generation = 7;
    input.documentId = DOC2;
    input.content = md('swapped');
    g.releaseAll();
    const child = await p;
    const text = '{"a":2,"nested":{"list":[1,2]}}';
    const hand = `{"content":{"data":${text},"kind":"json","schemaId":"${SCHEMA_A}"},"documentId":"${DOC}","format":"offscreen.document-revision.v1","generation":2,"parent":{"documentId":"${DOC}","generation":1,"revisionId":"${stable.revisionId}"}}`;
    assert.deepEqual(child, { documentId: DOC, revisionId: sha(Buffer.from(hand, 'utf8')), generation: 2 });
    const stored = origin.raw(keyOf(child));
    const logical = stored[4] === 0 ? inflateSync(stored.subarray(13)) : null;
    if (logical) assert.equal(logical.toString('utf8'), hand);
    assert.equal(Buffer.from((await svcA.read(child)).bytes).toString('utf8'), hand);
    assert.equal(origin.count('put'), 1);
  });
}

test('aliasing: mutating returned bytes, nested record, compare content and returned refs never changes later reads', async () => {
  const { origin, svcA } = pair();
  const data = { a: 1, nested: { list: [1, 2] } };
  const ref = await svcA.create({ documentId: DOC, content: { kind: 'json', schemaId: SCHEMA_A, data } });
  const second = await svcA.revise({ documentId: DOC, expectedParent: ref, content: { kind: 'json', schemaId: SCHEMA_A, data: { a: 2 } } });
  const baseline = await svcA.read(second);
  const baselineBytes = Buffer.from(baseline.bytes);
  const out = await svcA.read(second);
  out.bytes.fill(0);
  out.record.content.data.a = 'X';
  out.record.parent.revisionId = 'tampered';
  out.record.generation = 0;
  const cmp = await svcA.compare(ref, second);
  cmp.left.data.nested.list.push(9);
  cmp.right.data.a = 'Y';
  ref.revisionId = 'tampered';
  second.generation = 0;
  data.nested.list.push(3); // caller's own original object, mutated after the call returned
  const again = await svcA.read({ documentId: DOC, revisionId: baseline.record.parent ? sha(baselineBytes) : '', generation: 2 });
  assert.deepEqual(Buffer.from(again.bytes), baselineBytes);
  assert.deepEqual(again.record, baseline.record);
  const cmp2 = await svcA.compare(baseline.record.parent, { documentId: DOC, revisionId: sha(baselineBytes), generation: 2 });
  assert.deepEqual(cmp2.left, { kind: 'json', schemaId: SCHEMA_A, data: { a: 1, nested: { list: [1, 2] } } });
  assert.deepEqual(cmp2.right, { kind: 'json', schemaId: SCHEMA_A, data: { a: 2 } });
  assert.equal(origin.count('put'), 2);
});

// ---------------------------------------------------------------- DV-A4 admission

function sentinel() {
  const counts = { trap: 0, getter: 0 };
  const traps = {};
  for (const n of ['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'set', 'defineProperty', 'deleteProperty', 'isExtensible', 'preventExtensions', 'setPrototypeOf']) {
    traps[n] = (...a) => {
      counts.trap += 1;
      return Reflect[n](...a);
    };
  }
  const proxy = new Proxy({ documentId: DOC, content: md('x') }, traps);
  const accessor = {};
  for (const k of ['documentId', 'content', 'expectedParent', 'revisionId', 'generation']) {
    Object.defineProperty(accessor, k, { enumerable: true, get: () => { counts.getter += 1; return undefined; } });
  }
  return { proxy, accessor, counts };
}

async function assertBusyWithoutTouching(origin, svc, s, gets, puts) {
  await rejectsWith(svc.create(s.proxy), 'busy');
  await rejectsWith(svc.create(s.accessor), 'busy');
  await rejectsWith(svc.revise(s.proxy), 'busy');
  await rejectsWith(svc.revise(s.accessor), 'busy');
  await rejectsWith(svc.read(s.proxy), 'busy');
  await rejectsWith(svc.read(s.accessor), 'busy');
  await rejectsWith(svc.compare(s.proxy, s.accessor), 'busy');
  assert.deepEqual(s.counts, { trap: 0, getter: 0 }, 'busy must reject before any input is touched');
  assert.equal(origin.count('get'), gets);
  assert.equal(origin.count('put'), puts);
}

test('admission: four held reads, fifth busy before capture or I/O; permits exact across success and error rounds', async () => {
  const { origin, vA, svcA } = pair();
  const ref = await svcA.create({ documentId: DOC, content: md('Alpha lore.') });
  const missing = mdRecord(DOC, 2, ref, 'not stored').ref;
  const s = sentinel();
  for (const [round, target, outcome] of [[1, ref, 'ok'], [2, missing, 'missing'], [3, ref, 'ok'], [4, missing, 'missing']]) {
    origin.resetTrace();
    const g = vA.hold('get');
    const calls = [0, 1, 2, 3].map(() => svcA.read(target));
    await parked(g, 4, calls);
    assert.equal(origin.count('get'), 4, `round ${round}`);
    await assertBusyWithoutTouching(origin, svcA, s, 4, 0);
    g.releaseAll();
    const settled = await Promise.allSettled(calls);
    assert.deepEqual(settled.map((r) => r.status), Array(4).fill(outcome === 'ok' ? 'fulfilled' : 'rejected'));
    for (const r of settled) if (r.status === 'rejected') assert.equal(r.reason.code, 'missing');
    await settle();
    origin.assertQuiescent(g);
  }
  // control: with permits free again the same sentinels are refused by capture (invalid-input), not busy
  await rejectsWith(svcA.create(s.proxy), 'invalid-input');
  await rejectsWith(svcA.read(s.accessor), 'invalid-input');
  assert.deepEqual(s.counts, { trap: 0, getter: 0 });
});

test('admission: permit is held until the transport resolves; one release frees exactly one slot', async () => {
  const { origin, vA, svcA } = pair();
  const ref = await svcA.create({ documentId: DOC, content: md('Alpha lore.') });
  origin.resetTrace();
  const g = vA.hold('get');
  const calls = [0, 1, 2, 3].map(() => svcA.read(ref));
  await parked(g, 4, calls);
  await settle(); // nothing may release early while the GETs are unresolved
  await rejectsWith(svcA.read(ref), 'busy');
  g.release(0);
  await calls[0];
  const fifth = svcA.read(ref); // exactly one slot freed
  await parked(g, 5, [fifth]);
  await rejectsWith(svcA.read(ref), 'busy'); // not two
  g.releaseAll();
  await Promise.all([...calls, fifth]);
  const again = [0, 1, 2, 3].map(() => svcA.read(ref)); // all four slots free again, none leaked
  await Promise.all(again);
  await settle();
  origin.assertQuiescent(g);
});

test('admission: four held PUTs, fifth busy before capture; released after success and after error', async () => {
  const { origin, vA, svcA } = pair();
  const s = sentinel();
  for (const round of [1, 2]) {
    const docs = [DOC, DOC2, DOC3, DOC4]; // round 2: all genesis exist -> already-exists
    origin.resetTrace();
    const g = vA.hold('put');
    const calls = docs.map((d) => svcA.create({ documentId: d, content: md(`body ${d}`) }));
    await parked(g, 4, calls);
    await assertBusyWithoutTouching(origin, svcA, s, 0, 4);
    g.releaseAll();
    await Promise.all(calls);
    await settle();
  }
  // error round: puts fail before write -> unavailable after readback; permits must still return
  origin.resetTrace();
  const g = vA.hold('put');
  for (const d of [DOC5, DOC5, DOC5, DOC5]) vA.fail('put', { key: gk(d), mode: 'before', code: 'unavailable' });
  const calls = [0, 1, 2, 3].map(() => svcA.create({ documentId: DOC5, content: md('five') }));
  await parked(g, 4, calls);
  await assertBusyWithoutTouching(origin, svcA, s, 0, 4);
  g.releaseAll();
  const settled = await Promise.allSettled(calls);
  assert.ok(settled.every((r) => r.status === 'rejected' && r.reason.code === 'unavailable'));
  const fresh4 = [DOC, DOC2, DOC3, DOC4].map((d) => svcA.read(mdRecord(d, 1, null, `body ${d}`).ref));
  await Promise.all(fresh4);
  assert.equal(origin.map.has(gk(DOC5)), false);
  await settle();
  origin.assertQuiescent(g);
});

test('admission: compare internal reads take no extra permit, even as the 4th concurrent call', async () => {
  const { origin, vA, svcA } = pair();
  const a = await svcA.create({ documentId: DOC, content: md('Alpha lore.') });
  const b = await svcA.revise({ documentId: DOC, expectedParent: a, content: md('Beta lore.') });
  const other = await svcA.create({ documentId: DOC2, content: md('other') });
  origin.resetTrace();
  const gOther = vA.hold('get', (k) => k === gk(DOC2));
  const gSecond = vA.hold('get', (k) => k === keyOf(b));
  const reads = [0, 1, 2].map(() => svcA.read(other));
  const cmp = svcA.compare(a, b); // 4th permit: first internal read passes, second parks on the barrier
  await parked(gOther, 3, [...reads, cmp]);
  await parked(gSecond, 1, [...reads, cmp]);
  assert.equal(origin.count('get'), 5); // three reads + compare's two internal reads
  await rejectsWith(svcA.read(a), 'busy'); // still exactly four permits in use
  gOther.releaseAll();
  gSecond.releaseAll();
  const result = await cmp;
  await Promise.all(reads);
  assert.equal(result.sameRevision, false);
  assert.deepEqual(result.left, md('Alpha lore.'));
  assert.deepEqual(result.right, md('Beta lore.'));
  assert.deepEqual(origin.ops().filter((o) => !o.includes(DOC2)), [`get ${gk()}`, `get ${keyOf(b)}`]);
  await settle();
  origin.assertQuiescent(gOther, gSecond);
  origin.assertNoExists();
});

test('traced bounds: every GET uses the physical cap and every PUT the octet-stream type across the race suite shape', async () => {
  const { origin, svcA } = pair();
  const ref = await svcA.create({ documentId: DOC, content: md('x') });
  await svcA.revise({ documentId: DOC, expectedParent: ref, content: md('y') });
  for (const t of origin.trace) {
    if (t.op === 'get') assert.equal(t.maxBytes, MAX_PHYSICAL);
    else assert.equal(t.contentType, OCT);
  }
});
