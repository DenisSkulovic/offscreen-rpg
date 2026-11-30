// D09 design specimen ONLY. Not a real server, auth/SQL/domain codec or runtime API.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const states = new Set(['admitted', 'running', 'held', 'uncertain', 'published', 'rejected']);
const error = (status, code) => ({ status, body: { code } });
const receipt = (key, r, submit, family, campaign) => {
  // Deliberately tiny fixture DTO, not D04's final schema.
  if (!r || r.key !== key || !['opening', 'decision'].includes(r.family) ||
      (family !== undefined && r.family !== family) || (campaign !== undefined && r.campaign !== campaign) || !states.has(r.state) || !Number.isSafeInteger(r.version) || r.version < 1 ||
      typeof r.campaign !== 'string' || (r.state === 'published' ? typeof r.scene !== 'string' : r.scene !== undefined)) {
    return error(503, submit ? 'admission-unknown' : 'observation-unavailable');
  }
  return { status: submit && ['admitted', 'running'].includes(r.state) ? 202 : 200,
    body: { key, family: r.family, campaign: r.campaign, version: r.version, state: r.state,
      ...(r.state === 'published' ? { scene: r.scene } : {}) } };
};

// Stand-in for D08's trusted actor. This cannot prove real authentication or revocation.
const alice = Object.freeze({ owner: 'alice', incarnation: 'a1' });
const bob = Object.freeze({ owner: 'bob', incarnation: 'b1' });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const key = '12345678-1234-4234-8234-123456789abc';
const key2 = '12345678-1234-4234-8234-123456789abd';
const open = (id = key, text = 'premise') => ({ key: id, text });
const choice = (id = key2, campaign = 'c1') => ({ key: id, campaign, base: 1, choice: 'offer1' });

// The transport owns no state. Explicit capability routes, not a generic registry.
function makeTransport(ownerPort) {
  async function submit(actor, id, body, family, campaign) {
    if (!actor) return error(401, 'unauthenticated');
    const fields = family === 'opening' ? ['key', 'text'] : ['key', 'campaign', 'base', 'choice'];
    if (!uuid.test(id) || !body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).length !== fields.length || !fields.every(f => Object.hasOwn(body, f)) || body.key !== id ||
        (family === 'opening' ? typeof body.text !== 'string' || !body.text.trim() :
          body.campaign !== campaign || typeof campaign !== 'string' || !Number.isSafeInteger(body.base) || typeof body.choice !== 'string')) {
      return error(400, 'invalid-request');
    }
    try {
      const outcome = await (family === 'opening' ? ownerPort.open(actor, body) : ownerPort.choose(actor, body));
      if (outcome.kind === 'recorded') return receipt(id, outcome.receipt, true, family, campaign);
      if (outcome.kind === 'conflict') return error(409, 'command-conflict');
      if (outcome.kind === 'not-visible') return error(404, 'not-found');
      return error(503, 'admission-unknown');
    } catch { return error(503, 'admission-unknown'); }
  }
  return {
    open: (actor, id, body) => submit(actor, id, body, 'opening'),
    choose: (actor, campaign, id, body) => submit(actor, id, body, 'decision', campaign),
    async get(actor, id) {
      if (!actor) return error(401, 'unauthenticated');
      if (!uuid.test(id)) return error(404, 'not-found');
      try {
        const outcome = await ownerPort.read(actor, id);
        if (outcome.kind === 'found') return receipt(id, outcome.receipt, false);
        if (outcome.kind === 'not-visible') return error(404, 'not-found');
      } catch { /* only sanitized unavailable crosses the edge */ }
      return error(503, 'observation-unavailable');
    },
  };
}

