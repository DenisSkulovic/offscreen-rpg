import assert from 'node:assert/strict';
import test from 'node:test';
import { originalOpening, originalReference } from '../dist/server/identity-codec.js';
import { createSeedLifecycle, ScopeAllocator, seedUuid, NORMAL_FIXTURE_BUDGET, reserveReferenceFromData, reserveOpeningFromData } from '../test-dist/fixtures/native-seeds.js';
import { CAPACITY_CONTRACT } from '../test-dist/fixtures/native-capacity.js';
import { nativeWritePolicy } from '../test-dist/fixtures/native-policy.js';

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cfg = (n) => ({ scopeId: U(n), deploymentId: U(100 + n), endpoint: 'http://127.0.0.1:19000', region: 'us-east-1', bucket: `lib-0123456789abcdef-0${n}`, credentials: { accessKeyId: 'a', secretAccessKey: 's' } });
const OWNER = 'owner-1';

/** Recording tx that answers the allocation/owner reads like the existing reserve-builder tests. */
function recTx(log) {
  return {
    async execute(st) {
      const text = st.queryChunks.map((c) => (c && Array.isArray(c.value) ? c.value.join('') : '?')).join('').replace(/\s+/g, ' ');
      log.push(`sql:${(/^(SELECT|INSERT|UPDATE)/.exec(text.trim()) ?? [''])[0]} ${/(?:FROM|INTO|UPDATE) (\w+)/.exec(text)?.[1] ?? ''}`);
      if (text.includes('FROM fixture_allocation')) return { rows: [{ id: 1, max_bytes: '67108864', used_bytes: '4096', owner_reserved_count: 0, opening_reserved_count: 0, reference_reserved_count: 0, operation_reserved_count: 0, campaign_reserved_count: 0 }] };
      if (text.includes('FROM fixture_owner')) return { rows: [{ id: 'o', enabled: true, epoch: 0 }] };
      return { rows: [] };
    },
  };
}

function rig({ scopes = 2, retained = {} } = {}) {
  const log = [];
  const state = { budgetRows: [], intents: { ...retained }, refData: null, openData: null, admittedRef: false, txOpen: 0, maxTx: 0, txPolicies: [] };
  const compose = (scenarioId) => ({
    service: {
      reference: { prepareReference: async (id) => { assert.equal(state.txOpen, 0, 'origin outside tx'); log.push(`prepareReference:${id}`); return { id, digest: 'd' }; } },
      publication: { prepareOpening: async (id) => { assert.equal(state.txOpen, 0, 'origin outside tx'); log.push(`prepareOpening:${id}`); return { id, digest: 'd' }; } },
    },
    database: {
      transaction: async (policy, run) => {
        state.txOpen += 1; state.maxTx = Math.max(state.maxTx, state.txOpen); state.txPolicies.push(policy);
        log.push(`tx-begin:${policy.name}`);
        try { return await run(recTx(log)); } finally { state.txOpen -= 1; log.push('tx-end'); }
      },
    },
  });
  const ops = {
    createOwner: async () => { log.push('createOwner'); },
    createPermission: async (_tx, p) => { log.push(`createPermission:${p.permissionKind}`); state.lastPermission = p; },
    reserveReference: async (tx, data) => { log.push('reserveReference'); state.refData = data; const o = await reserveReferenceFromData(tx, data); state.intents[data.intentId] = { kind: 'reference', state: 'reserved', request_digest: o.request.digest, original_request: o.request.canonical, source_capture: o.intent.sourceCapture }; return o; },
    reserveOpening: async (tx, data) => { log.push('reserveOpening'); state.openData = data; const o = await reserveOpeningFromData(tx, data); state.intents[data.intentId] = { kind: 'opening', state: 'reserved', request_digest: o.request.digest, original_request: o.request.canonical, source_capture: o.intent.sourceCapture }; return o; },
    admitReference: async (tx, _svc, input) => { log.push(`admitReference:${input.prepared.id}`); state.admittedRef = true; state.intents[input.intentId].state = 'admitted'; return {}; },
    admitOpening: async () => { log.push('admitOpening'); throw new Error('stop-before-readback'); },
  };
  const query = async (text, values = []) => {
    if (text.includes('FROM library_fixture_budget')) return { rows: state.budgetRows };
    if (text.includes('FROM fixture_intent') && text.includes('source_capture')) { const r = state.intents[values[0]]; return { rows: r ? [r] : [] }; }
    if (text.includes('SELECT state FROM fixture_intent')) return { rows: [{ state: state.intents[values[0]].state }] };
    if (text.includes('FROM library_release')) {
      const d = state.refData;
      return { rows: [{ release_id: d.releaseId, library_id: d.libraryId, ordinal: 0, root_id: d.rootId, label: d.label, eligibility: 'active', epoch: 1, ro_id: d.rootId, digest: 'ab'.repeat(32), format: 'library.root.v1', member_count: d.entries.length }] };
    }
    if (text.includes('FROM library_member_slot')) {
      return { rows: state.refData.entries.map((e, i) => ({ slot_id: e.slotId, path: e.path, document_id: e.documentId, scope_id: U(900), version_id: e.versionId, revision_id: `${i}`.repeat(64), generation: '1', ordinal: 0 })) };
    }
    throw new Error(`unexpected sql ${text.slice(0, 40)}`);
  };
  const env = {
    nonce: '0123456789abcdef', ownerId: OWNER, namespaces: Array.from({ length: scopes }, (_, i) => cfg(i + 1)),
    compose, ops,
    openSql: async (label) => { log.push(`session:${label}`); return { query, close: async () => { log.push('session-close'); } }; },
  };
  // the fake budget insert lands through the real insertFixtureBudget on the recorder; mirror it into the readback rows.
  const origTx = compose;
  env.compose = (id) => { const c = origTx(id); const t = c.database.transaction; c.database.transaction = async (p, run) => { const out = await t(p, run); if (log.some((l) => l === 'sql:INSERT library_fixture_budget')) state.budgetRows = [{ id: seedUuid(env.nonce, 'case-1', 'budget'), max_opening_intents: 4, max_operation_keys: 12, max_reference_intents: 4, max_write_units: 1024, max_logical_bytes: '268435456', opening_count: 0, operation_count: 0, reference_count: 0, write_units_charged: 0, logical_bytes_charged: 0 }]; return out; }; return c; };
  return { env, log, state };
}

