// DOC-D01-01 T04 (races, uncertainty, aliasing, admission). Deterministic barriers only; no sleeps.
// Two TextVersioning instances share one memory origin through separate views, each with its own barrier
// placed immediately before the atomic conditional insert.
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import test from 'node:test';
import { TextVersioning } from '../../dist/index.js';
import {
  DOC, DOC2, DOC3, DOC4, DOC5, MAX_PHYSICAL,
  createMemoryOrigin, deltaObject, installChain, keyOf, largeBody, record, rejectsWith, settle, sha, snapshotObject,
} from '../fixtures/memory-origin.mjs';

const gk = (doc = DOC) => `text-versioning/v2/${doc}/genesis.bin`;
const OCT = 'application/octet-stream';

function pair() {
  const origin = createMemoryOrigin();
  const vA = origin.view('A');
  const vB = origin.view('B');
  return { origin, vA, vB, svcA: new TextVersioning(vA), svcB: new TextVersioning(vB) };
}
const opsVia = (origin, via) => origin.trace.filter((t) => t.via === via).map((t) => `${t.op} ${t.key}`);
const putsVia = (origin, via) => origin.trace.filter((t) => t.via === via && t.op === 'put');

/** Waits for n parked arrivals, failing fast (no hang) if any of the calls settles first. */
async function parked(gate, n, calls) {
  const early = Promise.race(calls.map((p) => p.then(() => 'settled', () => 'settled')));
  const first = await Promise.race([gate.arrived(n).then(() => 'parked'), early]);
  assert.equal(first, 'parked', 'a call settled before reaching the barrier');
}

// ---------------------------------------------------------------- races

for (const order of ['A then B', 'B then A']) {
  test(`race: identical genesis from two instances converges (${order})`, async () => {
    const { origin, vA, vB, svcA, svcB } = pair();
    const gA = vA.hold('put');
    const gB = vB.hold('put');
    const pA = svcA.create(DOC, 'Alpha lore.');
    const pB = svcB.create(DOC, 'Alpha lore.');
    await parked(gA, 1, [pA, pB]);
    await parked(gB, 1, [pA, pB]);
    assert.equal(origin.map.size, 0, 'nothing inserted before the barrier opens');
    const [firstGate, firstP, secondGate, secondP] = order === 'A then B' ? [gA, pA, gB, pB] : [gB, pB, gA, pA];
    firstGate.release(0);
    const first = await firstP;
    assert.equal(origin.map.size, 1);
    secondGate.release(0);
    const second = await secondP;
    const expected = record(DOC, 1, null, 'Alpha lore.').ref;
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
    origin.assertTwoOpsOnly();
  });

  test(`race: different genesis for one text ID, exactly one wins, loser identity-conflict (${order})`, async () => {
    const { origin, vA, vB, svcA, svcB } = pair();
    const gA = vA.hold('put');
    const gB = vB.hold('put');
    const pA = svcA.create(DOC, 'Version A');
    const pB = svcB.create(DOC, 'Version B');
    await parked(gA, 1, [pA, pB]);
    await parked(gB, 1, [pA, pB]);
    const aFirst = order === 'A then B';
    (aFirst ? gA : gB).release(0);
    await (aFirst ? pA : pB).catch(() => {});
    (aFirst ? gB : gA).release(0);
    const [winnerP, loserP, winnerText] = aFirst ? [pA, pB, 'Version A'] : [pB, pA, 'Version B'];
    assert.deepEqual(await winnerP, record(DOC, 1, null, winnerText).ref);
    await rejectsWith(loserP, 'identity-conflict');
    const stored = inflateSync(origin.raw(gk()).subarray(13));
    assert.deepEqual(stored, record(DOC, 1, null, winnerText).bytes);
    assert.equal(origin.count('put'), 2);
    assert.equal(origin.count('get'), 2);
    assert.equal(origin.map.size, 1);
    await settle();
    origin.assertQuiescent(gA, gB);
  });

  test(`race: divergent child siblings both succeed at the same generation (${order})`, async () => {
    const { origin, vA, vB, svcA, svcB } = pair();
    const parent = await svcA.create(DOC, 'root');
    origin.resetTrace();
    const gA = vA.hold('put');
    const gB = vB.hold('put');
    const pA = svcA.revise(parent, 'branch A');
    const pB = svcB.revise(parent, 'branch B');
    await parked(gA, 1, [pA, pB]);
    await parked(gB, 1, [pA, pB]);
    const aFirst = order === 'A then B';
    (aFirst ? gA : gB).release(0);
    await (aFirst ? pA : pB);
    (aFirst ? gB : gA).release(0);
    const [a, b] = await Promise.all([pA, pB]);
    const root = record(DOC, 1, null, 'root').ref;
    assert.deepEqual(a, record(DOC, 2, root, 'branch A').ref);
    assert.deepEqual(b, record(DOC, 2, root, 'branch B').ref);
    assert.equal(a.generation, b.generation);
    assert.notEqual(a.revisionId, b.revisionId);
    assert.deepEqual(origin.trace.filter((t) => t.op === 'put').map((t) => t.result), ['written', 'written']);
    assert.equal(origin.map.size, 3);
    assert.equal((await svcA.read(b)).text, 'branch B');
    assert.equal((await svcB.read(a)).text, 'branch A');
    await settle();
    origin.assertQuiescent(gA, gB);
  });

  test(`race: identical revise from two instances converges to one object (${order})`, async () => {
    const { origin, vA, vB, svcA, svcB } = pair();
    const parent = await svcA.create(DOC, 'root');
    origin.resetTrace();
    const gA = vA.hold('put');
    const gB = vB.hold('put');
    const pA = svcA.revise(parent, 'same child');
    const pB = svcB.revise(parent, 'same child');
    await parked(gA, 1, [pA, pB]);
    await parked(gB, 1, [pA, pB]);
    const aFirst = order === 'A then B';
    (aFirst ? gA : gB).release(0);
    await (aFirst ? pA : pB);
    (aFirst ? gB : gA).release(0);
    const [a, b] = await Promise.all([pA, pB]);
    assert.deepEqual(a, b);
    assert.deepEqual(a, record(DOC, 2, parent, 'same child').ref);
    assert.deepEqual(origin.trace.filter((t) => t.op === 'put').map((t) => t.result).sort(), ['already-exists', 'written']);
    assert.equal(origin.map.size, 2);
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
      const g4 = record(DOC, 4, g3.ref, largeBody(3));
      const win = await build({ g2, g4 });
      const key = keyOf(g4.ref);
      origin.resetTrace();
      const gA = vA.hold('put');
      const gB = vB.hold('put');
      const service = svcA.revise(g3.ref, largeBody(3));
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
      assert.equal((await new TextVersioning(origin.store).read(g4.ref)).text, g4.text);
      await settle();
      origin.assertQuiescent(gA, gB);
      origin.assertTwoOpsOnly();
    });
  }
}

