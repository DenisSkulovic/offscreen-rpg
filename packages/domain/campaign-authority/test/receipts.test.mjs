import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareReceipt, parseReceipt, projectReceipt } from '@offscreen/campaign-contracts/narrative-campaign';

const K = 'aaaaaaaa-1111-4111-8111-11111111111a';
const C = '22222222-2222-4222-9222-222222222222';
const S = '3333333a-3333-4333-a333-33333333333a';
const X = '99999999-9999-4999-8999-999999999999';

const rc = (state = 'preparing', version = 1, over = {}) => ({
  clientOperationId: K, kind: 'opening', campaignId: C, version, state, reason: null, result: null, ...over,
});
const pub = (version = 4, seq = 1, over = {}) => rc('published', version, { result: { sceneId: S, sequence: seq }, ...over });
const ctx = { clientOperationId: K, kind: 'opening', campaignId: C, sequence: 1 };

test('parseReceipt accepts every legal state and returns a detached copy', () => {
  const lits = [
    rc(), rc('admitted', 2), rc('running', 3),
    rc('held', 2, { reason: 'deadline' }), rc('uncertain', 3, { reason: 'effect-unsettled' }),
    rc('rejected', 4, { reason: 'execution-rejected' }), pub(),
    { ...pub(5, 2048), kind: 'decision' },
    rc('running', 2147483647),
  ];
  for (const l of lits) {
    const p = parseReceipt(l);
    assert.deepStrictEqual(p, l);
    assert.notEqual(p, l);
    assert.notEqual(p.result === null ? 0 : p.result, l.result === null ? 1 : l.result);
  }
  assert.equal(
    JSON.stringify(parseReceipt(pub())),
    `{"clientOperationId":"${K}","kind":"opening","campaignId":"${C}","version":4,"state":"published","reason":null,"result":{"sceneId":"${S}","sequence":1}}`,
  );
});

test('parseReceipt refuses extra private fields and malformed shapes', () => {
  const bad = [
    rc('preparing', 1, { runId: 'private' }), rc('running', 2, { owner: 'o' }), rc('running', 2, { grant: null }),
    rc('result-ready', 2), rc('held', 2), rc('held', 2, { reason: 'effect-unsettled' }),
    rc('uncertain', 2, { reason: 'deadline' }), rc('rejected', 2, { reason: 'capacity' }),
    rc('preparing', 1, { kind: 'decision' }), rc('running', 0), rc('running', -0), rc('running', 2147483648), rc('running', 1.5),
    rc('running', 2, { reason: 'deadline' }),
    rc('running', 2, { result: { sceneId: S, sequence: 1 } }),
    rc('rejected', 2, { reason: 'execution-rejected', result: { sceneId: S, sequence: 1 } }),
    pub(2, 2), { ...pub(2, 1), kind: 'decision' }, pub(2, 2049), pub(2, 0),
    pub(2, 1, { reason: 'deadline' }), pub(2, 1, { result: { sceneId: S, sequence: 1, extra: 1 } }),
    pub(2, 1, { result: { sceneId: S.toUpperCase(), sequence: 1 } }), pub(2, 1, { result: null }),
    rc('running', 2, { clientOperationId: K.toUpperCase() }), rc('running', 2, { kind: 'other' }),
    null, 'x', [], { ...rc(), reason: undefined },
  ];
  for (const b of bad) assert.equal(parseReceipt(b), null, JSON.stringify(b));
  const missing = rc(); delete missing.result;
  assert.equal(parseReceipt(missing), null);
});

const row = (over = {}) => ({
  clientKey: K, kind: 'opening', reservedCampaignId: C, version: 1, phase: 'opening-preparing',
  obstruction: null, reason: null, publishedSceneId: null, publishedSequence: null, ...over,
});

test('projectReceipt maps private phase and hides private fields', () => {
  assert.deepStrictEqual(projectReceipt(row()), rc('preparing', 1));
  assert.deepStrictEqual(projectReceipt(row({ phase: 'admitted', version: 2 })), rc('admitted', 2));
  assert.deepStrictEqual(projectReceipt(row({ phase: 'running', version: 3 })), rc('running', 3));
  assert.deepStrictEqual(projectReceipt(row({ phase: 'result-ready', version: 4 })), rc('running', 4));
  assert.deepStrictEqual(
    projectReceipt(row({ phase: 'running', version: 5, obstruction: 'held', reason: 'capacity' })),
    rc('held', 5, { reason: 'capacity' }),
  );
  assert.deepStrictEqual(
    projectReceipt(row({ phase: 'result-ready', version: 6, obstruction: 'uncertain', reason: 'custody-conflict' })),
    rc('uncertain', 6, { reason: 'custody-conflict' }),
  );
  assert.deepStrictEqual(
    projectReceipt(row({ phase: 'rejected', version: 7, reason: 'authority-denied' })),
    rc('rejected', 7, { reason: 'authority-denied' }),
  );
  const p = projectReceipt(row({ phase: 'published', version: 8, publishedSceneId: S, publishedSequence: 1,
    missionId: 'm', operationId: 'op', requestSha: 'x', ownerId: 'o' }));
  assert.deepStrictEqual(p, pub(8, 1));
  assert.deepStrictEqual(Object.keys(p), ['clientOperationId', 'kind', 'campaignId', 'version', 'state', 'reason', 'result']);
});