// Test-only authority. Synchronous Map mutations mimic atomic fixture admission,
// NOT concurrent SQL, outbox, security or durable effect proof.
function fixtureOwner() {
  const rows = new Map(), campaigns = new Map();
  let effects = 0;
  let loseAck = false;
  const scope = (actor, id) => JSON.stringify([actor.owner, id]);
  function admit(actor, body, family) {
    const id = scope(actor, body.key);
    const frozen = JSON.stringify(family === 'opening' ? [family, body.text] : [family, body.campaign, body.base, body.choice]);
    const prior = rows.get(id);
    if (prior) return prior.frozen === frozen ? { kind: 'recorded', receipt: prior.receipt } : { kind: 'conflict' };
    if (family === 'decision') {
      const current = campaigns.get(body.campaign);
      if (!current || current.owner !== actor.owner) return { kind: 'not-visible' };
      if (current.head !== body.base || current.active) return { kind: 'conflict' };
    }
    const campaign = family === 'opening' ? `c${campaigns.size + 1}` : body.campaign;
    if (family === 'opening') campaigns.set(campaign, { owner: actor.owner, head: 0, active: true });
    else campaigns.get(campaign).active = true;
    const r = { key: body.key, family, campaign, version: 1, state: 'admitted', privateRef: 'must-not-leak' };
    rows.set(id, { frozen, receipt: r }); effects++;
    if (loseAck) { loseAck = false; throw Error('private error after effect'); }
    return { kind: 'recorded', receipt: r };
  }
  return {
    open: async (a, b) => admit(a, b, 'opening'), choose: async (a, b) => admit(a, b, 'decision'),
    async read(a, id) { const row = rows.get(scope(a, id)); return row ? { kind: 'found', receipt: row.receipt } : { kind: 'not-visible' }; },
    setLostAck: () => { loseAck = true; },
    effects: () => effects,
    mark(a, id, state) {
      const row = rows.get(scope(a, id)); assert.ok(row);
      const r = row.receipt; assert.ok(!['published', 'rejected'].includes(r.state));
      row.receipt = { ...r, version: r.version + 1, state };
      if (state === 'published') {
        const c = campaigns.get(r.campaign); c.head++; c.active = false;
        row.receipt.scene = `${r.campaign}-scene${c.head}`;
      }
    },
  };
}

// Illustrative browser acceptance; actual D08 owner capture and D07 cache policy are pending.
function accept(capture, current, previous, next) {
  if (capture !== current || ![200, 202].includes(next.status) || next.body.key !== previous.key) return 'ignore';
  if (next.body.family !== previous.family || next.body.campaign !== previous.campaign ||
      (next.status === 202 && !['admitted', 'running'].includes(next.body.state))) return 'inconsistent';
  if (next.body.version < previous.version) return 'ignore';
  if (next.body.version === previous.version) return JSON.stringify(previous) === JSON.stringify(next.body) ? 'same' : 'inconsistent';
  if (['published', 'rejected'].includes(previous.state)) return 'inconsistent';
  return 'accept';
}