test('race: wrong logical bytes at the child key is corrupt and never overwritten', async () => {
  const { origin, vA, vB, svcA } = pair();
  const { g1, g3 } = await installChain(origin);
  const g4 = record(DOC, 4, g3.ref, largeBody(3));
  const wrong = record(DOC, 4, g3.ref, largeBody(4)); // valid record, different logical bytes than the key's hash
  const key = keyOf(g4.ref);
  origin.resetTrace();
  const gA = vA.hold('put');
  const service = svcA.revise(g3.ref, largeBody(3));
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

test('race: a corrupt genesis winner stays corrupt for the loser, never identity-conflict', async () => {
  const { origin, vA, vB, svcA } = pair();
  const gA = vA.hold('put');
  const p = svcA.create(DOC, 'Alpha lore.');
  await parked(gA, 1, [p]);
  assert.equal(await vB.putIfAbsent(gk(), Buffer.from('garbage winner'), OCT), 'written');
  gA.release(0);
  await rejectsWith(p, 'corrupt');
  assert.deepEqual(origin.raw(gk()), Buffer.from('garbage winner'));
  await settle();
  origin.assertQuiescent(gA);
});

test('the service surface is exactly create, revise and read; no compare, head, list or delete', () => {
  const names = Object.getOwnPropertyNames(TextVersioning.prototype).filter((n) => !/^(do[A-Z]|withAdmission$)/.test(n));
  assert.deepEqual(names.sort(), ['constructor', 'create', 'read', 'revise']);
  assert.deepEqual(Object.keys(new TextVersioning(createMemoryOrigin().store)).sort(), ['inFlight', 'store']);
});

// ---------------------------------------------------------------- uncertainty

test('uncertainty: before-put unavailable leaves no object; exact retry converges; one reconstruction attempt', async () => {
  const { origin, vA, svcA } = pair();
  vA.fail('put', { key: gk(), mode: 'before', code: 'unavailable', cause: 'SECRET /var/data/path' });
  await rejectsWith(svcA.create(DOC, 'Alpha lore.'), 'unavailable');
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.equal(origin.trace[1].result, 'missing');
  assert.equal(origin.map.size, 0);
  origin.resetTrace();
  const ref = await svcA.create(DOC, 'Alpha lore.');
  assert.deepEqual(ref, record(DOC, 1, null, 'Alpha lore.').ref);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.deepEqual([...origin.map.keys()], [gk()]);
  origin.assertTwoOpsOnly();
});

test('uncertainty: before-put unavailable on a revise: unavailable, then an exact retry converges', async () => {
  const { origin, vA, svcA } = pair();
  const parent = await svcA.create(DOC, 'root');
  const child = record(DOC, 2, parent, 'child');
  vA.fail('put', { key: keyOf(child.ref), mode: 'before', code: 'unavailable' });
  origin.resetTrace();
  await rejectsWith(svcA.revise(parent, 'child'), 'unavailable');
  assert.deepEqual(origin.ops(), [`get ${gk()}`, `put ${keyOf(child.ref)}`, `get ${keyOf(child.ref)}`]);
  assert.equal(origin.map.has(keyOf(child.ref)), false);
  assert.deepEqual(await svcA.revise(parent, 'child'), child.ref);
  assert.equal(origin.map.has(keyOf(child.ref)), true);
});

test('uncertainty: after-commit throw (object present) is verified by one readback and succeeds, create and delta revise', async () => {
  const { origin, vA, svcA } = pair();
  vA.fail('put', { key: gk(), mode: 'after', code: 'unavailable' });
  const ref = await svcA.create(DOC, 'Alpha lore.');
  assert.deepEqual(ref, record(DOC, 1, null, 'Alpha lore.').ref);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.equal(origin.trace[0].result, 'written+threw-after');

  const chain = pair();
  const { g1, g3 } = await installChain(chain.origin);
  const g4 = record(DOC, 4, g3.ref, largeBody(3));
  chain.vA.fail('put', { key: keyOf(g4.ref), mode: 'after', code: 'unavailable' });
  chain.origin.resetTrace();
  assert.deepEqual(await chain.svcA.revise(g3.ref, largeBody(3)), g4.ref);
  assert.deepEqual(chain.origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g1.ref)}`,
  ]);
});

test('uncertainty: readback missing or unavailable after an acknowledged put is unavailable, never success/no-write; retry converges', async () => {
  for (const code of ['missing', 'unavailable', 'raw']) {
    const { origin, vA, svcA } = pair();
    vA.fail('get', { key: gk(), code, cause: 'SECRET-transport' });
    await rejectsWith(svcA.create(DOC, 'Alpha lore.'), 'unavailable');
    assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]); // one reconstruction attempt only
    assert.equal(origin.trace[0].result, 'written');
    assert.ok(origin.map.has(gk()), 'the object is there even though the outcome was reported unavailable');
    origin.resetTrace();
    assert.deepEqual(await svcA.create(DOC, 'Alpha lore.'), record(DOC, 1, null, 'Alpha lore.').ref);
    assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
    assert.equal(origin.trace[0].result, 'already-exists');
  }
});

test('uncertainty: acknowledged revise write then missing or unavailable winner anchor is unavailable (one readback)', async () => {
  for (const code of ['missing', 'unavailable']) {
    const { origin, vA, svcA } = pair();
    const { g1, g3 } = await installChain(origin);
    const g4 = record(DOC, 4, g3.ref, largeBody(3));
    // GET order: parent g3, parent anchor g1, readback g4, readback anchor g1 -> fault the 2nd access of g1.
    vA.fail('get', { key: keyOf(g1.ref), skip: 1, code });
    origin.resetTrace();
    await rejectsWith(svcA.revise(g3.ref, largeBody(3)), 'unavailable');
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
  const g4 = record(DOC, 4, g3.ref, largeBody(3));
  origin.put(keyOf(g4.ref), await deltaObject(g2, g4));
  origin.remove(keyOf(g2.ref)); // not needed by the parent (anchored at g1)
  origin.resetTrace();
  await rejectsWith(svcA.revise(g3.ref, largeBody(3)), 'unavailable');
  assert.deepEqual(opsVia(origin, 'A'), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g2.ref)}`,
  ]);
});

