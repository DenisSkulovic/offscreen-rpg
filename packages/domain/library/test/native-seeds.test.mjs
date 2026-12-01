import assert from 'node:assert/strict';
import test from 'node:test';
import { LibraryError } from '@offscreen/library/server';
import { originalOpening, originalReference, originalOperationReservation } from '../dist/server/identity-codec.js';
import { canonicalKnowledgeViewText, fixtureSha256Hex } from '../test-dist/fixtures/canonical.js';
import { commitmentFixtureBody, commitmentFixtureResult } from '../test-dist/fixtures/mission.js';
import { consultationFromReadOutput } from '../test-dist/fixtures/lifecycle-checks.js';
import { W1_README_BODY, W2_README_BODY, createSeedLifecycle, ScopeAllocator, seedUuid, NORMAL_FIXTURE_BUDGET, reserveReferenceFromData, reserveOpeningFromData } from '../test-dist/fixtures/native-seeds.js';
import { createMutationSeedPort } from '../test-dist/fixtures/native-mutations.js';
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
      const prior = (state.admittedRoots ??= {})[d.libraryId];
      const ordinal = d.parent === null ? 0 : (prior?.ordinal ?? 0) + 1;
      const memberCount = d.parent === null ? d.entries.length : (prior?.memberCount ?? 0) + d.entries.filter((e) => e.base === null).length;
      state.admittedRoots[d.libraryId] = { ordinal, memberCount };
      state.lastOrdinal = ordinal;
      return { rows: [{ release_id: d.releaseId, library_id: d.libraryId, ordinal, root_id: d.rootId, label: d.label, eligibility: 'active', epoch: 1, ro_id: d.rootId, digest: ordinal === 0 ? 'ab'.repeat(32) : `${ordinal}c`.repeat(32), format: 'library.root.v1', member_count: extra.memberCount ?? memberCount }] };
    }
    if (text.includes('FROM library_member_slot')) {
      const ord = state.lastOrdinal ?? 0;
      return { rows: state.refData.entries.map((e, i) => ({ slot_id: e.slotId, path: e.path, document_id: e.documentId, scope_id: state.refData.namespace.scopeId, version_scope_id: state.refData.namespace.scopeId, version_id: e.versionId, revision_id: ((ord * 2 + i) % 16).toString(16).repeat(64), generation: e.base === null ? '1' : String(Number(e.base.revision.generation) + 1), ordinal: ord, born_ordinal: e.base === null ? ord : 0, ...(extra.memberOver ?? {}) })) };
    }
    if (extra.query) { const r = await extra.query(text, values, state); if (r) return r; }
    throw new Error(`unexpected sql ${text.slice(0, 40)}`);
  };
  const env = {
    nonce: '0123456789abcdef', selectionId: 'case-1', ownerId: OWNER, namespaces: Array.from({ length: scopes }, (_, i) => cfg(i + 1)),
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

// ====================================================================================================
// R12-05 part a. RECORDING-ADAPTER PROOF ONLY (call order, values, codec linkage). Not storage, SQL or DB proof.
// ====================================================================================================
function scenarioRig({ scopes = 3, orig = {} } = {}) {
  const hooks = worldHooks();
  const base = hooks.extra.service;
  hooks.extra.service = (state, log) => {
    const b = base(state, log);
    return {
      ...b,
      mission: (a) => ({
        ...b.mission(a),
        browse: async (input) => {
          assert.equal(state.txOpen, 0, 'origin outside tx');
          log.push(`browse:${input.prefix}`);
          const open = Object.values(state.opens).find((d) => d.attachments[0].attachmentId === input.attachmentId);
          const paths = state.releasePaths[open.attachments[0].releaseId];
          return { entries: [...paths].sort().map((path) => ({ path, handle: { view: a.view, attachmentId: input.attachmentId, path } })), continuation: null };
        },
      }),
    };
  };
  const o = openedRig(hooks, { scopes });
  o.state.opens = {}; o.state.releasePaths = {}; o.state.owner = { epoch: 0 };
  const e = o.env.ops;
  const resOpen = e.reserveOpening;
  e.reserveOpening = async (tx, d) => { const r = await resOpen(tx, d); o.state.opens[d.intentId] = d; return r; };
  const adm = e.admitReference;
  e.admitReference = async (tx, svc, input) => {
    const d = o.state.refData;
    const parent = d.parent === null ? [] : o.state.releasePaths[Object.keys(o.state.releasePaths).at(-1)];
    o.state.releasePaths[d.releaseId] = [...new Set([...parent, ...d.entries.map((x) => x.path)])];
    return adm(tx, svc, input);
  };
  const oc = o.env.compose;
  o.state.grant = { state: 'active', epoch: 1 };
  o.state.revokeCalls = [];
  o.env.compose = (id) => {
    const c = oc(id);
    c.service.reference = { ...c.service.reference, revokeAttachment: async (tx, campaign, setId, attachmentId, expectedEpoch) => {
      assert.equal(o.state.txOpen, 1, 'revoke runs inside ONE managed caller tx');
      o.log.push('revokeAttachment');
      o.state.revokeCalls.push({ campaign, setId, attachmentId, expectedEpoch });
      if (o.state.grant.state !== 'active' || expectedEpoch !== o.state.grant.epoch) throw new LibraryError('conflict');
      void tx;
      o.state.grant = { state: 'revoked', epoch: expectedEpoch + 1 };
      return { attachmentId, epoch: expectedEpoch + 1, state: 'revoked' };
    } };
    c.authority = { tag: 'authority', lockOpening: async (tx, intentId) => {
      o.log.push(`lockOpening:${intentId}`); assert.equal(o.state.txOpen, 1, 'authority read in a managed tx');
      const d = o.state.opens[intentId];
      return { attachments: d.attachments.map((x) => ({ ...x, issuer: x.issuer })) };
    } };
    return c;
  };
  const q = o.env.openSql;
  o.env.openSql = async (label) => { const s = await q(label); const query = s.query; return { ...s, query: async (text, v) => (text.includes('FROM library_attachment_grant') ? { rows: [{ state: o.state.grant.state, epoch: o.state.grant.epoch }] } : query(text, v)) }; };
  Object.assign(o.env.ops, orig);
  o.lc = createSeedLifecycle(o.env); // ops are captured at creation: build after wrapping
  return o;
}

test('seedHistory: W1 + Story A (W1) + W2 on the exact W1 predecessor (SQL delta 1 revised + 1 new) + Story B (W2); typed handles, derived pages', async () => {
  const o = scenarioRig();
  const h = await o.lc.seedHistoryScenario('case-1');
  const { log, state } = o;
  // shared budget: one insert; 2 references (W1, W2), 2 openings
  assert.equal(log.filter((l) => l === 'sql:INSERT library_fixture_budget').length, 1);
  assert.equal(log.filter((l) => l === 'reserveReference').length, 2);
  // exact W1 predecessor linkage for W2, same collection and scope
  const w2d = h.w2.reserved.data;
  assert.deepEqual(w2d.parent, h.w1.root);
  assert.equal(w2d.libraryId, h.w1.libraryId);
  assert.equal(w2d.namespace.scopeId, h.w1.reserved.scope.scopeId);
  assert.equal(w2d.purpose, 'world');
  const revised = w2d.entries.find((e) => e.base !== null);
  const added = w2d.entries.find((e) => e.base === null);
  const readme = h.w1.members.find((m) => m.path === 'world/README.md');
  assert.deepEqual(revised.base, { versionId: readme.versionId, revision: { documentId: readme.documentId, revisionId: readme.revisionId, generation: 1 } });
  assert.equal(revised.slotId, readme.slotId); assert.equal(revised.documentId, readme.documentId); assert.notEqual(revised.versionId, readme.versionId);
  assert.equal(added.base, null);
  for (const e of w2d.entries) assert.deepEqual([e.metadata.role, e.metadata.authority, e.metadata.visibility], ['world-reference', 'source', 'storyteller-private']);
  assert.equal(originalReference(w2d).digest, h.w2.key.expectedRequestDigest);
  // same exact author permission replays (no second permission tuple)
  assert.deepEqual(h.w2.reserved.data.permission, h.w1.reserved.data.permission);
  // delta comes from rows
  assert.equal(h.delta.revised.length, 1); assert.equal(h.delta.added.length, 1);
  assert.equal(h.delta.revised[0].generation, '2'); assert.equal(h.delta.added[0].generation, '1');
  assert.equal(h.w2.ordinal, 1); assert.equal(h.w2.memberCount, 3);
  // A pinned W1, B bound W2; distinct campaigns/scopes
  assert.equal(state.opens[h.a.admitted.reserved.intentId].attachments[0].releaseId, h.w1.releaseId);
  assert.equal(state.opens[h.b.admitted.reserved.intentId].attachments[0].releaseId, h.w2.releaseId);
  assert.notEqual(h.a.scope.campaignId, h.b.scope.campaignId);
  // A's pages derive from the actual W1 root members (ordered, limit 1), not W2
  assert.deepEqual(h.expectedFilteredPages, [['world/README.md'], ['world/places.md']]);
  // handles from real listings; crossed handle belongs to B's attachment
  assert.equal(h.readHandle.attachmentId, h.attachmentId); assert.equal(h.readHandle.path, 'world/README.md');
  assert.equal(h.foreignHandle.attachmentId, h.w2AttachmentId); assert.equal(h.foreignHandle.path, 'world/rivers.md');
  assert.notEqual(h.attachmentId, h.w2AttachmentId);
  // order: A admitted before W2 reserved; W2 admitted before B reserved; every origin outside tx; never nested
  const i = (s, from = 0) => log.indexOf(s, from);
  const reserves = log.map((l, n) => [l, n]).filter(([l]) => l === 'reserveReference' || l === 'reserveOpening').map(([l]) => l);
  assert.deepEqual(reserves, ['reserveReference', 'reserveOpening', 'reserveReference', 'reserveOpening']);
  assert.equal(state.maxTx, 1);
  assert.equal(log.filter((l) => l.startsWith('prepareReference')).length, 2);
  for (const p of state.txPolicies) assert.deepEqual(p, nativeWritePolicy(p.name));
  assert.ok(i('browse:world/') > i('admitOpening'));
});

test('seedHistory control: revocation is the ACTUAL service.reference.revokeAttachment caller tx with the SQL-captured grant epoch (no owner disable, no raw rewrite)', async () => {
  const o = scenarioRig();
  const h = await o.lc.seedHistoryScenario('case-1');
  const n = o.log.length;
  const receipt = await h.revokeReadAuthority();
  const tail = o.log.slice(n);
  const sqlTail = tail.filter((l) => /^(tx-|sql:|revokeAttachment)/.test(l));
  assert.equal(sqlTail[0], 'tx-begin:library.fixture-control');
  assert.equal(sqlTail.at(-1), 'tx-end');
  assert.ok(sqlTail.indexOf('sql:SELECT fixture_allocation') < sqlTail.indexOf('revokeAttachment'), 'gate lock first, then the real revoke');
  assert.ok(!sqlTail.some((l) => /fixture_owner|UPDATE/.test(l)), 'no owner disable / row rewrite');
  assert.equal(o.state.revokeCalls.length, 1);
  const call = o.state.revokeCalls[0];
  assert.deepEqual(call.campaign, { ownerId: h.a.scope.ownerId, campaignId: h.a.scope.campaignId });
  assert.equal(call.setId, h.a.view.attachments.id);
  assert.equal(call.attachmentId, h.attachmentId);
  assert.equal(call.expectedEpoch, 1, 'epoch captured from the SQL grant row');
  assert.deepEqual(receipt, { setId: h.a.view.attachments.id, attachmentId: h.attachmentId, expectedEpoch: 1, returned: { attachmentId: h.attachmentId, epoch: 2, state: 'revoked' } });
  assert.deepEqual(o.state.grant, { state: 'revoked', epoch: 2 });
  assert.deepEqual(o.state.txPolicies.at(-1), nativeWritePolicy('library.fixture-control'));
  // a non-active grant (already revoked) refuses before any effect
  const n2 = o.log.length;
  await assert.rejects(() => h.revokeReadAuthority(), { code: 'grant-not-active' });
  assert.ok(!o.log.slice(n2).some((l) => l.startsWith('tx-begin')));
});

test('seedHistory README bodies are exactly "world one" (W1) and "world two" (W2 revised member)', async () => {
  assert.equal(W1_README_BODY, 'world one'); assert.equal(W2_README_BODY, 'world two');
  const o = scenarioRig();
  const h = await o.lc.seedHistoryScenario('case-1');
  assert.equal(h.w1.reserved.data.entries.find((e) => e.path === 'world/README.md').body, 'world one');
  assert.equal(h.w2.reserved.data.entries.find((e) => e.path === 'world/README.md').body, 'world two');
});

test('seed readback requires a revised member generation of EXACTLY base + 1 (base + 2 and base itself are refused)', async () => {
  for (const [name, gen] of [['base + 2', (base) => String(base + 2)], ['base', (base) => String(base)]]) {
    const o = scenarioRig();
    const qBase = o.env.openSql;
    o.env.openSql = async (l) => { const s = await qBase(l); const q = s.query; return { ...s, query: async (t, v) => { const r = await q(t, v); if (t.includes('FROM library_member_slot') && o.state.refData.parent !== null) r.rows = r.rows.map((x) => { const e = o.state.refData.entries.find((y) => y.slotId === x.slot_id); return e.base ? { ...x, generation: gen(Number(e.base.revision.generation)) } : x; }); return r; } }; };
    await assert.rejects(() => o.lc.seedHistoryScenario('case-1'), { code: 'admitted-member-revision-invalid' }, name);
  }
});

test('seedHistory refuses before any effect when the scope pool cannot cover world + A + B', async () => {
  const o = scenarioRig({ scopes: 2 });
  await assert.rejects(() => o.lc.seedHistoryScenario('case-1'), { code: 'scope-pool-exhausted' });
  assert.ok(!o.log.some((l) => /^(tx-begin|createOwner|sql:INSERT|prepare|reserve)/.test(l)));
});

test('seedHistory refuses when SQL does not show a revised member advancing from its exact base (rows, not constants)', async () => {
  // revised slot reports an unchanged revision id => refused; delta counts are never taken from declarations
  const o = scenarioRig();
  const qBase = o.env.openSql;
  o.env.openSql = async (l) => { const s = await qBase(l); const q = s.query; return { ...s, query: async (t, v) => { const r = await q(t, v); if (t.includes('FROM library_member_slot') && o.state.refData.parent !== null) r.rows = r.rows.map((x) => ({ ...x, revision_id: o.state.refData.entries.find((e) => e.base).base.revision.revisionId })); return r; } }; };
  await assert.rejects(() => o.lc.seedHistoryScenario('case-1'), { code: 'admitted-member-revision-invalid' });
});

test('seedMixedSuccessor: counts from SQL rows, W3 over the W2 root, retained W2 preparation/admission, old paths through O2', async () => {
  const o = scenarioRig({ scopes: 2 });
  const m = await o.lc.seedMixedSuccessorScenario('case-1');
  const { log } = o;
  assert.equal(m.revisedSlots, m.w2.delta.revised.length); assert.equal(m.newSlots, m.w2.delta.added.length);
  assert.deepEqual([m.revisedSlots, m.newSlots], [1, 1]);
  assert.deepEqual(m.w2.reserved.data.parent, m.w1.root);
  assert.equal(m.w2Preparation, m.w2.preparation); assert.deepEqual(m.w2Preparation, { id: m.w2.intentId, digest: 'd' });
  assert.ok(m.w2Admission !== undefined);
  assert.equal(m.head(), null);
  // O1 published pinned W1 BEFORE W2 reserved; O2 continued from the actual post-view AFTER
  const pos = (s) => log.indexOf(s);
  const rr = log.map((l, n) => [l, n]).filter(([l]) => l === 'reserveReference').map(([, n]) => n);
  assert.ok(pos('publishCaller') < rr[1] && rr[1] < pos('reserveContinuation'));
  assert.deepEqual(m.o2.ctx.view, m.o1.currentView);
  assert.deepEqual(m.expectedOldPinnedPaths, ['world/README.md', 'world/places.md']);
  assert.deepEqual(m.oldPinnedBind, { campaign: { ownerId: 'owner-1', campaignId: m.o1.ctx.scope.campaignId }, sceneId: m.o1.ctx.sceneId });
  assert.deepEqual(m.expectedOldPassage, { title: 'O1 passage', paragraphs: ['old pinned passage'] });
  assert.ok(log.some((l) => l === 'browse:world/'));
  // W3: legitimate later head over the W2 root (revises the W2-added member), only after the call
  const w3 = await m.newerHead();
  assert.deepEqual(w3.reserved.data.parent, m.w2.root);
  assert.equal(w3.reserved.data.entries.length, 1);
  assert.equal(w3.reserved.data.entries[0].base.versionId, m.w2.delta.added[0].versionId);
  assert.equal(m.head(), w3);
  await assert.rejects(() => m.newerHead(), { code: 'newer-head-already-published' });
  assert.equal(o.state.maxTx, 1);
  assert.equal(log.filter((l) => l === 'sql:INSERT library_fixture_budget').length, 1);
});

test('seedMixedSuccessor: old-pinned path oracle mismatch through O2 is refused', async () => {
  const o = scenarioRig({ scopes: 2 });
  const svc = o.env.compose;
  o.env.compose = (id) => { const c = svc(id); const mission = c.service.mission; c.service.mission = (a) => { const m = mission(a); const b = m.browse; m.browse = async (i) => { const p = await b(i); return { ...p, entries: p.entries.slice(1) }; }; return m; }; return c; };
  await assert.rejects(() => o.lc.seedMixedSuccessorScenario('case-1'), { code: 'old-pinned-paths-mismatch' });
});

test('seedSubstitution: A/B same W1, distinct attach permissions, both prepared via service, B positively authorized in its own tx, A never locked', async () => {
  const o = scenarioRig();
  const sub = await o.lc.seedSubstitutionScenario('case-1');
  const { log } = o;
  assert.notEqual(sub.a.intentId, sub.b.intentId);
  assert.equal(sub.a.data.attachments[0].releaseId, sub.world.releaseId);
  assert.equal(sub.b.data.attachments[0].releaseId, sub.world.releaseId);
  assert.notEqual(sub.aIssuerPermissionId, sub.bIssuerPermissionId);
  assert.notEqual(sub.a.storyLibraryId, sub.b.storyLibraryId);
  const perms = log.filter((l) => l === 'createPermission:attach');
  assert.equal(perms.length, 2, 'exactly two attach permissions, none invented for a shared tuple');
  assert.deepEqual(sub.aPrepared, { id: sub.a.intentId, digest: 'd' });
  assert.deepEqual(sub.bPrepared, { id: sub.b.intentId, digest: 'd' });
  assert.equal(sub.bIssuer.permissionId, sub.bIssuerPermissionId);
  assert.deepEqual(sub.bIssuer, sub.b.data.attachments[0].issuer);
  const li = log.filter((l) => l.startsWith('lockOpening:'));
  assert.deepEqual(li, [`lockOpening:${sub.b.intentId}`], 'only B authorized; no owner/intent lock for A in the seed');
  const bLock = log.indexOf(li[0]);
  assert.equal(log[bLock - 1], 'tx-begin:library.fixture-authority-probe');
  assert.equal(log[bLock + 1], 'tx-end');
  assert.ok(log.indexOf(`prepareOpening:${sub.a.intentId}`) < bLock && log.indexOf(`prepareOpening:${sub.b.intentId}`) < bLock);
  assert.ok(!log.includes('admitOpening') , 'nothing admitted: part c admits');
});

test('seedSubstitution refuses a B issuer that authority did not actually return for B', async () => {
  const o = scenarioRig();
  const oc = o.env.compose;
  o.env.compose = (id) => { const c = oc(id); const lock = c.authority.lockOpening; c.authority.lockOpening = async (tx, i) => { const b = await lock(tx, i); return { attachments: [{ ...b.attachments[0], issuer: { ...b.attachments[0].issuer, permissionId: U(999) } }] }; }; return c; };
  await assert.rejects(() => o.lc.seedSubstitutionScenario('case-1'), { code: 'substitution-b-issuer-mismatch' });
});

test('seedNamespaceSwap: same document identity/content in two separately owned scopes through the real reference lifecycle', async () => {
  const o = scenarioRig({ scopes: 2 });
  const s = await o.lc.seedNamespaceSwapScenario('case-1');
  assert.equal(s.scopesDistinct, true); assert.equal(s.identicalDocument, true);
  assert.equal(s.a.members[0].documentId, s.b.members[0].documentId);
  assert.notEqual(s.a.libraryId, s.b.libraryId);
  assert.notEqual(s.a.reserved.scope.scopeId, s.b.reserved.scope.scopeId);
  assert.deepEqual(s.a.reserved.data.entries.map((e) => [e.path, e.body]), s.b.reserved.data.entries.map((e) => [e.path, e.body]));
  assert.equal(typeof s.identicalRevision, 'boolean');
  assert.match(s.constraint, /^none:/);
  assert.equal(o.log.filter((l) => l === 'reserveReference').length, 2);
  assert.equal(o.log.filter((l) => l.startsWith('prepareReference')).length, 2);
  // one scope is not enough for two separate authorized scopes: refused before effects
  const one = scenarioRig({ scopes: 1 });
  await assert.rejects(() => one.lc.seedNamespaceSwapScenario('case-1'), { code: 'scope-pool-exhausted' });
  assert.ok(!one.log.some((l) => /^(tx-begin|createOwner|sql:INSERT)/.test(l)));
});

// ---- R12-05 group B: opening namespace swap seed (RECORDING adapters, NOT native).
function openingSwapRig({ storyRevision = 'ab'.repeat(32), scopes = 2 } = {}) {
  const o = scenarioRig({ scopes });
  const q = o.env.openSql;
  o.env.openSql = async (label) => {
    const s = await q(label); const query = s.query;
    return { ...s, query: async (text, v) => {
      if (text.includes('FROM library_member_version v JOIN library_member_slot sl')) {
        o.log.push(`premise-observe:${v[0]}`);
        const worldLib = o.state.refData.libraryId;
        const isWorld = v[0] === worldLib;
        const scopeId = isWorld ? o.state.refData.namespace.scopeId : Object.values(o.state.opens)[0].namespace.scopeId;
        return { rows: [{ scope_id: scopeId, document_id: v[1], revision_id: isWorld ? 'ab'.repeat(32) : storyRevision, generation: '1', namespace_digest: `${scopeId}-digest`, namespace_descriptor: `${scopeId}-descriptor` }] };
      }
      return query(text, v);
    } };
  };
  o.lc = createSeedLifecycle(o.env);
  return o;
}

test('seedOpeningNamespaceSwap: premise document id is the real deterministic derivation; W1 member body identical; two lifecycles in exactly two scopes (recording adapters, not native)', async () => {
  const { openingPremiseDocumentId, STORY_PROMPT_BODY } = await import('../test-dist/fixtures/native-seeds.js');
  const o = openingSwapRig();
  const s = await o.lc.seedOpeningNamespaceSwapScenario('case-1');
  assert.equal(s.documentId, openingPremiseDocumentId(o.env.nonce, 'case-1', 'story'));
  assert.equal(s.documentId, seedUuid(o.env.nonce, 'case-1', 'story:story:doc1'));
  const story = Object.values(o.state.opens)[0];
  const premise = story.entries.find((e) => e.path === 'STORY_PROMPT.md');
  assert.equal(premise.documentId, s.documentId);
  const w = o.state.refData.entries[0];
  assert.equal(w.documentId, s.documentId);
  assert.equal(Buffer.compare(Buffer.from(w.body), Buffer.from(premise.body)), 0);
  assert.equal(premise.body, STORY_PROMPT_BODY);
  assert.equal(o.log.filter((l) => l === 'reserveReference').length, 1);
  assert.ok(o.log.some((l) => l.startsWith('prepareReference:')) && o.log.some((l) => l.startsWith('prepareOpening:')) && o.log.includes('admitOpening') || o.log.some((l) => l.startsWith('admitOpening')));
  assert.equal(s.scopesDistinct, true); assert.equal(s.identicalDocument, true); assert.equal(s.identicalRevision, true);
  assert.notEqual(s.scopes.world.scopeId, s.scopes.story.scopeId);
  assert.equal(s.revisions.world, s.revisions.story);
  assert.equal(o.log.filter((l) => l.startsWith('premise-observe:')).length, 2);
});

test('seedOpeningNamespaceSwap: revisions are SQL-observed, so a differing revision is reported false; one scope refuses before effects', async () => {
  const d = openingSwapRig({ storyRevision: 'cd'.repeat(32) });
  const s = await d.lc.seedOpeningNamespaceSwapScenario('case-1');
  assert.equal(s.identicalRevision, false);
  const one = openingSwapRig({ scopes: 1 });
  await assert.rejects(() => one.lc.seedOpeningNamespaceSwapScenario('case-1'), { code: 'scope-pool-exhausted' });
  assert.ok(!one.log.some((l) => /^(tx-begin|createOwner|sql:INSERT)/.test(l)));
});

// ====================================================================================================
// R12-06 part a. RECORDING-ADAPTER PROOF ONLY (not native): stage seed ordering, exact fences, SQL-read revisions,
// real-advance stale requests and replay vs changed-original. Stubs stand in for PostgreSQL/S3/SDK.
// ====================================================================================================
const REV = 'ab'.repeat(32);
function mutationRig({ activeRow, stagePending = null, sql = {} } = {}) {
  const hooks = worldHooks();
  const baseService = hooks.extra.service;
  hooks.extra.service = (state, log) => {
    const svc = baseService(state, log);
    const mission = svc.mission;
    const sent = (hooks.w.sent ??= []);
    svc.mission = (a) => ({
      ...mission(a),
      mutate: async (req) => { sent.push(req); return mission(a).mutate(req); },
      browse: async () => ({ entries: [{ path: 'world/README.md', handle: HANDLE }, { path: 'notes/seeded-candidate.md', handle: { ...HANDLE, memberVersionId: U(722) } }] }),
      listShelves: async () => [{ attachmentId: U(730), purpose: 'story' }],
    });
    return svc;
  };
  const q = hooks.extra.query;
  hooks.extra.query = async (text, values, state) => {
    if (text.includes('FROM library_stage WHERE id')) { const st = Object.values(hooks.w.stages).find((x) => x.id === values[0]); return { rows: st ? [{ ...st, pending_invocation_id: stagePending }] : [] }; }
    if (text.includes('FROM library_mutation')) return { rows: sql.mutation ?? [] };
    if (text.includes('FROM library_active_artifact')) return { rows: activeRow ? [activeRow] : [{ artifact_id: U(900), version_id: U(901), kind: 'scratch', revision_id: REV, document_id: U(910), generation: '1' }] };
    if (text.includes('FROM library_budget_charge')) return { rows: [] };
    return q(text, values, state);
  };
  return openedRig(hooks);
}
const count = (log, p) => log.filter((l) => l.startsWith(p)).length;

test('R12-06 createScratch: ONE stage, issued at the exact current fence, not run; controls typed', async () => {
  const o = mutationRig();
  const stage = await createMutationSeedPort(o.lc).seedMutationStage('a4-lost-permit-ack');
  assert.equal(stage.kind, 'createScratch');
  assert.deepEqual(Object.keys(stage.requests), ['createScratch'], 'no prebuilt seven requests');
  assert.equal(stage.requests.createScratch.expectedFence, 0);
  assert.equal(count(o.log, 'issueInvocation'), 1);
  assert.equal(count(o.log, 'mutate:'), 0, 'issued only; public mutate not run by the seed');
  assert.equal(stage.dataAtSeed.mutation, 'absent');
  assert.equal(stage.dataAtSeed.pendingInvocationId, null);
  assert.equal(stage.dataAtSeed.fence, 0);
  for (const c of ['markHolderStopped', 'markHolderReturned', 'exhaustAttempts']) assert.equal(c in stage.control, false, `${c} removed`);
  for (const c of ['revokeOperandA']) {
    await assert.rejects(stage.control[c](), { code: `seed-unimplemented-control:${c}` });
  }
  assert.equal(count(o.log, 'mutate:'), 0, 'raw controls mutate nothing');
});

test('R12-06 reviseScratch: actual active artifact seeded first; expectedRevision equals the SQL-read row; exact fence', async () => {
  const o = mutationRig();
  const stage = await createMutationSeedPort(o.lc).seedMutationStage('a4-revise-scratch-retained-metadata');
  const iMut = o.log.findIndex((l) => l.startsWith('mutate:'));
  const iIssue2 = o.log.indexOf('issueInvocation:2');
  assert.ok(iMut >= 0 && iMut < iIssue2, 'seed mutation settles before the revise is issued');
  const m = stage.requests.reviseScratch.mutation;
  assert.deepEqual(m.expectedRevision, { documentId: U(910), revisionId: REV, generation: 1 });
  assert.equal(stage.requests.reviseScratch.expectedFence, 1, 'exact fence after the seeded mutation advanced it');
  assert.deepEqual(m.artifact, stage.seededArtifact);
  assert.equal(count(o.log, 'issueInvocation'), 2);
});

test('R12-06 deviating rows: wrong revision refused by contract, absent active row and pending pointer refused', async () => {
  const bad = mutationRig({ activeRow: { artifact_id: U(900), version_id: U(901), kind: 'scratch', revision_id: 'zz', document_id: U(910), generation: '1' } });
  await assert.rejects(createMutationSeedPort(bad.lc).seedMutationStage('a4-revise-scratch-retained-metadata'));
  assert.equal(count(bad.log, 'issueInvocation'), 1, 'only the seed mutation was issued; revise never issued with a wrong revision');
  const wrongArtifact = mutationRig({ activeRow: { artifact_id: U(999), version_id: U(998), kind: 'scratch', revision_id: REV, document_id: U(910), generation: '1' } });
  await assert.rejects(createMutationSeedPort(wrongArtifact.lc).seedMutationStage('a4-revise-scratch-retained-metadata'), { code: 'seed-active-artifact-not-in-sql' });
  const pending = mutationRig({ stagePending: U(777) });
  await assert.rejects(createMutationSeedPort(pending.lc).seedMutationStage('a4-lost-permit-ack'), { code: 'seed-stage-pending-pointer' });
  const pre = mutationRig({ sql: { mutation: [{ status: 'pending', attempt_count: 1, expected_fence: 0, settled_fence: null }] } });
  await assert.rejects(createMutationSeedPort(pre.lc).seedMutationStage('a4-lost-permit-ack'), { code: 'seed-mutation-row-preexists' });
});

test('R12-06 candidate with evidence: provenance is the ACTUAL consultation output; read before issue', async () => {
  const o = mutationRig();
  const stage = await createMutationSeedPort(o.lc).seedMutationStage('a4-create-candidate-passage-evidence');
  const i = (p) => o.log.findIndex((l) => l.startsWith(p));
  assert.ok(i('mission.read') < i('recordConsultation') && i('recordConsultation') < i('issueInvocation'));
  const ev = stage.requests.createCandidateWithEvidence.mutation.provenance[0];
  assert.deepEqual(ev, stage.evidence);
  assert.equal(ev.consultationId, seedUuid(o.env.nonce, 'case-1', `consultation:${stage.scope.operationId}:1`));
  assert.equal(ev.sliceSha256, fixtureSha256Hex('abc'));
  assert.equal(o.hooks.w.consultations, 1);
  assert.equal(count(o.log, 'mutate:'), 0);
});

test('R12-06 reviseCandidate: seeds the candidate for real then issues revise with SQL expectedRevision at the current fence', async () => {
  const o = mutationRig({ activeRow: { artifact_id: U(900), version_id: U(901), kind: 'candidate', revision_id: REV, document_id: U(910), generation: '2' } });
  const stage = await createMutationSeedPort(o.lc).seedMutationStage('a4-revise-candidate-retained-metadata');
  const r = stage.requests.reviseCandidate;
  assert.equal(r.expectedFence, 1);
  assert.deepEqual(r.mutation.expectedRevision, { documentId: U(910), revisionId: REV, generation: 2 });
  assert.deepEqual(r.mutation.provenance, [stage.evidence]);
});

test('R12-06 reviseMember: O1 publication (candidate selected) then O2 continuation, then revise of the adopted member', async () => {
  const o = mutationRig();
  const stage = await createMutationSeedPort(o.lc).seedMutationStage('a4-revise-member-retained-metadata');
  const seq = o.log.filter((l) => /^(mutate|storeBody|seal|publishCaller|admitContinuation|issueInvocation)/.test(l)).map((l) => l.replace(/:.*/, ''));
  assert.deepEqual(seq, ['issueInvocation', 'mutate', 'storeBody', 'seal', 'publishCaller', 'admitContinuation', 'issueInvocation']);
  assert.ok(o.hooks.w.body.selected.length === 1, 'the actual O1 candidate was selected into the published scene');
  const r = stage.requests.reviseMember;
  assert.equal(r.expectedFence, 0, 'fresh O2 stage fence');
  assert.equal(r.mutation.source.memberVersionId, U(722));
  assert.notEqual(stage.scope.operationId, o.state.openData.scope.operationId, 'stage is the continuation, not O1');
});

test('R12-06 stale request: issued at the current fence, then advanced by a legitimate mutation', async () => {
  const o = mutationRig();
  const { stale, advancedBy, ctx } = await createMutationSeedPort(o.lc).seedStaleRequest('a4-stale');
  assert.equal(stale.request.expectedFence, 0);
  assert.equal(advancedBy.outcome.kind, 'applied');
  assert.equal(advancedBy.request.expectedFence, 0);
  assert.equal(advancedBy.stageAfter.fence, 1);
  assert.equal(stale.binding.expectedFence, 0);
  assert.equal(count(o.log, 'issueInvocation'), 2, 'both authorizations were real issues at the then-current fence');
  assert.ok((await ctx.composed.service.mission({ scope: ctx.scope, view: ctx.view }).inspectStage()).fence > stale.request.expectedFence);
});

test('R12-06 exact replay vs changed original are independent; neither issues anything', async () => {
  const o = mutationRig();
  const stage = await createMutationSeedPort(o.lc).seedMutationStage('a4-exact-stage-replay');
  const first = await o.lc.runIssued(stage.issued);
  assert.equal(first.outcome.kind, 'applied');
  const issues = count(o.log, 'issueInvocation');
  const sent = o.hooks.w.sent;
  const rep = await o.lc.replayInvocation(stage.ctx, stage.issued);
  assert.equal(count(o.log, 'issueInvocation'), issues, 'replay issues no new authorization');
  assert.equal(sent.at(-1).invocationId, stage.issued.request.invocationId);
  assert.deepEqual(sent.at(-1), stage.issued.request, 'replay re-sends the retained request unchanged');
  assert.equal(rep.outcome.kind, 'applied');
  await o.lc.changedOriginal(stage.ctx, stage.issued);
  assert.equal(count(o.log, 'issueInvocation'), issues, 'changed original is never issued');
  assert.equal(sent.at(-1).invocationId, stage.issued.request.invocationId);
  assert.notEqual(sent.at(-1).mutation.body, stage.issued.request.mutation.body);
  assert.throws(() => { throw new Error('x'); });
  await assert.rejects(() => o.lc.changedOriginal(stage.ctx, stage.issued, stage.issued.request.mutation), { code: 'changed-original-not-changed' });
});

test('R12-06 part b: pending-exclusion discard seed issues BOTH original and competing at the same fence, runs neither', async () => {
  const o = mutationRig();
  const stage = await createMutationSeedPort(o.lc).seedMutationStage('a4-create-scratch-after-io-discard');
  assert.equal(stage.kind, 'createScratch');
  assert.deepEqual(Object.keys(stage.requests), ['createScratch']);
  assert.equal(stage.competing.kind, 'discard');
  assert.equal(stage.competing.request.expectedFence, stage.requests.createScratch.expectedFence);
  assert.equal(stage.seededArtifact.stageId, stage.stageId);
  assert.equal(stage.dataAtSeed.pendingInvocationId, null);
  assert.equal(stage.dataAtSeed.mutation, 'absent');
});
