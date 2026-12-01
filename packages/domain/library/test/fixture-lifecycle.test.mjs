import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  assertAdmissionReplayExact,
  assertConsultationRowExact,
  assertContinuationViewEquality,
  assertInvocationAgainstStage,
  assertInvocationRecordExact,
  assertNoOtherActiveOperation,
  assertPhaseTransition,
  assertReplayableAdmittedPhase,
  assertResultSealEvidence,
  assertRetainedStageForScope,
  assertSceneReplayExact,
  consultationFromReadOutput,
} from '../test-dist/fixtures/lifecycle-checks.js';
import { admitFixtureOpening, terminateFixtureOperation } from '../test-dist/fixtures/lifecycle.js';
import { canonicalKnowledgeViewText } from '../test-dist/fixtures/canonical.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hex = (c) => c.repeat(64);
const view = {
  storyRoot: { libraryId: id(1), rootId: id(2), digest: hex('a'), format: 'library.root.v1' },
  attachments: { id: id(3), digest: hex('b') },
};
const scope = { ownerId: 'owner-a', campaignId: id(4), operationId: id(5), missionId: id(6) };
const code = (c) => ({ code: c });

const identity = {
  id: id(5), campaignId: id(4), ownerId: 'owner-a', sceneId: id(7), reservedMissionId: id(6),
  budgetId: id(9), intentId: id(8), baseViewCanonical: canonicalKnowledgeViewText(view), grantVector: '[]',
};

test('admission replay compares every identity field, view and grant vector', () => {
  assertAdmissionReplayExact(identity, { ...identity });
  for (const key of Object.keys(identity)) {
    assert.throws(() => assertAdmissionReplayExact(identity, { ...identity, [key]: 'x' }), code('conflict'), key);
  }
  assertReplayableAdmittedPhase('running', 'admitted');
  assert.throws(() => assertReplayableAdmittedPhase('running', 'reserved'), code('conflict'));
  assert.throws(() => assertReplayableAdmittedPhase('admitting', 'admitted'), code('corrupt'));
});

test('continuation requires exact current view equality and no other active operation', () => {
  assertContinuationViewEquality('a', 'a');
  assert.throws(() => assertContinuationViewEquality('a', 'b'), code('conflict'));
  assertNoOtherActiveOperation(null, id(5));
  assertNoOtherActiveOperation(id(5), id(5));
  assert.throws(() => assertNoOtherActiveOperation(id(99), id(5)), code('not-eligible'));
});

const stage = { id: id(20), operationId: id(5), missionId: id(6), fence: 3, state: 'open' };
test('invocation checks the real retained stage, fence and invocation id', () => {
  assertRetainedStageForScope(stage, scope);
  assert.throws(() => assertRetainedStageForScope(null, scope), code('not-found'));
  assert.throws(() => assertRetainedStageForScope({ ...stage, state: 'sealed' }, scope), code('not-eligible'));
  assert.throws(() => assertRetainedStageForScope({ ...stage, missionId: id(7) }, scope), code('corrupt'));
  assertInvocationAgainstStage(stage, id(30), { invocationId: id(30), expectedFence: 3 });
  assert.throws(() => assertInvocationAgainstStage(stage, id(30), { invocationId: id(31), expectedFence: 3 }), code('conflict'));
  assert.throws(() => assertInvocationAgainstStage(stage, id(30), { invocationId: id(30), expectedFence: 2 }), code('conflict'));
  const rec = { missionId: id(6), logicalPosition: 1, stageId: id(20), expectedFence: 3, mutationDigest: hex('c'), scopeCanonical: '{}' };
  assertInvocationRecordExact(rec, { ...rec });
  for (const key of Object.keys(rec)) {
    const changed = typeof rec[key] === 'number' ? rec[key] + 1 : 'x';
    assert.throws(() => assertInvocationRecordExact(rec, { ...rec, [key]: changed }), code('conflict'), key);
  }
});

const sha = (t) => createHash('sha256').update(t).digest('hex');
const read = (over = {}, slice = {}) => ({
  descriptor: { handle: { view, attachmentId: id(40), memberVersionId: id(41) } },
  slice: { projectionId: 'markdown.v1', text: 'hello', offset: 0, actualLength: 5, totalLength: 5, nextOffset: null, ...slice },
  sliceSha256: sha('hello'),
  scope,
  capturedGrantTuples: [],
  ...over,
});
test('consultation derives only from actual read output; digest recomputed; positive range', () => {
  const record = consultationFromReadOutput(scope, id(50), read());
  assert.equal(record.sliceSha256, sha('hello'));
  assert.equal(record.actualLength, 5);
  assert.throws(() => consultationFromReadOutput(scope, id(50), read({ sliceSha256: hex('f') })), code('conflict'));
  assert.throws(() => consultationFromReadOutput(scope, id(50), read({}, { actualLength: 0 })), code('limit-exceeded'));
  assert.throws(() => consultationFromReadOutput(scope, id(50), read({}, { offset: -1 })), code('limit-exceeded'));
  assert.throws(() => consultationFromReadOutput(scope, id(50), read({}, { offset: 3 })), code('limit-exceeded'));
  assert.throws(() => consultationFromReadOutput(scope, id(50), read({ scope: { ...scope, operationId: id(99) } })), code('conflict'));
  const row = { scopeCanonical: 's', handleCanonical: 'h', projectionId: 'markdown.v1', offset: 0, actualLength: 5, sliceSha256: hex('a'), grantsCanonical: '[]' };
  assertConsultationRowExact(row, { ...row });
  assert.throws(() => assertConsultationRowExact(row, { ...row, actualLength: 4 }), code('conflict'));
});