test('uncertainty: malformed winner is corrupt (one readback, nothing overwritten)', async () => {
  const { origin, svcA } = pair();
  origin.put(gk(), Buffer.from('definitely not an envelope'));
  const before = origin.snapshot();
  await rejectsWith(svcA.create(DOC, 'Alpha lore.'), 'corrupt');
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.deepEqual(origin.snapshot(), before);
  // a valid envelope whose record is not a genesis for this text is corrupt too
  const o2 = pair();
  const notGenesis = record(DOC, 2, record(DOC, 1, null, 'p').ref, 'q');
  o2.origin.put(gk(), await snapshotObject(notGenesis));
  await rejectsWith(o2.svcA.create(DOC, 'Alpha lore.'), 'corrupt');
  const o3 = pair();
  const otherText = record(DOC2, 1, null, 'z');
  o3.origin.put(gk(), await snapshotObject(otherText));
  await rejectsWith(o3.svcA.create(DOC, 'Alpha lore.'), 'corrupt');
  // malformed winner at a child key
  const o4 = pair();
  const { g1, g3 } = await installChain(o4.origin);
  const g4 = record(DOC, 4, g3.ref, largeBody(3));
  o4.origin.put(keyOf(g4.ref), Buffer.from('ODV1 but truncated'));
  o4.origin.resetTrace();
  await rejectsWith(o4.svcA.revise(g3.ref, largeBody(3)), 'corrupt');
  assert.deepEqual(opsVia(o4.origin, 'A'), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`,
  ]);
});

test('uncertainty: lost outcome with a valid alternate representation succeeds after exactly one readback incl. its own anchor', async () => {
  const { origin, vA, svcA } = pair();
  const { g1, g2, g3 } = await installChain(origin);
  const g4 = record(DOC, 4, g3.ref, largeBody(3));
  origin.put(keyOf(g4.ref), await deltaObject(g2, g4)); // someone else's valid alternate bytes
  vA.fail('put', { key: keyOf(g4.ref), mode: 'before', code: 'unavailable' }); // our write outcome is lost
  origin.resetTrace();
  assert.deepEqual(await svcA.revise(g3.ref, largeBody(3)), g4.ref);
  assert.deepEqual(origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g2.ref)}`,
  ]);
  assert.equal(origin.trace[2].result, 'threw-before');
});