test('strict route/body key and campaign match, unauthenticated/extra fields refuse before owner', async () => {
  const owner = fixtureOwner(), t = makeTransport(owner);
  assert.equal((await t.open(null, key, open())).status, 401);
  assert.equal((await t.open(alice, key2, open())).status, 400);
  assert.equal((await t.open(alice, key, { ...open(), owner: 'bob' })).status, 400);
  assert.equal((await t.choose(alice, 'different', key2, choice())).status, 400);
  assert.equal(owner.effects(), 0);
});
test('lost acknowledgement, owner-scoped GET and exact same-key recovery on fresh transport', async () => {
  const owner = fixtureOwner(), t = makeTransport(owner);
  assert.equal((await t.get(alice, key)).status, 404); // before admission, not permission to change key
  owner.setLostAck();
  assert.deepEqual(await t.open(alice, key, open()), error(503, 'admission-unknown'));
  const fresh = makeTransport(owner);
  assert.deepEqual(await fresh.get(bob, key), error(404, 'not-found'));
  const found = await fresh.get(alice, key);
  assert.equal(found.status, 200); assert.equal(found.body.state, 'admitted');
  assert.ok(!Object.hasOwn(found.body, 'privateRef'));
  assert.equal((await fresh.open(alice, key, open())).status, 202);
  assert.equal((await fresh.open(alice, key, open(key, 'different'))).status, 409);
  assert.equal(owner.effects(), 1);
});
test('same key across families conflicts; same caller key under different owner independent', async () => {
  const owner = fixtureOwner(), t = makeTransport(owner);
  await t.open(alice, key, open()); owner.mark(alice, key, 'published');
  assert.equal((await t.choose(alice, 'c1', key, choice(key))).status, 409);
  assert.equal((await t.choose(bob, 'c1', key2, choice())).status, 404);
  assert.equal((await t.open(bob, key, open())).status, 202);
  assert.equal(owner.effects(), 2);
});
test('recorded uncertainty differs from unknown admission; read never admits', async () => {
  const owner = fixtureOwner(), t = makeTransport(owner);
  await t.open(alice, key, open()); owner.mark(alice, key, 'uncertain');
  const r = await t.get(alice, key);
  assert.equal(r.status, 200); assert.equal(r.body.state, 'uncertain'); assert.ok(!Object.hasOwn(r.body, 'scene'));
  assert.equal((await t.open(alice, key, open())).status, 200);
  assert.equal(owner.effects(), 1);
});
test('exact replay after later publication returns historical result; stale new decision refuses', async () => {
  const owner = fixtureOwner(), t = makeTransport(owner);
  await t.open(alice, key, open()); owner.mark(alice, key, 'published');
  const original = await t.get(alice, key);
  await t.choose(alice, 'c1', key2, choice()); owner.mark(alice, key2, 'published');
  assert.deepEqual(await t.open(alice, key, open()), original);
  assert.deepEqual(await t.get(alice, key), original);
  const freshKey = '12345678-1234-4234-8234-123456789abe';
  assert.equal((await t.choose(alice, 'c1', freshKey, choice(freshKey))).status, 409);
  assert.equal(owner.effects(), 2);
});
test('wrong-key or contradictory published DTO never produces accepted/published response', async () => {
  const malformed = { key: key2, family: 'opening', campaign: 'c1', version: 1, state: 'admitted' };
  const t = makeTransport({ open: async () => ({kind:'recorded', receipt:malformed}), read: async () => ({kind:'found', receipt:{...malformed,key,state:'published'}}) });
  assert.deepEqual(await t.open(alice, key, open()), error(503, 'admission-unknown'));
  assert.deepEqual(await t.get(alice, key), error(503, 'observation-unavailable'));
});
test('delayed version and retired owner cannot overwrite accepted receipt', async () => {
  const owner = fixtureOwner(), t = makeTransport(owner);
  await t.open(alice, key, open()); const old = await t.get(alice, key);
  owner.mark(alice, key, 'published'); const current = await t.get(alice, key);
  assert.equal(accept(alice, alice, old.body, current), 'accept');
  assert.equal(accept(alice, alice, current.body, old), 'ignore');
  assert.equal(accept(alice, {...alice,incarnation:'a2'}, old.body, current), 'ignore');
  assert.equal(accept(alice, alice, old.body, { ...old, body:{...old.body,state:'uncertain'} }), 'inconsistent');
});

test('crossed returned command kind or decision campaign is unknown, never recorded success', async () => {
  const r = {key, family:'decision', campaign:'c1', version:1, state:'admitted'};
  const t = makeTransport({open:async()=>({kind:'recorded',receipt:r}), choose:async()=>({kind:'recorded',receipt:{...r,campaign:'c2'}})});
  assert.deepEqual(await t.open(alice,key,open()),error(503,'admission-unknown'));
  assert.deepEqual(await t.choose(alice,'c1',key,choice(key)),error(503,'admission-unknown'));
});
test('observer accepts pending 202 but refuses crossed immutable identity or terminal regression', async () => {
  const o=fixtureOwner(),t=makeTransport(o);const pending=await t.open(alice,key,open());
  assert.equal(accept(alice,alice,pending.body,pending),'same');
  o.mark(alice,key,'running');const running=await t.open(alice,key,open());
  assert.equal(accept(alice,alice,pending.body,running),'accept');
  assert.equal(accept(alice,alice,pending.body,{...running,body:{...running.body,campaign:'c2'}}),'inconsistent');
  assert.equal(accept(alice,alice,pending.body,{...running,body:{...running.body,family:'decision'}}),'inconsistent');
  o.mark(alice,key,'published');const done=await t.get(alice,key);
  assert.equal(accept(alice,alice,done.body,{status:200,body:{...done.body,version:done.body.version+1,state:'running',scene:undefined}}),'inconsistent');
});
test('new same-owner incarnation can explicitly observe but cannot accept retired callback', async () => {
  const o=fixtureOwner(),t=makeTransport(o);const old=await t.open(alice,key,open());
  const renewed=Object.freeze({...alice,incarnation:'a2'});const observed=await t.get(renewed,key);
  assert.equal(observed.status,200);assert.deepEqual(observed.body,old.body);
  assert.equal(accept(alice,renewed,old.body,observed),'ignore');
  assert.equal(accept(renewed,renewed,old.body,observed),'same');assert.equal(o.effects(),1);
});