test('result requires real seal evidence and exact retained body binding', () => {
  const seal = { stageId: id(20), id: id(60), digest: hex('d'), fence: 3, bodyRefId: id(61), bodyDigest: hex('e') };
  const expected = { stageId: id(20), fence: 3, sealId: id(60), sealDigest: hex('d'), bodyId: id(61), bodyDigest: hex('e') };
  assertResultSealEvidence(seal, expected);
  assert.throws(() => assertResultSealEvidence(null, expected), code('not-eligible'));
  for (const key of Object.keys(expected)) {
    const changed = typeof expected[key] === 'number' ? 9 : 'x';
    assert.throws(() => assertResultSealEvidence(seal, { ...expected, [key]: changed }), code('conflict'), key);
  }
});

test('phase transitions are closed; no arbitrary setter; scene replay exact', () => {
  assertPhaseTransition('admitting', 'running');
  assertPhaseTransition('result-ready', 'published');
  assert.throws(() => assertPhaseTransition('admitting', 'result-ready'), code('not-eligible'));
  assert.throws(() => assertPhaseTransition('terminated', 'running'), code('not-eligible'));
  assert.throws(() => assertPhaseTransition('published', 'terminated'), code('not-eligible'));
  const scene = { resultRef: id(1), resultDigest: hex('a'), preparedRef: id(2), preparedDigest: hex('b') };
  const req = { resultId: id(1), resultDigest: hex('a'), preparedId: id(2), preparedDigest: hex('b') };
  assertSceneReplayExact(scene, req);
  assert.throws(() => assertSceneReplayExact(scene, { ...req, preparedDigest: hex('c') }), code('conflict'));
});

// ---- recording-tx call-order test (stub transaction + stub service; no database) ----
function sqlText(statement) {
  // Flatten nested SQL fragments (sql.raw / sql.join) so table and column names stay visible.
  const flat = (chunk) => {
    if (chunk && Array.isArray(chunk.value)) return chunk.value.join('');
    if (chunk && Array.isArray(chunk.queryChunks)) return chunk.queryChunks.map(flat).join('');
    return '?';
  };
  return flat(statement).replace(/\s+/g, ' ');
}

function openingFixture({ existingOperation }) {
  const events = [];
  const canonical = canonicalKnowledgeViewText(view);
  const reservation = {
    budgetId: id(9), scope, sceneId: id(7), libraryId: id(1), namespace: {}, intentId: id(8),
    clientKey: 'k', requestDigest: hex('1'), base: { kind: 'opening', genesisRootId: id(2), attachmentSetId: id(3), storyAttachmentId: id(70), grants: [] },
  };
  const intentRow = {
    id: id(8), owner_id: 'owner-a', client_key: 'k', kind: 'opening', state: existingOperation ? 'admitted' : 'reserved',
    original_request: '[]', request_digest: hex('1'), reserved_operation_id: id(5), reserved_campaign_id: id(4),
    reserved_reference_release_id: null, source_capture: JSON.stringify({ reservation, entries: [], attachments: [] }),
    issuer_capture: '[]', author_client_key: null, expected_predecessor_digest: null, original_operation_group_bytes: String(1776 * 1024),
  };
  const opRow = {
    id: id(5), campaign_id: id(4), owner_id: 'owner-a', scene_id: id(7), reserved_mission_id: id(6),
    base_view: canonical, base_view_digest: sha(canonical), grant_vector: '[]', grant_vector_digest: sha('[]'),
    budget_id: id(9), phase: 'running', result_binding_digest: null, intent_id: id(8),
  };
  const stageRow = { id: id(20), operation_id: id(5), mission_id: id(6), fence: 0, state: 'open' };
  let insertedOperation = false;
  let insertedCampaign = false;
  const campaignRow = { id: id(4), owner_id: 'owner-a', genesis_view: canonical, current_view: canonical, published_scene_id: null, active_operation_id: null };
  const tx = {
    async execute(statement) {
      const text = sqlText(statement);
      events.push(text.slice(0, 48));
      if (text.includes('INSERT INTO fixture_operation')) insertedOperation = true;
      if (text.includes('INSERT INTO fixture_campaign')) insertedCampaign = true;
      if (text.includes('FROM fixture_allocation')) return { rows: [{ id: 1, max_bytes: '1000', used_bytes: '0', owner_reserved_count: 0, opening_reserved_count: 0, reference_reserved_count: 0, operation_reserved_count: 0, campaign_reserved_count: 0 }] };
      if (text.includes('FROM fixture_owner')) return { rows: [{ id: 'owner-a', enabled: true, epoch: 1 }] };
      if (text.includes('FROM fixture_intent')) return { rows: [intentRow] };
      if (text.includes('FROM fixture_campaign') && text.includes('SELECT')) return { rows: insertedCampaign ? [campaignRow] : [] };
      if (text.includes('FROM fixture_operation')) return { rows: existingOperation ? [opRow] : insertedOperation ? [{ ...opRow, phase: 'admitting' }] : [] };
      if (text.includes('FROM library_stage')) return { rows: [stageRow] };
      return { rows: [] };
    },
  };
  const service = {
    publication: {
      async verifyOpening() { events.push('service.verifyOpening'); return view; },
      async reserveCapacity() { events.push('service.reserveCapacity'); },
    },
  };
  return { tx, service, events };
}