test('transport faults never leak: raw errors, causes and paths are sanitized to fixed codes', async () => {
  const { origin, vA, svcA } = pair();
  const ref = await svcA.create(DOC, 'x');
  vA.fail('get', { key: gk(), code: 'raw', cause: 'SECRET raw failure' });
  const e = await rejectsWith(svcA.read(ref), 'unavailable');
  assert.ok(!JSON.stringify([e.message, e.code, e.name]).includes('SECRET'));
  assert.equal('cause' in e, false);
  vA.fail('put', { key: keyOf(record(DOC, 2, ref, 'y').ref), mode: 'before', code: 'raw', cause: 'SECRET raw failure' });
  const e2 = await rejectsWith(svcA.revise(ref, 'y'), 'unavailable');
  assert.ok(!/SECRET/.test(`${e2.message}${e2.stack}`));
  vA.fail('put', { key: gk(DOC2), mode: 'after', code: 'unavailable', cause: 'SECRET after' });
  vA.fail('get', { key: gk(DOC2), code: 'raw', cause: 'SECRET readback' });
  const e3 = await rejectsWith(svcA.create(DOC2, 'y'), 'unavailable');
  assert.ok(!/SECRET/.test(`${e3.message}${e3.stack}`));
  origin.assertTwoOpsOnly();
});

test('generation overflow: parent at MAX_SAFE_INTEGER refuses too-large with no PUT; no-op still returns the verified parent', async () => {
  const origin = createMemoryOrigin();
  const service = new TextVersioning(origin.store);
  const parentOfMax = { format: 'text-v2', textId: DOC, generation: Number.MAX_SAFE_INTEGER - 1, revisionId: sha('max-1') };
  const atMax = record(DOC, Number.MAX_SAFE_INTEGER, parentOfMax, 'at max');
  origin.put(keyOf(atMax.ref), await snapshotObject(atMax));
  origin.resetTrace();
  await rejectsWith(service.revise(atMax.ref, 'beyond'), 'too-large');
  assert.equal(origin.count('put'), 0);
  assert.deepEqual(origin.ops(), [`get ${keyOf(atMax.ref)}`]);
  origin.resetTrace();
  assert.deepEqual(await service.revise(atMax.ref, 'at max'), atMax.ref);
  assert.equal(origin.count('put'), 0);
});

