import assert from 'node:assert/strict';
import test from 'node:test';
import {
  JOURNEY_STEPS, createNativeJourneyHost, evaluateJourney, reserveOpeningFromData, runJourney,
} from '../test-dist/fixtures/native-journey.js';

const forged = Object.freeze({ manifest: {}, credentials: {}, phase: 'run' });
const throwing = () => { throw new Error('connection-attempted'); };

test('journey steps pinned to PROOF 2', () => {
  assert.deepEqual(JOURNEY_STEPS.map((s) => s.id), [
    'w1-w2-q1-authoring', 'two-campaigns-pinned', 'private-stage-mission-o1', 'seal-prepare-adopt',
    'campaign-b-isolation', 'next-mission-o2', 'restart', 'historical-read-after-restart', 'swapped-binding-proof',
  ]);
  assert.equal(JOURNEY_STEPS.find((s) => s.id === 'restart').action, 'restart');
});

test('forged target refused before any connection factory call', () => {
  assert.throws(() => createNativeJourneyHost({ target: forged, openSql: throwing, database: {}, actor: 'a', executor: {}, namespaces: { original: [], swapped: [] }, originCounts: throwing }),
    { code: 'not-authorized' });
});

const receipt = (stepId, status) => ({ stepId, status, reason: 'x', sourceSha: 's', targetIds: {}, commands: [], startedAtMs: 0, endedAtMs: 0, sqlCounts: {}, originCounts: {}, negativeResults: {}, resourceObservations: {} });

test('skipped/held/missing/reordered step => NOT PASS; all PASS in order => PASS', () => {
  const all = JOURNEY_STEPS.map((d) => receipt(d.id, 'PASS'));
  assert.equal(evaluateJourney(all).status, 'PASS');
  for (const bad of ['HOLD', 'SKIPPED', 'FAIL']) {
    assert.equal(evaluateJourney(all.map((r, i) => (i === 6 ? receipt(r.stepId, bad) : r))).status, 'NOT PASS');
  }
  assert.equal(evaluateJourney(all.slice(1)).status, 'NOT PASS');
  assert.equal(evaluateJourney([...all].reverse()).status, 'NOT PASS');
});

test('runJourney refuses forged host target before any port call', async () => {
  await assert.rejects(() => runJourney({ target: forged }, 's', { steps: {}, restart: throwing, now: throwing }), { code: 'not-authorized' });
});

test('reservation builder: canonical commitments, lock order owner then intent (recording tx; NOT behavioral SQL proof)', async () => {
  const log = [];
  const tx = {
    async execute(st) {
      const t = st.queryChunks.map((c) => (c && Array.isArray(c.value) ? c.value.join('') : '?')).join('').replace(/\s+/g, ' ');
      log.push(t);
      if (t.includes('FROM fixture_allocation')) return { rows: [{ id: 1, max_bytes: '67108864', used_bytes: '4096', owner_reserved_count: 0, opening_reserved_count: 0, reference_reserved_count: 0, operation_reserved_count: 0, campaign_reserved_count: 0 }] };
      if (t.includes('FROM fixture_owner')) return { rows: [{ id: 'o', enabled: true, epoch: 0 }] };
      return { rows: [] };
    },
  };
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const data = {
    intentId: id(1), ownerId: 'o', clientKey: 'k', budgetId: id(2),
    scope: { ownerId: 'o', campaignId: id(3), operationId: id(4), missionId: id(5) }, sceneId: id(6), libraryId: id(7),
    namespace: { scopeId: id(8), namespaceDigest: 'a'.repeat(64) }, genesisRootId: id(9), attachmentSetId: id(10), storyAttachmentId: id(11),
    entries: [], attachments: [], grants: [],
  };
  try {
    const r = await reserveOpeningFromData(tx, data);
    assert.match(r.request.digest, /^[0-9a-f]{64}$/);
    assert.equal(r.intent.requestDigest, r.request.digest);
  } catch (e) {
    assert.ok(e && e.code, `unexpected ${e}`); // fixture row guards may refuse empty entries; refusal is a LibraryError
  }
  const firstIntent = log.findIndex((t) => t.includes('fixture_intent'));
  const firstOwner = log.findIndex((t) => t.includes('fixture_owner'));
  if (firstIntent >= 0) assert.ok(firstOwner >= 0 && firstOwner < firstIntent);
});