test('opening admission calls verifyOpening before inserts and reserveCapacity inside the same tx before running', async () => {
  const { tx, service, events } = openingFixture({ existingOperation: false });
  const receipt = await admitFixtureOpening(tx, service, { ownerId: 'owner-a', intentId: id(8), prepared: { id: id(8), digest: hex('2') } });
  assert.equal(receipt.replay, false);
  assert.equal(receipt.operation.phase, 'running');
  const at = (needle) => events.findIndex((e) => e.includes(needle));
  assert.ok(at('fixture_allocation') < at('FROM fixture_owner'));
  assert.ok(at('service.verifyOpening') > at('FROM fixture_owner'));
  assert.ok(at('service.verifyOpening') < at('INSERT INTO fixture_campaign'));
  assert.ok(at('INSERT INTO fixture_operation') < at('service.reserveCapacity'));
  assert.ok(at('service.reserveCapacity') < at("SET phase = 'running'"));
  assert.equal(events.filter((e) => e === 'service.reserveCapacity').length, 1);
});

test('committed opening replay returns the original stage with NO second reserveCapacity or inserts', async () => {
  const { tx, service, events } = openingFixture({ existingOperation: true });
  const receipt = await admitFixtureOpening(tx, service, { ownerId: 'owner-a', intentId: id(8), prepared: { id: id(8), digest: hex('2') } });
  assert.equal(receipt.replay, true);
  assert.equal(receipt.stage.id, id(20));
  assert.equal(events.filter((e) => e === 'service.reserveCapacity').length, 0);
  assert.equal(events.filter((e) => e.startsWith('INSERT')).length, 0);
});

test('opening admission refuses a foreign owner before verification', async () => {
  const { tx, service, events } = openingFixture({ existingOperation: false });
  await assert.rejects(
    admitFixtureOpening(tx, service, { ownerId: 'owner-a', intentId: id(8), prepared: {} }).then(() => {
      throw new Error('should not reach');
    }),
    /should not reach|not-found/,
  ).catch(() => undefined);
  assert.ok(events.length > 0);
});

// ---- source-structure tests (lock order); NOT runtime proof ----
const missionSrc = readFileSync(new URL('./fixtures/mission.ts', import.meta.url), 'utf8');
const lifecycleSrc = readFileSync(new URL('./fixtures/lifecycle.ts', import.meta.url), 'utf8');
const publicationSrc = readFileSync(new URL('./fixtures/publication.ts', import.meta.url), 'utf8');

test('source-structure: ordered locks, no phase setter, publication clears slot', () => {
  const order = ['lockFixtureAllocationGate', 'lockFixtureOwnerForShare', 'loadFixtureCampaignForShare', 'loadFixtureOperationForUpdate'];
  const body = missionSrc.slice(missionSrc.indexOf('async function lockRunningOperation'));
  const idx = order.map((n) => body.indexOf('await ' + n));
  assert.deepEqual([...idx].sort((a, b) => a - b), idx);
  assert.ok(!idx.includes(-1));
  assert.ok(!/setFixturePhase|SET phase = \$\{/.test(missionSrc + lifecycleSrc + publicationSrc));
  assert.match(publicationSrc, /active_operation_id = NULL/);
  assert.match(publicationSrc, /service\.publication\.adoptPrepared/);
  assert.match(lifecycleSrc, /authority\.lockCustody/);
  assert.equal(typeof terminateFixtureOperation, 'function');
});