test('projectReceipt refuses crossed or invalid rows', () => {
  assert.equal(projectReceipt(row({ phase: 'published' })), null);
  assert.equal(projectReceipt(row({ phase: 'published', publishedSceneId: S, publishedSequence: 2 })), null);
  assert.equal(projectReceipt(row({ phase: 'running', obstruction: 'held' })), null);
  assert.equal(projectReceipt(row({ phase: 'running', obstruction: 'stuck', reason: 'deadline' })), null);
  assert.equal(projectReceipt(row({ phase: 'running', reason: 'deadline' })), null);
  assert.equal(projectReceipt(row({ phase: 'rejected' })), null);
  assert.equal(projectReceipt(row({ phase: 'result-ready', obstruction: 'held', reason: 'effect-unsettled' })), null);
  assert.equal(projectReceipt(row({ phase: 'unknown' })), null);
  assert.equal(projectReceipt(row({ kind: 'decision' })), null);
  assert.equal(projectReceipt(row({ version: 0 })), null);
  assert.equal(projectReceipt(row({ reservedCampaignId: 'not-a-uuid' })), null);
  assert.equal(projectReceipt(null), null);
});

test('compareReceipt accepts first, forward, identical; discards lower as stale', () => {
  assert.equal(compareReceipt(null, rc(), ctx), 'accepted');
  assert.equal(compareReceipt(rc(), rc('running', 3), ctx), 'accepted');
  assert.equal(compareReceipt(rc('running', 3), rc('running', 4), ctx), 'accepted');
  assert.equal(compareReceipt(rc('running', 3), rc('running', 3), ctx), 'accepted');
  assert.equal(compareReceipt(rc('running', 3), rc('preparing', 1), ctx), 'stale');
  assert.equal(compareReceipt(pub(5), rc('running', 3), ctx), 'stale');
  assert.equal(compareReceipt(rc('running', 3), pub(5), ctx), 'accepted');
  assert.equal(compareReceipt(pub(5), pub(5), ctx), 'accepted');
  assert.equal(compareReceipt(rc('running', 3), rc('held', 4, { reason: 'deadline' }), ctx), 'accepted');
  assert.equal(compareReceipt(null, rc(), { clientOperationId: K, kind: 'opening' }), 'accepted');
});

test('compareReceipt inconsistent: crossed key/kind/campaign/result, same-version change, terminal mutation', () => {
  assert.equal(compareReceipt(null, rc('running', 2, { clientOperationId: X }), ctx), 'inconsistent');
  assert.equal(compareReceipt(null, { ...rc(), kind: 'decision', state: 'running' }, ctx), 'inconsistent');
  assert.equal(compareReceipt(null, rc('running', 2, { campaignId: X }), ctx), 'inconsistent');
  assert.equal(compareReceipt(null, { ...pub(2, 2), kind: 'decision' }, ctx), 'inconsistent');
  assert.equal(compareReceipt(null, { ...pub(2, 3), kind: 'decision' }, { ...ctx, kind: 'decision', sequence: 2 }), 'inconsistent');
  assert.equal(compareReceipt(null, { ...pub(2, 3), kind: 'decision' }, { ...ctx, kind: 'decision', sequence: 3 }), 'accepted');
  // unknown campaign: bound only by the prior receipt afterwards
  assert.equal(compareReceipt(rc('running', 2), rc('running', 3, { campaignId: X }), { clientOperationId: K, kind: 'opening' }), 'inconsistent');
  // same-version differing fields
  assert.equal(compareReceipt(rc('running', 3), rc('held', 3, { reason: 'deadline' }), ctx), 'inconsistent');
  // terminal mutation
  assert.equal(compareReceipt(pub(5), rc('running', 6), ctx), 'inconsistent');
  assert.equal(compareReceipt(pub(5), pub(6), ctx), 'inconsistent');
  assert.equal(compareReceipt(pub(5), { ...pub(5), result: { sceneId: X, sequence: 1 } }, ctx), 'inconsistent');
  assert.equal(compareReceipt(rc('rejected', 4, { reason: 'execution-rejected' }), rc('running', 5), ctx), 'inconsistent');
  assert.equal(compareReceipt(rc('rejected', 4, { reason: 'execution-rejected' }), rc('rejected', 4, { reason: 'invalid-result' }), ctx), 'inconsistent');
  // invalid / extra private fields
  assert.equal(compareReceipt(null, rc('running', 2, { runId: 'private' }), ctx), 'inconsistent');
  assert.equal(compareReceipt(null, null, ctx), 'inconsistent');
  assert.equal(compareReceipt({ bad: 1 }, rc(), ctx), 'inconsistent');
});