test('generation MAX_SAFE_INTEGER is reachable from its parent generation and reads back exactly', async () => {
  const origin = createMemoryOrigin();
  const service = new TextVersioning(origin.store);
  const grand = { format: 'text-v2', textId: DOC, generation: Number.MAX_SAFE_INTEGER - 2, revisionId: sha('max-2') };
  const beforeMax = record(DOC, Number.MAX_SAFE_INTEGER - 1, grand, 'before max');
  origin.put(keyOf(beforeMax.ref), await snapshotObject(beforeMax));
  const atMax = record(DOC, Number.MAX_SAFE_INTEGER, beforeMax.ref, 'at max');
  assert.deepEqual(await service.revise(beforeMax.ref, 'at max'), atMax.ref);
  assert.deepEqual(await service.read(atMax.ref), { ref: atMax.ref, parent: beforeMax.ref, text: 'at max' });
});

// ---------------------------------------------------------------- aliasing

for (const hold of ['get', 'put']) {
  test(`aliasing: revise ref mutated while the ${hold.toUpperCase()} is deferred changes nothing that was captured`, async () => {
    const { origin, vA, svcA } = pair();
    const parent = await svcA.create(DOC, 'one');
    const stable = { ...parent };
    origin.resetTrace();
    const g = vA.hold(hold);
    const live = { ...parent };
    const p = svcA.revise(live, 'two');
    await parked(g, 1, [p]);
    live.revisionId = sha('mutated parent');
    live.generation = 7;
    live.textId = DOC2;
    g.releaseAll();
    const child = await p;
    assert.deepEqual(child, record(DOC, 2, stable, 'two').ref);
    assert.deepEqual(await svcA.read(child), { ref: child, parent: stable, text: 'two' });
    assert.equal(origin.count('put'), 1);
    assert.equal(origin.map.has(gk(DOC2)), false);
  });
}

test('aliasing: mutating returned refs and read results never changes later reads', async () => {
  const { origin, svcA } = pair();
  const ref = await svcA.create(DOC, 'first');
  const second = await svcA.revise(ref, 'second');
  const baseline = await svcA.read(second);
  const out = await svcA.read(second);
  out.ref.revisionId = 'tampered';
  out.parent.revisionId = 'tampered';
  out.text = 'tampered';
  ref.revisionId = 'tampered';
  second.generation = 0;
  const again = await svcA.read({ ...baseline.ref });
  assert.deepEqual(again, baseline);
  assert.deepEqual(again.parent, record(DOC, 1, null, 'first').ref);
  assert.equal(origin.count('put'), 2);
});

// ---------------------------------------------------------------- admission