test('normal budget maxima equal the capacity contract', () => {
  assert.equal(NORMAL_FIXTURE_BUDGET.maxOpeningIntents, CAPACITY_CONTRACT.maxOpeningIntents);
  assert.equal(NORMAL_FIXTURE_BUDGET.maxOperationKeys, CAPACITY_CONTRACT.maxOperationKeys);
  assert.equal(NORMAL_FIXTURE_BUDGET.maxReferenceIntents, CAPACITY_CONTRACT.maxReferenceIntents);
  assert.equal(NORMAL_FIXTURE_BUDGET.maxWriteUnits, CAPACITY_CONTRACT.maxWriteUnits);
  assert.equal(NORMAL_FIXTURE_BUDGET.maxLogicalBytes, CAPACITY_CONTRACT.maxLogicalBytes);
});

test('reference: one budget insert (no ON CONFLICT), owner+permission before intent, prepare outside tx, one admit tx, typed admitted data', async () => {
  const { env, log, state } = rig();
  const lc = createSeedLifecycle(env);
  const reserved = await lc.reserveReference('case-1');
  assert.equal(reserved.key.originalId, reserved.intentId);
  const expected = originalReference(state.refData);
  assert.equal(reserved.key.expectedRequestDigest, expected.digest);
  assert.deepEqual(state.refData.entries.map((e) => e.path), ['world/README.md', 'world/places.md']);
  assert.equal(state.refData.parent, null);
  assert.equal(state.refData.purpose, 'world');
  assert.equal(state.refData.budgetId, seedUuid(env.nonce, 'case-1', 'budget'));
  assert.equal(state.refData.namespace.scopeId, U(1));
  assert.equal(state.refData.namespace.namespaceDigest, reserved.scope.namespaceDigest);
  const i = (s) => log.indexOf(s);
  assert.ok(i('tx-begin:library.fixture-seed') < i('createOwner') && i('createOwner') < i('createPermission:author') && i('createPermission:author') < i('reserveReference'));
  assert.ok(log.includes('sql:INSERT library_fixture_budget'));
  assert.ok(!log.some((l) => /ON CONFLICT/.test(l)));
  assert.equal(log.filter((l) => l === 'sql:INSERT library_fixture_budget').length, 1);
  const before = log.length;
  const admitted = await lc.admitReference(reserved);
  const tail = log.slice(before);
  assert.deepEqual(tail.filter((l) => /^(prepare|tx-|admit)/.test(l)), [`prepareReference:${reserved.intentId}`, 'tx-begin:library.fixture-admit', `admitReference:${reserved.intentId}`, 'tx-end']);
  assert.equal(state.maxTx, 1);
  for (const p of state.txPolicies) assert.deepEqual(p, nativeWritePolicy(p.name));
  assert.equal(admitted.members.length, 2);
  assert.equal(admitted.members[0].path, 'world/README.md');
  assert.equal(admitted.members[0].versionId, state.refData.entries[0].versionId);
  assert.equal(admitted.members[0].generation, '1');
  assert.equal(admitted.root.digest, 'ab'.repeat(32));
  assert.equal(admitted.releaseEpoch, 1);
  assert.deepEqual(admitted.key, reserved.key);
});

