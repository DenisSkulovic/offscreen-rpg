import assert from 'node:assert/strict';
import test from 'node:test';
import { originalOpening, originalReference, originalOperationReservation } from '../dist/server/identity-codec.js';
import { canonicalKnowledgeViewText, fixtureSha256Hex } from '../test-dist/fixtures/canonical.js';
import { commitmentFixtureBody, commitmentFixtureResult } from '../test-dist/fixtures/mission.js';
import { consultationFromReadOutput } from '../test-dist/fixtures/lifecycle-checks.js';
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

function rig({ scopes = 2, retained = {}, extra = {} } = {}) {
  const log = [];
  const state = { budgetRows: [], intents: { ...retained }, refData: null, openData: null, admittedRef: false, txOpen: 0, maxTx: 0, txPolicies: [] };
  const compose = (scenarioId) => ({
    authority: { tag: 'authority' },
    service: {
      ...(extra.service ? extra.service(state, log) : {}),
      reference: { prepareReference: async (id) => { assert.equal(state.txOpen, 0, 'origin outside tx'); log.push(`prepareReference:${id}`); return { id, digest: 'd' }; } },
      publication: { ...(extra.service ? extra.service(state, log).publication : {}), prepareOpening: async (id) => { assert.equal(state.txOpen, 0, 'origin outside tx'); log.push(`prepareOpening:${id}`); return { id, digest: 'd' }; } },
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
    ...(extra.ops ? extra.ops(state, log) : {}),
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
      return { rows: state.refData.entries.map((e, i) => ({ slot_id: e.slotId, path: e.path, document_id: e.documentId, scope_id: state.refData.namespace.scopeId, version_scope_id: state.refData.namespace.scopeId, version_id: e.versionId, revision_id: `${i}`.repeat(64), generation: '1', ordinal: 0, ...(extra.memberOver ?? {}) })) };
    }
    if (extra.query) { const r = await extra.query(text, values, state); if (r) return r; }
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

// ====================================================================================================
// R12-03 part b. RECORDING-ADAPTER PROOF ONLY: call ordering, values and codec linkage. The stubs below
// stand in for PostgreSQL, the S3 origin and the SDK; nothing here proves storage, SQL or DB behavior.
// ====================================================================================================
const HEX = (c) => c.repeat(64);
const VIEW0 = { storyRoot: { libraryId: U(700), rootId: U(701), digest: HEX('a'), format: 'library.root.v1' }, attachments: { id: U(702), digest: HEX('b') } };
const VIEW1 = { storyRoot: { libraryId: U(700), rootId: U(711), digest: HEX('c'), format: 'library.root.v1' }, attachments: { id: U(702), digest: HEX('b') } };
const HANDLE = { view: VIEW0, attachmentId: U(720), memberVersionId: U(721) };

/** Stateful recording world: operations, stages, invocations, campaign selector, scenes. */
function worldHooks({ stageOverride = {}, snapshotOverride = {}, opRowOverride = {} } = {}) {
  const w = { ops: {}, stages: {}, invocations: [], consultations: 0, campaign: null, scenes: [], seq: 0 };
  const stageOf = (op) => w.stages[op];
  const snap = (state, log, scope) => {
    const st = stageOf(scope.operationId);
    return { stageId: st.id, fence: st.fence, state: st.state, pending: false, artifacts: st.artifacts ?? [], ...(snapshotOverride) };
  };
  const addOperation = (state, scope, sceneId, budgetId, intentId, viewObj, grants) => {
    const text = canonicalKnowledgeViewText(viewObj);
    const grantVector = JSON.stringify(grants);
    w.ops[scope.operationId] = { id: scope.operationId, campaign_id: scope.campaignId, owner_id: scope.ownerId, scene_id: sceneId, reserved_mission_id: scope.missionId, base_view: text, base_view_digest: fixtureSha256Hex(text), grant_vector: grantVector, grant_vector_digest: fixtureSha256Hex(grantVector), budget_id: budgetId, phase: 'running', result_binding_digest: null, intent_id: intentId, ...opRowOverride };
    w.stages[scope.operationId] = { id: U(800 + ++w.seq), operation_id: scope.operationId, mission_id: scope.missionId, fence: 0, state: 'open', artifacts: [], ...stageOverride };
    state.intents[intentId].state = 'admitted';
    return { operation: { id: scope.operationId, baseViewDigest: w.ops[scope.operationId].base_view_digest }, stage: { id: w.stages[scope.operationId].id, operationId: scope.operationId, missionId: scope.missionId, fence: w.stages[scope.operationId].fence, state: 'open' }, replay: false };
  };
  return {
    w,
    extra: {
      service: (state, log) => ({
        mission: ({ scope, view }) => ({
          inspectStage: async () => { assert.equal(state.txOpen, 0); log.push(`inspectStage:${scope.operationId.slice(-4)}`); return snap(state, log, scope); },
          read: async (input) => { assert.equal(state.txOpen, 0, 'origin outside tx'); log.push('mission.read'); return { descriptor: { handle: input.handle }, slice: { projectionId: 'markdown.v1', text: 'abc', offset: input.offset, actualLength: 3, totalLength: 10, nextOffset: 3 }, sliceSha256: fixtureSha256Hex('abc'), scope, capturedGrantTuples: [] }; },
          mutate: async (req) => { assert.equal(state.txOpen, 0, 'mutation OUTSIDE the issue tx'); log.push(`mutate:${req.invocationId.slice(0, 8)}`); const st = stageOf(scope.operationId); st.artifacts = [{ kind: 'scratch', artifact: { stageId: st.id, artifactId: U(900), versionId: U(901) }, title: 't', revision: {} }]; st.fence += 1; return { disposition: 'applied', invocationId: req.invocationId, requestDigest: w.lastIssued.requestDigest, settledFence: st.fence, artifact: st.artifacts[0] }; },
        }),
        publication: {
          seal: async ({ scope, body }) => { assert.equal(state.txOpen, 0); log.push(`seal:${body.id.slice(0, 8)}`); w.sealedBody = body; return { id: U(950), digest: HEX('5') }; },
          prepareAdoption: async ({ scope, result }) => { assert.equal(state.txOpen, 0); log.push(`prepareAdoption:${result.id.slice(0, 8)}`); return { id: U(951), digest: HEX('6') }; },
        },
      }),
      ops: (state, log) => ({
        admitOpening: async (_tx, _svc, input) => {
          log.push('admitOpening');
          const d = state.openData;
          return addOperation(state, d.scope, d.sceneId, d.budgetId, d.intentId, VIEW0, d.grants);
        },
        issueInvocation: async (_tx, input) => {
          log.push(`issueInvocation:${input.logicalPosition}`);
          const st = stageOf(input.scope.operationId);
          assert.equal(input.request.expectedFence, st.fence, 'exact active fence only');
          const b = { scope: input.scope, invocationId: input.invocationId, stageId: st.id, expectedFence: st.fence, requestDigest: HEX('7') };
          w.lastIssued = b; w.invocations.push({ operation_id: input.scope.operationId, invocation_id: input.invocationId, mission_id: input.scope.missionId, logical_position: input.logicalPosition, stage_id: st.id, expected_fence: st.fence, mutation_digest: b.requestDigest });
          return b;
        },
        recordConsultation: async (_tx, input) => { log.push('recordConsultation'); w.consultations += 1; return consultationFromReadOutput(input.scope, input.consultationId, input.read); },
        storeBody: async (_tx, input) => { log.push('storeBody'); const b = input.binding; const c = commitmentFixtureBody({ bodyId: b.body.id, scope: b.scope, view: b.view, stageId: b.stageId, fence: b.fence, selected: b.selected, evidence: b.evidence, sceneId: b.sceneId, title: b.title, paragraphs: b.paragraphs }); assert.equal(c.digest, b.body.digest); w.body = b; return b.body; },
        storeResult: async (_tx, input) => { log.push('storeResult'); const b = input.binding; const c = commitmentFixtureResult({ resultId: b.result.id, scope: b.scope, view: b.view, body: b.body, seal: b.seal, sceneId: b.sceneId }); assert.equal(c.digest, b.result.digest); assert.equal(b.outcome, 'fixture-success'); w.result = b; return b.result; },
        publishCaller: async (_tx, svc, input) => {
          log.push('publishCaller'); w.publishAuthority = input.authority;
          const op = w.ops[input.scope.operationId];
          assert.deepEqual(w.campaign.active, input.scope.operationId);
          const text = canonicalKnowledgeViewText(VIEW1);
          w.scenes.push({ id: op.scene_id, operation_id: op.id, sequence: 0, post_view: text, result_ref: input.result.id, prepared_ref: input.prepared.id });
          w.campaign = { view: text, scene: op.scene_id, active: null }; op.phase = 'published';
          return { view: VIEW1, passage: {}, receipt: { id: U(960), digest: HEX('9') } };
        },
        reserveContinuation: async (_tx, input) => {
          log.push('reserveContinuation');
          const row = { id: input.intentId, ownerId: input.ownerId, kind: 'continuation', state: 'reserved', originalRequest: input.requestCanonical, requestDigest: input.requestDigest, reservedOperationId: input.reservedOperationId, sourceCapture: input.sourceCapture };
          state.intents[input.intentId] = { kind: 'continuation', state: 'reserved', request_digest: input.requestDigest, original_request: input.requestCanonical, source_capture: input.sourceCapture };
          w.contInput = input; return row;
        },
        admitContinuation: async (_tx, _svc, input) => {
          log.push('admitContinuation');
          assert.equal(w.campaign.active, null);
          const cap = JSON.parse(state.intents[input.intentId].source_capture);
          assert.equal(canonicalKnowledgeViewText(cap.view), w.campaign.view, 'continuation view equals actual current view');
          const r = addOperation(state, cap.scope, cap.reservation.sceneId, cap.reservation.budgetId, input.intentId, cap.view, cap.grants);
          w.campaign.active = cap.scope.operationId; w.cap = cap; return r;
        },
      }),
      query: async (text, values) => {
        const w2 = w;
        if (text.includes('FROM fixture_operation')) { const r = w2.ops[values[0]]; return { rows: r ? [r] : [] }; }
        if (text.includes('FROM library_stage')) { const r = w2.stages[values[0]]; return { rows: r ? [r] : [] }; }
        if (text.includes('MAX(logical_position)')) return { rows: [{ n: Math.max(0, ...w2.invocations.filter((i) => i.operation_id === values[0]).map((i) => i.logical_position)) }] };
        if (text.includes('FROM fixture_invocation')) return { rows: w2.invocations.filter((i) => i.operation_id === values[0] && i.invocation_id === values[1]) };
        if (text.includes('COUNT(*)') && text.includes('fixture_consultation')) return { rows: [{ n: w2.consultations }] };
        if (text.includes('FROM fixture_campaign')) return { rows: [{ current_view: w2.campaign.view, published_scene_id: w2.campaign.scene, active_operation_id: w2.campaign.active }] };
        if (text.includes('FROM fixture_scene')) return { rows: w2.scenes.filter((x) => x.operation_id === values[0]) };
        return null;
      },
    },
  };
}
const openedRig = (hooks = worldHooks(), opts = {}) => {
  const r = rig({ extra: hooks.extra, ...opts });
  hooks.w.campaign = null;
  const origAdmit = r.env.ops.admitOpening;
  r.env.ops.admitOpening = async (tx, svc, input) => {
    const out = await origAdmit(tx, svc, input);
    const d = r.state.openData; const text = canonicalKnowledgeViewText(VIEW0);
    hooks.w.campaign = { view: text, scene: null, active: d.scope.operationId };
    return out;
  };
  return { ...r, hooks, lc: createSeedLifecycle(r.env) };
};
const openIt = async (o) => o.lc.openMission(await o.lc.reserveOpening(await o.lc.admitReference(await o.lc.reserveReference('case-1'))));

test('gap closure: admitOpening readback (real canonical view + digests) and openMission fence-0 inspectStage pass', async () => {
  const o = openedRig();
  const m = await openIt(o);
  assert.equal(m.admitted.operation.baseViewCanonical, canonicalKnowledgeViewText(VIEW0));
  assert.equal(m.admitted.stage.fence, 0);
  assert.equal(m.stage.fence, 0);
  assert.equal(m.stage.stageId, m.admitted.stage.id);
  assert.equal(m.admitted.intentState, 'admitted');
  assert.deepEqual(m.ctx.grants, o.state.openData.grants);
  assert.equal(m.ctx.budgetId, o.state.openData.budgetId);
});

test('gap closure negatives: stage fence/state/id and operation identity mismatches refuse', async () => {
  const run = (hooks) => { const o = openedRig(hooks); return openIt(o); };
  await assert.rejects(() => run(worldHooks({ stageOverride: { mission_id: U(999) } })), { code: 'admitted-stage-mismatch' });
  await assert.rejects(() => run(worldHooks({ stageOverride: { fence: 1 } })), { code: 'inspect-stage-fence-not-zero' });
  await assert.rejects(() => run(worldHooks({ snapshotOverride: { fence: 1 } })), { code: 'inspect-stage-fence-not-zero' });
  await assert.rejects(() => run(worldHooks({ snapshotOverride: { stageId: U(999) } })), { code: 'inspect-stage-id-mismatch' });
  await assert.rejects(() => run(worldHooks({ snapshotOverride: { state: 'sealed' } })), { code: 'inspect-stage-not-open' });
  await assert.rejects(() => run(worldHooks({ snapshotOverride: { pending: true } })), { code: 'inspect-stage-not-open' });
  await assert.rejects(() => run(worldHooks({ opRowOverride: { phase: 'admitting' } })), { code: 'admitted-operation-phase' });
  await assert.rejects(() => run(worldHooks({ opRowOverride: { budget_id: U(5) } })), { code: 'admitted-operation-identity-mismatch' });
  await assert.rejects(() => run(worldHooks({ opRowOverride: { base_view: '{"x":1}' } })), { code: 'corrupt' });
});

test('invoke: issue at exact fence in a managed tx, mutate outside it, verify ref and row; consult derives exact EvidenceRef', async () => {
  const o = openedRig();
  const m = await openIt(o);
  const { log, state } = o;
  const mark = log.length;
  const inv = await o.lc.invoke(m.ctx, { kind: 'create-scratch', title: 'T', body: 'B' });
  const seq = log.slice(mark).filter((l) => /^(inspectStage|tx-|issueInvocation|mutate)/.test(l));
  assert.deepEqual(seq.map((l) => l.replace(/:.*/, '')), ['inspectStage', 'tx-begin', 'issueInvocation', 'tx-end', 'mutate', 'inspectStage']);
  assert.equal(inv.logicalPosition, 1);
  assert.equal(inv.request.expectedFence, 0);
  assert.equal(inv.binding.stageId, m.stage.stageId);
  assert.equal(inv.outcome.kind, 'applied');
  assert.deepEqual(inv.outcome.artifact, inv.stageAfter.artifacts[0].artifact);
  assert.equal(inv.row.mutationDigest, inv.binding.requestDigest);
  const inv2 = await o.lc.invoke(m.ctx, { kind: 'create-scratch', title: 'T2', body: 'B2' });
  assert.equal(inv2.logicalPosition, 2);
  assert.equal(inv2.request.expectedFence, 1, 'next request issued only at the now-current fence');
  assert.notEqual(inv2.request.invocationId, inv.request.invocationId);
  assert.equal(state.maxTx, 1);

  const c = await o.lc.consult(m.ctx, { handle: HANDLE, offset: 0, length: 3, relation: 'inspiration' });
  assert.deepEqual(c.evidence, { handle: HANDLE, relation: 'inspiration', projectionId: 'markdown.v1', offset: 0, length: c.read.slice.actualLength, consultationId: c.record.consultationId, sliceSha256: fixtureSha256Hex('abc') });
  assert.equal(c.record.sliceSha256, c.read.sliceSha256);
  assert.ok(log.indexOf('mission.read') < log.lastIndexOf('recordConsultation'));
});

test('invoke refuses a non-open stage before issuing anything', async () => {
  const o = openedRig(); const m = await openIt(o);
  o.hooks.w.stages[m.scope.operationId].state = 'sealed';
  const n = o.log.length;
  await assert.rejects(() => o.lc.invoke(m.ctx, { kind: 'create-scratch', title: 'T', body: 'B' }), { code: 'invoke-stage-not-open' });
  assert.ok(!o.log.slice(n).some((l) => /issueInvocation|mutate/.test(l)));
});

test('REPRESENTATIVE LIFECYCLE (recording adapters, not storage proof): W1 -> opening -> fence 0 -> empty body/seal/result/prepared -> publish -> continuation', async () => {
  const o = openedRig();
  const { log, state, hooks } = o;
  const w = hooks.w;
  const m = await openIt(o);
  // one shared budget, one budget insert, scope ownership
  assert.equal(log.filter((l) => l === 'sql:INSERT library_fixture_budget').length, 1);
  assert.equal(state.openData.budgetId, state.refData.budgetId);
  assert.notEqual(state.openData.namespace.scopeId, state.refData.namespace.scopeId);
  // pre-effect missing-scope denial: a lifecycle with only the W1 scope cannot reserve the Story opening
  { const one = rig({ scopes: 1, extra: worldHooks().extra }); const lc1 = createSeedLifecycle(one.env); const world1 = await lc1.admitReference(await lc1.reserveReference('case-1')); const n = one.log.length;
    await assert.rejects(() => lc1.reserveOpening(world1), { code: 'scope-pool-exhausted' });
    assert.ok(!one.log.slice(n).some((l) => /^(tx-begin|createOwner|sql:INSERT|reserveOpening)/.test(l))); }

  const mark = log.length;
  const prepared = await o.lc.prepareScene(m.ctx, { title: 'Empty', paragraphs: ['one paragraph'] });
  // empty selection/evidence, exact scope/view/stage/fence/scene linkage
  assert.deepEqual(prepared.bodyBinding.selected, []);
  assert.deepEqual(prepared.bodyBinding.evidence, []);
  assert.deepEqual(prepared.bodyBinding.consultations, []);
  assert.equal(prepared.stageId, m.stage.stageId);
  assert.equal(prepared.fence, 0);
  assert.equal(prepared.bodyBinding.sceneId, state.openData.sceneId);
  const bodyCommit = commitmentFixtureBody({ bodyId: prepared.body.id, scope: m.scope, view: m.view, stageId: prepared.stageId, fence: 0, selected: [], evidence: [], sceneId: m.ctx.sceneId, title: 'Empty', paragraphs: ['one paragraph'] });
  assert.equal(prepared.body.digest, bodyCommit.digest);
  const resultCommit = commitmentFixtureResult({ resultId: prepared.result.id, scope: m.scope, view: m.view, body: prepared.body, seal: prepared.seal, sceneId: m.ctx.sceneId });
  assert.equal(prepared.result.digest, resultCommit.digest);
  assert.equal(prepared.resultBinding.outcome, 'fixture-success');
  assert.deepEqual(w.sealedBody, prepared.body, 'public seal received the exact stored body ref');
  // typed chain + ordering, one tx per store; origin only outside managed txs (stubs assert txOpen==0)
  const prep = log.slice(mark).filter((l) => /^(inspectStage|tx-|storeBody|seal|storeResult|prepareAdoption)/.test(l)).map((l) => l.replace(/:.*/, ''));
  assert.deepEqual(prep, ['inspectStage', 'tx-begin', 'storeBody', 'tx-end', 'seal', 'tx-begin', 'storeResult', 'tx-end', 'prepareAdoption']);
  assert.ok(!log.slice(mark).includes('publishCaller'), 'split: nothing published at prepareAdoption');
  const sel = await w.campaign;
  assert.equal(sel.view, canonicalKnowledgeViewText(VIEW0), 'selector/head not advanced before adoption');
  assert.equal(sel.scene, null);

  const mark2 = log.length;
  const pub = await o.lc.publishPrepared(prepared);
  assert.deepEqual(log.slice(mark2).filter((l) => /^(tx-|publishCaller)/.test(l)), ['tx-begin:library.fixture-publish', 'publishCaller', 'tx-end'], 'one caller tx per publish');
  assert.equal(w.publishAuthority.tag, 'authority', 'composed authority passed to publishFixtureCaller');
  assert.equal(pub.selectorBefore.activeOperationId, m.scope.operationId);
  assert.equal(pub.selectorAfter.currentView, canonicalKnowledgeViewText(VIEW1));
  assert.equal(pub.selectorAfter.publishedSceneId, m.ctx.sceneId);
  assert.equal(pub.selectorAfter.activeOperationId, null);
  assert.deepEqual(pub.currentView, VIEW1);
  assert.equal(pub.scene.resultRef, prepared.result.id);
  assert.equal(pub.scene.preparedRef, prepared.prepared.id);

  const mark3 = log.length;
  const cont = await o.lc.continueMission(pub);
  assert.deepEqual(log.slice(mark3).filter((l) => /^(tx-|reserveContinuation|admitContinuation)/.test(l)), ['tx-begin:library.fixture-continuation-reserve', 'reserveContinuation', 'tx-end', 'tx-begin:library.fixture-admit', 'admitContinuation', 'tx-end']);
  const ci = w.contInput; const cap = JSON.parse(ci.sourceCapture);
  assert.equal(cap.reservation.base.kind, 'continuation');
  assert.deepEqual(cap.reservation.base.view, VIEW1, 'actual prior post-view');
  assert.equal(cap.reservation.budgetId, state.openData.budgetId, 'same shared budget');
  assert.equal(cap.reservation.libraryId, state.openData.libraryId, 'same Story library');
  assert.deepEqual(cap.reservation.namespace, { storageScopeId: state.openData.namespace.scopeId, namespaceDigest: state.openData.namespace.namespaceDigest }, 'same Story scope');
  assert.notEqual(cap.scope.operationId, m.scope.operationId);
  assert.notEqual(cap.scope.missionId, m.scope.missionId);
  assert.notEqual(cap.reservation.sceneId, m.ctx.sceneId);
  assert.equal(cap.scope.campaignId, m.scope.campaignId);
  assert.deepEqual(cap.grants, state.openData.grants);
  assert.equal(ci.requestDigest, fixtureSha256Hex(ci.requestCanonical), 'digest over the tuple, not recursive');
  assert.ok(!ci.requestCanonical.includes(ci.requestDigest));
  assert.equal(cap.reservation.requestDigest, ci.requestDigest);
  assert.equal(cont.reservationCanonical, originalOperationReservation({ budgetId: cap.reservation.budgetId, scope: cap.scope, sceneId: cap.reservation.sceneId, libraryId: cap.reservation.libraryId, namespace: { scopeId: cap.reservation.namespace.storageScopeId, namespaceDigest: cap.reservation.namespace.namespaceDigest }, intentId: ci.intentId, clientKey: ci.clientKey, requestDigest: ci.requestDigest, base: { kind: 'continuation', view: VIEW1, grants: cap.grants } }).canonical);
  assert.equal(cont.stage.fence, 0);
  assert.equal(cont.ctx.view, pub.currentView);
  assert.equal(cont.key.expectedRequestDigest, ci.requestDigest);
  // overall: managed txs never nested, origin never inside one, no automatic retry of any step
  assert.equal(state.maxTx, 1);
  for (const name of ['prepareReference', 'prepareOpening', 'seal', 'prepareAdoption', 'publishCaller', 'reserveContinuation', 'admitContinuation', 'storeBody', 'storeResult']) {
    assert.equal(log.filter((l) => l === name || l.startsWith(`${name}:`)).length, name === 'prepareReference' || name === 'prepareOpening' ? 1 : 1, name);
  }
  assert.equal(log.filter((l) => l === 'sql:INSERT library_fixture_budget').length, 1);
  for (const p of state.txPolicies) assert.deepEqual(p, nativeWritePolicy(p.name));
  // negative: no re-opening a completed mission / continuing without a published source
  w.campaign.active = m.scope.operationId;
  await assert.rejects(() => o.lc.continueMission(pub), { code: 'continue-source-not-published' });
});

test('publishPrepared refuses when the selector already advanced; no publishCaller call', async () => {
  const o = openedRig(); const m = await openIt(o);
  const prepared = await o.lc.prepareScene(m.ctx, { title: 'E', paragraphs: ['p'] });
  o.hooks.w.campaign.scene = m.ctx.sceneId;
  await assert.rejects(() => o.lc.publishPrepared(prepared), { code: 'selector-advanced-before-adoption' });
  assert.ok(!o.log.includes('publishCaller'));
});

test('genesis readback requires generation exactly 1 and the exact reserved scope on member slot and version rows', async () => {
  for (const [name, memberOver] of [['generation 0', { generation: '0' }], ['generation 2', { generation: '2' }], ['wrong slot scope', { scope_id: U(900) }], ['wrong version scope', { version_scope_id: U(900) }]]) {
    const { env } = rig({ extra: { memberOver } });
    const lc = createSeedLifecycle(env);
    await assert.rejects(async () => lc.admitReference(await lc.reserveReference('case-1')), (e) => /^admitted-member-(generation-invalid|scope-mismatch)$/.test(e.code), name);
  }
  const ok = rig();
  const lc = createSeedLifecycle(ok.env);
  const admitted = await lc.admitReference(await lc.reserveReference('case-1'));
  assert.ok(admitted.members.every((m) => m.generation === '1' && m.scopeId === U(1)));
});

test('preflightOpening: one-scope pool refuses before any write; retained intent captures are accounted for', async () => {
  const one = rig({ scopes: 1 });
  const lc1 = createSeedLifecycle(one.env);
  await assert.rejects(() => lc1.preflightOpening('case-1'), { code: 'scope-pool-exhausted' });
  assert.ok(!one.log.some((l) => /^(tx-begin|createOwner|sql:INSERT|prepare)/.test(l)));
  // two scopes: passes; a retained world+story capture (resume) still preflights on a fresh lifecycle
  const two = rig({ scopes: 2 });
  await createSeedLifecycle(two.env).preflightOpening('case-1');
  const first = rig({ scopes: 2 });
  const a = createSeedLifecycle(first.env);
  const world = await a.admitReference(await a.reserveReference('case-1'));
  await a.reserveOpening(world);
  const resumed = rig({ scopes: 2, retained: first.state.intents });
  await createSeedLifecycle(resumed.env).preflightOpening('case-1');
  // retained capture in a pool that does not own its scope is refused
  const alien = rig({ scopes: 2, retained: first.state.intents });
  alien.env.namespaces = [cfg(5), cfg(6)];
  await assert.rejects(() => createSeedLifecycle(alien.env).preflightOpening('case-1'), { code: 'retained-scope-not-owned' });
});