function sentinel() {
  const counts = { trap: 0, getter: 0 };
  const traps = {};
  for (const n of ['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'set', 'defineProperty', 'deleteProperty', 'isExtensible', 'preventExtensions', 'setPrototypeOf']) {
    traps[n] = (...a) => {
      counts.trap += 1;
      return Reflect[n](...a);
    };
  }
  const shape = { format: 'text-v2', textId: DOC, generation: 1, revisionId: 'a'.repeat(64) };
  const proxy = new Proxy({ ...shape }, traps);
  const accessor = {};
  for (const k of Object.keys(shape)) {
    Object.defineProperty(accessor, k, { enumerable: true, get: () => { counts.getter += 1; return undefined; } });
  }
  return { proxy, accessor, counts };
}

async function assertBusyWithoutTouching(origin, svc, s, gets, puts) {
  await rejectsWith(svc.create(s.proxy, s.accessor), 'busy');
  await rejectsWith(svc.create(DOC, s.accessor), 'busy');
  await rejectsWith(svc.revise(s.proxy, s.accessor), 'busy');
  await rejectsWith(svc.revise(s.accessor, 'x'), 'busy');
  await rejectsWith(svc.read(s.proxy), 'busy');
  await rejectsWith(svc.read(s.accessor), 'busy');
  assert.deepEqual(s.counts, { trap: 0, getter: 0 }, 'busy must reject before any input is touched');
  assert.equal(origin.count('get'), gets);
  assert.equal(origin.count('put'), puts);
}

test('admission: four held reads, fifth busy before capture or I/O; permits exact across success and error rounds', async () => {
  const { origin, vA, svcA } = pair();
  const ref = await svcA.create(DOC, 'Alpha lore.');
  const missing = record(DOC, 2, ref, 'not stored').ref;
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
  await rejectsWith(svcA.create(s.proxy, 'x'), 'invalid-input');
  await rejectsWith(svcA.read(s.accessor), 'invalid-input');
  await rejectsWith(svcA.revise(s.proxy, 'x'), 'invalid-input');
  assert.deepEqual(s.counts, { trap: 0, getter: 0 });
});

test('admission: permit is held until the transport resolves; one release frees exactly one slot', async () => {
  const { origin, vA, svcA } = pair();
  const ref = await svcA.create(DOC, 'Alpha lore.');
  origin.resetTrace();
  const g = vA.hold('get');
  const calls = [0, 1, 2, 3].map(() => svcA.read(ref));
  await parked(g, 4, calls);
  await settle(); // nothing may release early while the GETs are unresolved
  await rejectsWith(svcA.read(ref), 'busy');
  assert.equal(origin.count('get'), 4, 'busy performed no I/O');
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
    const calls = docs.map((d) => svcA.create(d, `body ${d}`));
    await parked(g, 4, calls);
    await assertBusyWithoutTouching(origin, svcA, s, 0, 4);
    g.releaseAll();
    await Promise.all(calls);
    await settle();
  }
  // error round: puts fail before write -> unavailable after readback; permits must still return
  origin.resetTrace();
  const g = vA.hold('put');
  for (let i = 0; i < 4; i += 1) vA.fail('put', { key: gk(DOC5), mode: 'before', code: 'unavailable' });
  const calls = [0, 1, 2, 3].map(() => svcA.create(DOC5, 'five'));
  await parked(g, 4, calls);
  await assertBusyWithoutTouching(origin, svcA, s, 0, 4);
  g.releaseAll();
  const settled = await Promise.allSettled(calls);
  assert.ok(settled.every((r) => r.status === 'rejected' && r.reason.code === 'unavailable'));
  const fresh4 = [DOC, DOC2, DOC3, DOC4].map((d) => svcA.read(record(d, 1, null, `body ${d}`).ref));
  await Promise.all(fresh4);
  assert.equal(origin.map.has(gk(DOC5)), false);
  await settle();
  origin.assertQuiescent(g);
});

test('admission: a read with two internal GETs holds one permit; the fifth call is still busy with no I/O', async () => {
  const { origin, vA, svcA } = pair();
  const { g1, g3 } = await installChain(origin);
  const other = await svcA.create(DOC2, 'other');
  origin.resetTrace();
  const gOther = vA.hold('get', (k) => k === gk(DOC2));
  const gAnchor = vA.hold('get', (k) => k === keyOf(g1.ref));
  const reads = [0, 1, 2].map(() => svcA.read(other));
  const delta = svcA.read(g3.ref); // 4th permit: target GET passes, anchor GET parks on the barrier
  await parked(gOther, 3, [...reads, delta]);
  await parked(gAnchor, 1, [...reads, delta]);
  assert.equal(origin.count('get'), 5); // three reads + the delta's two internal reads
  await rejectsWith(svcA.read(other), 'busy'); // still exactly four permits in use
  assert.equal(origin.count('get'), 5);
  gOther.releaseAll();
  gAnchor.releaseAll();
  const result = await delta;
  await Promise.all(reads);
  assert.equal(result.text, g3.text);
  await settle();
  origin.assertQuiescent(gOther, gAnchor);
  origin.assertTwoOpsOnly();
});

test('admission: a failed capture or oversize input does not leak a permit', async () => {
  const { origin, svcA } = pair();
  for (let i = 0; i < 10; i += 1) {
    await rejectsWith(svcA.create('bad', 'x'), 'invalid-input');
    await rejectsWith(svcA.create(DOC, 'x'.repeat(524_289)), 'too-large');
    await rejectsWith(svcA.read(null), 'invalid-input');
  }
  const four = [DOC, DOC2, DOC3, DOC4].map((d) => svcA.create(d, 'ok'));
  await Promise.all(four);
  assert.equal(origin.map.size, 4);
});

test('traced bounds: every GET uses the physical cap and every PUT the octet-stream type', async () => {
  const { origin, svcA } = pair();
  const ref = await svcA.create(DOC, 'x');
  await svcA.revise(ref, 'y');
  for (const t of origin.trace) {
    if (t.op === 'get') assert.equal(t.maxBytes, MAX_PHYSICAL);
    else assert.equal(t.contentType, OCT);
  }
});