test('opening: shared single budget id, distinct scope, exact attach permission, codec linkage, prepare outside then one admit tx, no auto-retry', async () => {
  const { env, log, state } = rig();
  const lc = createSeedLifecycle(env);
  const world = await lc.admitReference(await lc.reserveReference('case-1'));
  const o = await lc.reserveOpening(world);
  assert.equal(state.openData.budgetId, state.refData.budgetId);
  assert.equal(log.filter((l) => l === 'sql:INSERT library_fixture_budget').length, 1);
  assert.equal(o.scope.scopeId, U(2));
  assert.notEqual(o.scope.scopeId, world.reserved.scope.scopeId);
  const p = state.lastPermission;
  assert.deepEqual([p.permissionKind, p.purpose, p.collectionId, p.releaseId, p.reservedCollectionId, p.ownerId], ['attach', 'world', world.libraryId, world.releaseId, o.storyLibraryId, OWNER]);
  const { grants, ...input } = state.openData;
  assert.equal(o.key.expectedRequestDigest, originalOpening(input).digest);
  assert.deepEqual(state.openData.entries.map((e) => e.path), ['STORY_PROMPT.md', 'STORYTELLER_PROFILE.md']);
  assert.deepEqual(grants[0].slice(1), [world.releaseId, world.releaseEpoch, state.openData.attachments[0].grantId, 1]);
  assert.deepEqual(state.openData.attachments[0].root, world.root);
  assert.deepEqual(state.openData.attachments[0].issuer.permissionId, p.permissionId);
  const before = log.length;
  await assert.rejects(() => lc.admitOpening(o), /stop-before-readback/);
  assert.deepEqual(log.slice(before).filter((l) => /^(prepare|tx-|admit)/.test(l)), [`prepareOpening:${o.intentId}`, 'tx-begin:library.fixture-admit', 'admitOpening', 'tx-end']);
  assert.equal(log.filter((l) => l === 'admitOpening').length, 1, 'no automatic retry');
});

test('scope exhaustion refuses before any effect; allocator ownership and successor reuse', async () => {
  const { env, log } = rig({ scopes: 1 });
  const lc = createSeedLifecycle(env);
  const world = await lc.admitReference(await lc.reserveReference('case-1'));
  const effects = log.length;
  await assert.rejects(() => lc.reserveOpening(world), { code: 'scope-pool-exhausted' });
  assert.ok(!log.slice(effects).some((l) => /^(tx-begin|createOwner|sql:INSERT)/.test(l)));
  const none = rig({ scopes: 0 });
  await assert.rejects(() => createSeedLifecycle(none.env).reserveReference('case-1'), { code: 'scope-pool-exhausted' });
  assert.ok(!none.log.some((l) => /^(tx-begin|createOwner|sql:INSERT)/.test(l)));
  const a = new ScopeAllocator([cfg(1), cfg(2)]);
  const w = a.scopeFor('world');
  assert.equal(a.scopeFor('world').scopeId, w.scopeId, 'successor reuses');
  assert.notEqual(a.scopeFor('story').scopeId, w.scopeId);
  assert.throws(() => a.scopeFor('third'), { code: 'scope-pool-exhausted' });
  assert.throws(() => new ScopeAllocator([cfg(1), cfg(1)]), { code: 'scope-pool-duplicate' });
});

test('deterministic ids; retry reads retained capture to keep scope and identity', async () => {
  const a = rig(); const b = rig();
  const ra = await createSeedLifecycle(a.env).reserveReference('case-1');
  const rb = await createSeedLifecycle(b.env).reserveReference('case-1');
  assert.deepEqual(ra.key, rb.key);
  // resume: a fresh lifecycle over the retained intent (scope 1 recorded in capture)
  const c = rig({ retained: { ...a.state.intents } });
  c.state.budgetRows = [{ id: seedUuid(c.env.nonce, 'case-1', 'budget'), max_opening_intents: 4, max_operation_keys: 12, max_reference_intents: 4, max_write_units: 1024, max_logical_bytes: '268435456', opening_count: 0, operation_count: 0, reference_count: 0, write_units_charged: 0, logical_bytes_charged: 0 }];
  const rc = await createSeedLifecycle(c.env).reserveReference('case-1');
  assert.equal(rc.retained, true);
  assert.deepEqual(rc.key, ra.key);
  assert.equal(rc.scope.scopeId, ra.scope.scopeId);
  assert.ok(!c.log.includes('sql:INSERT library_fixture_budget'), 'existing budget not reinitialized');
});

test('budget readback refuses foreign id or changed maxima', async () => {
  const bad = rig();
  bad.state.budgetRows = [{ id: U(5), max_opening_intents: 4, max_operation_keys: 12, max_reference_intents: 4, max_write_units: 1024, max_logical_bytes: '268435456', opening_count: 0, operation_count: 0, reference_count: 0, write_units_charged: 0, logical_bytes_charged: 0 }];
  await assert.rejects(() => createSeedLifecycle(bad.env).reserveReference('case-1'), { code: 'budget-foreign' });
  const small = rig();
  small.state.budgetRows = [{ id: seedUuid(small.env.nonce, 'case-1', 'budget'), max_opening_intents: 2, max_operation_keys: 12, max_reference_intents: 4, max_write_units: 1024, max_logical_bytes: '268435456', opening_count: 0, operation_count: 0, reference_count: 0, write_units_charged: 0, logical_bytes_charged: 0 }];
  await assert.rejects(() => createSeedLifecycle(small.env).reserveReference('case-1'), { code: 'budget-maxima-mismatch' });
});
