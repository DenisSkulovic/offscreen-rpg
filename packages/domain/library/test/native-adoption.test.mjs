import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { LibraryError } from '@offscreen/library/server';
import { DatabaseTransactionError } from '@offscreen/db';
import {
  NATIVE_ADOPTION_CASES, ADOPTION_CALLER_POLICY, NEGATIVE_EXPECTED_CODE, createAdoptionSeedPort, evaluateNativeAdoptionCase,
  headAdvanceDelta, runNativeAdoptionCase, parseBlockingRows, findBlockedControl, pollBlockedControl, retryDecision,
  controlOutcomeDocumented, LOCK_TIMEOUT_CODE, snapshotAdoption, retainedRowsEqual,
} from '../test-dist/fixtures/native-adoption.js';
import { nativeErrorCode } from '../test-dist/fixtures/native-errors.js';
import { canonicalKnowledgeViewText } from '../test-dist/fixtures/canonical.js';
import * as T from '../test-dist/fixtures/native-target.js';

describe('native-adoption registry (offline, no connection)', () => {
  it('unique ids/budgets, bounded, >=3 discriminators incl row and origin counts', () => {
    const ids = NATIVE_ADOPTION_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(NATIVE_ADOPTION_CASES.map((c) => c.budget.budgetKey)).size, ids.length);
    for (const c of NATIVE_ADOPTION_CASES) {
      assert.equal(c.proof, 'LIB-A5');
      assert.ok(c.discriminators.length >= 3, c.id);
      assert.ok(c.discriminators.some((d) => /row/i.test(d.id)), c.id);
      assert.ok(c.discriminators.some((d) => /origin/i.test(d.id)), c.id);
      assert.ok(c.budget.barrierDeadlineMs <= 15_000 && c.budget.caseDeadlineMs <= 25_000);
      for (const r of c.routes) {
        assert.equal(r.policyName, ADOPTION_CALLER_POLICY);
        assert.equal(r.ordinal, 0);
        if (r.action === 'suppress-ack') assert.equal(r.edge, 'after-commit');
      }
    }
    for (const want of ['revoke', 'cancel', 'owner-disable']) {
      assert.ok(ids.includes(`a5-${want}-before-adopt`) && ids.includes(`a5-${want}-after-adopt`), want);
    }
    assert.ok(ids.includes('a5-late-scene-failure-rollback') && ids.includes('a5-lost-ack-exact-receipt'));
  });
  it('missing => HOLD, mismatch => FAIL, never PASS', () => {
    const def = NATIVE_ADOPTION_CASES.find((c) => c.id === 'a5-late-scene-failure-rollback');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeAdoptionCase(def, all).status, 'PASS');
    const { adoptionRowDeltaAfterFault, ...missing } = all; void adoptionRowDeltaAfterFault;
    assert.equal(evaluateNativeAdoptionCase(def, missing).status, 'HOLD');
    assert.equal(evaluateNativeAdoptionCase(def, { ...all, rootRowDeltaAfterFault: 1 }).status, 'FAIL');
    assert.equal(evaluateNativeAdoptionCase(def, undefined).status, 'HOLD');
    assert.equal(evaluateNativeAdoptionCase(def, all, new Error('x')).status, 'FAIL');
  });
  it('unauthorized host is rejected without connecting', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(runNativeAdoptionCase(NATIVE_ADOPTION_CASES[0], { target: {}, ...throwing }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
  });
});

// ---- recording-adapter proof (NOT native): stub host/SQL/transaction; real executors, real evaluate.
const UU = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NONCE = '0123456789abcdef';
function authorizedTarget() {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lib-native-adopt-')));
  const credsPath = path.join(dir, 'creds.json');
  writeFileSync(credsPath, JSON.stringify({ postgresPassword: 'pw', storage: [{ scopeId: UU(1), accessKeyId: 'ak', secretAccessKey: 'sk' }] }), { mode: 0o600 });
  chmodSync(credsPath, 0o600);
  const body = {
    format: T.NATIVE_MANIFEST_FORMAT, sourceSha: 'a'.repeat(40), nonce: NONCE, authorizationId: 'auth-1', repoRoot: dir,
    postgres: { containerId: 'c'.repeat(64), imageId: `sha256:${'d'.repeat(64)}`, host: '127.0.0.1', port: 55432, dbName: `offscreen_lib_${NONCE}`, role: `offscreen_lib_${NONCE}`, systemIdentifier: '7000000000000000001', databaseOid: '16384', dataDir: '/var/lib/postgresql/data/pgdata', mountSource: '/mnt/pg', mountDestination: '/var/lib/postgresql/data' },
    storage: { context: 'kind-test', clusterUid: UU(3), namespace: `offscreen-lib-${NONCE}`, namespaceUid: UU(4), deploymentName: 'seaweed', deploymentUid: UU(5), containerName: 'seaweed', imageId: `registry.local/seaweed@sha256:${'e'.repeat(64)}`, serviceName: 'seaweed', serviceUid: UU(6), podUid: UU(7), replicaSetUid: UU(8), servicePort: 8333, localPort: 19000, retainedVolumes: [{ pvcName: 'data', pvcUid: UU(9), pvName: 'pv-data', pvUid: UU(1) }], deploymentId: UU(2), scopes: [{ scopeId: UU(1), bucket: `lib-${NONCE}-00`, region: 'us-east-1', endpoint: 'http://127.0.0.1:19000', namespaceDigest: 'c'.repeat(64) }] },
    credentialsFile: credsPath,
    resource: { postgresMemoryBytes: 2 * 1024 ** 3, postgresDiskBytes: 8 * 1024 ** 3, storageMemoryBytes: 768 * 1024 ** 2, storageDiskBytes: 2 * 1024 ** 3 },
    permissions: { preflight: true, migrate: true, run: true, restart: true },
  };
  return T.authorizeTarget({ ...body, manifestDigest: T.computeManifestDigest(body) }, 'run', { hasJournal: false });
}
const HEX = (c) => c.repeat(64);
const VIEW0 = { storyRoot: { libraryId: UU(700), rootId: UU(701), digest: HEX('a'), format: 'library.root.v1' }, attachments: { id: UU(702), digest: HEX('b') } };
const VIEW1 = { storyRoot: { libraryId: UU(700), rootId: UU(711), digest: HEX('c'), format: 'library.root.v1' }, attachments: { id: UU(702), digest: HEX('b') } };

/** Knobs deviate the stub from the happy path so the real executors must FAIL. */
function recordingHost(k = {}) {
  const stages = {}; const log = []; let n = 0; let origin = 0;
  const mk = (caseId, options) => {
    n += 1;
    const base = n * 10;
    const ids = { ownerId: 'owner-1', campaignId: UU(base + 1), operationId: UU(base + 2), stageId: UU(base + 3), storyLibraryId: UU(base + 4), sceneId: UU(base + 5) };
    stages[ids.campaignId] = { view: canonicalKnowledgeViewText(VIEW0), scene: null, active: ids.operationId, phase: 'result-ready', stage: 'sealed', receipt: null, roots: 'r0', scenes: '', prep: `p${n}:verified:h` };
    const scope = { ownerId: 'owner-1', campaignId: ids.campaignId, operationId: ids.operationId, missionId: UU(base + 6) };
    const stage = {
      scope, result: { id: UU(base + 7), digest: HEX('1') }, prepared: { id: UU(base + 8), digest: HEX('2') }, ids, nonEmpty: options.nonEmpty === true,
      control: { revokeGrant: async () => {}, cancelOperation: async () => {}, disableOwner: async () => {} },
      publish: async () => { throw new Error('thunk unused'); },
    };
    log.push(`seed:${caseId}:${options.nonEmpty === true}:${options.second === true}`);
    return { stage, st: stages[ids.campaignId] };
  };
  const byCampaign = (id) => stages[id];
  const query = async (text, params = []) => {
    log.push(`sql:${text.slice(0, 40).replace(/\s+/g, ' ')}`);
    if (/FROM fixture_campaign WHERE id/.test(text)) { const s = byCampaign(params[0]); return { rows: s ? [{ current_view: s.view, published_scene_id: s.scene, active_operation_id: s.active }] : [] }; }
    const stageOf = (opId) => Object.values(stages).find((x) => x.active === opId || x.opId === opId);
    if (/FROM fixture_operation WHERE id/.test(text)) { const e = Object.entries(stages).find(([, s]) => params[0] === s.opId); return { rows: e ? [{ phase: e[1].phase }] : [{ phase: 'result-ready' }] }; }
    if (/FROM library_stage WHERE id/.test(text)) { const e = Object.values(stages).find((s) => s.stageId === params[0]); return { rows: e ? [{ state: e.stage, pending_invocation_id: null }] : [] }; }
    if (/FROM library_adoption WHERE stage_id/.test(text)) { const e = Object.values(stages).find((s) => s.stageId === params[0]); return { rows: e && e.receipt ? [{ receipt_id: e.receipt.id, receipt_digest: e.receipt.digest, admitted_root_id: 'root', passage_member_version_id: 'mv' }] : [] }; }
    if (/FROM library_root WHERE library_id/.test(text)) { const e = Object.values(stages).find((s) => s.libId === params[0]); return { rows: [{ v: e ? e.roots : '' }] }; }
    if (/FROM library_member_version WHERE library_id/.test(text)) return { rows: [{ v: '' }] };
    if (/FROM library_member_slot WHERE library_id/.test(text)) return { rows: [{ v: '' }] };
    if (/FROM fixture_scene s WHERE campaign_id/.test(text)) { const s = byCampaign(params[0]); return { rows: [{ v: s ? s.scenes : '' }] }; }
    if (/FROM library_preparation p WHERE stage_id/.test(text)) { const e = Object.values(stages).find((s) => s.stageId === params[0]); return { rows: [{ v: e ? e.prep : '' }] }; }
    void stageOf;
    const table = /FROM (\w+)/.exec(text)?.[1];
    const count = Object.values(stages).filter((s) => (table === 'library_adoption' ? s.receipt : table === 'fixture_scene' ? s.scene : table === 'library_root' ? s.receipt : table === 'fixture_operation' ? s.phase === 'published' : false)).length;
    return { rows: [{ n: table === 'library_preparation' ? Object.keys(stages).length : count }] };
  };
  const seed = { seedAdoptionStage: async (caseId, options = {}) => { const { stage, st } = mk(caseId, options); st.opId = stage.ids.operationId; st.stageId = stage.ids.stageId; st.libId = stage.ids.storyLibraryId; return stage; } };
  const compose = ({ scenarioId, serviceAuthority }) => {
    const observations = { originUnderTransaction: [], observerErrors: [] };
    const service = { publication: { prepareAdoption: async ({ result }) => { origin += k.replayOrigin ?? 0; const e = Object.values(stages).find((s) => s.opId === result.id.replace(/.$/, '') ); void e; return k.replayPrepared ?? { id: lastPrepared(result), digest: HEX('2') }; } } };
    const lastPrepared = (result) => Object.values(stages).length >= 0 ? preparedOf(result) : null;
    const preparedOf = (result) => { const base = Number(result.id.slice(-12)) - 7; return String(`00000000-0000-4000-8000-${String(base + 8).padStart(12, '0')}`); };
    return {
      service, authority: {}, observations,
      database: {
        transaction: async (policy, run) => {
          log.push(`tx:${policy.name}:${scenarioId}:${serviceAuthority ? 'decorated' : 'plain'}`);
          return k.transaction({ scenarioId, decorated: serviceAuthority !== undefined, stages, log, bumpOrigin: (d) => { origin += d; } }, run);
        },
      },
    };
  };
  const host = {
    target: authorizedTarget(), openSession: async () => ({ query, close: async () => {} }), compose,
    originCounts: async () => ({ s1: { get: origin, head: 0, put: 0, other: 0 } }), seed: {}, adoptionSeed: seed,
  };
  return { host, stages, log };
}
const commit = (stages, ctxHint) => {
  void ctxHint;
  const s = Object.values(stages)[0];
  s.view = canonicalKnowledgeViewText(VIEW1); s.scene = s.sceneId; s.active = null; s.phase = 'published'; s.stage = 'adopted';
  s.receipt = { id: 'rcpt-1', digest: HEX('9') }; s.scenes = `${s.sceneId}:h`; s.roots = 'r0,r1';
  return { receipt: s.receipt, view: VIEW1 };
};
const defOf = (id) => NATIVE_ADOPTION_CASES.find((c) => c.id === id);
const happyTx = (c, run) => { void run; const s = Object.values(c.stages)[0]; s.sceneId = s.sceneId ?? UU(5 + 10); return commit(c.stages); };

describe('R12-07 part a recording-adapter proof (NOT native)', () => {
  it('registry carries positive + six immutable-binding negatives with distinct budgets', () => {
    for (const id of ['a5-positive-publication-empty', 'a5-positive-publication-nonempty', 'a5-immutable-cross-scope', 'a5-immutable-other-prepared',
      'a5-immutable-other-result-pair', 'a5-immutable-binding-scope', 'a5-immutable-wrong-base', 'a5-immutable-wrong-scene']) assert.ok(defOf(id), id);
    assert.deepEqual(Object.keys(NEGATIVE_EXPECTED_CODE).sort(), ['binding-scope', 'cross-scope', 'other-prepared', 'other-result-pair', 'wrong-base', 'wrong-scene']);
  });
  it('headAdvanceDelta compares view and published scene identity, not non-null counts', () => {
    const a = { selector: { currentView: 'v0', publishedSceneId: null, activeOperationId: 'o' } };
    assert.equal(headAdvanceDelta(a, { selector: { ...a.selector } }), 0);
    assert.equal(headAdvanceDelta(a, { selector: { ...a.selector, publishedSceneId: 's' } }), 1);
    assert.equal(headAdvanceDelta({ selector: { currentView: 'v0', publishedSceneId: 's1', activeOperationId: null } }, { selector: { currentView: 'v0', publishedSceneId: 's2', activeOperationId: null } }), 1);
    assert.equal(headAdvanceDelta({ selector: null }, a), -1);
    const src = readFileSync(new URL('./fixtures/native-adoption.ts', import.meta.url), 'utf8');
    assert.ok(!/published_scene_id IS NOT NULL/.test(src));
  });
  it('seed builder source: prepareScene (not publish), one caller tx at publish, no raw domain-table mutation', () => {
    const src = readFileSync(new URL('./fixtures/native-seeds.ts', import.meta.url), 'utf8');
    const a = src.indexOf('async function seedAdoptionScenario');
    const body = src.slice(a, src.indexOf('seedAdoptionScenario, seedHistoryScenario'));
    assert.match(body, /await prepareScene\(ctx, scene\)/);
    assert.ok(!/await publish\(|publishPrepared\(/.test(body));
    assert.match(body, /managed\(ctx\.composed, PUBLISH_POLICY/);
    assert.ok(!/\b(INSERT|UPDATE)\b/.test(body.replace(/\/\*[\s\S]*?\*\//g, '')), 'no raw INSERT/UPDATE in the seed');
    assert.match(body, /revokeAttachment/); assert.match(body, /disableFixtureOwner/); assert.match(body, /terminate\(ctx, ownPid\)/); assert.match(body, /captureOwnPid\(tx, ownPid\);\n\s+await ops\.lockGate/);
    assert.match(body, /lockGate/);
    assert.ok(/prepareScene\(ctx, scene\)/.test(body) && body.indexOf('prepareScene') > body.indexOf('openMission'));
  });
  it('createAdoptionSeedPort maps the real scenario into typed stage data', async () => {
    const scenario = { ctx: { scope: { ownerId: 'o', campaignId: 'c', operationId: 'op' }, storyLibraryId: 'lib', sceneId: 'sc' }, prepared: { result: { id: 'r' }, prepared: { id: 'p' }, stageId: 'st' }, nonEmpty: true, control: { revokeGrant: 1 }, publish: 2 };
    const seen = [];
    const port = createAdoptionSeedPort({ seedAdoptionScenario: async (id, o) => { seen.push([id, o]); return scenario; } });
    const st = await port.seedAdoptionStage('x', { nonEmpty: true, second: true });
    assert.deepEqual(seen, [['x', { nonEmpty: true, collectionSuffix: '2' }]]);
    assert.deepEqual(st.ids, { ownerId: 'o', campaignId: 'c', operationId: 'op', stageId: 'st', storyLibraryId: 'lib', sceneId: 'sc' });
    assert.equal(st.result.id, 'r'); assert.equal(st.prepared.id, 'p');
  });

  const runPositive = async (k, id = 'a5-positive-publication-empty') => {
    const r = recordingHost(k);
    return { r, receipt: await runNativeAdoptionCase(defOf(id), r.host) };
  };
  it('positive: exact selector advance, one root/receipt/scene, receipt equals row => PASS; origin outside tx', async () => {
    const { receipt } = await runPositive({ transaction: async (c, run) => happyTx(c, run), });
    assert.equal(receipt.status, 'PASS', `${receipt.reason} ${JSON.stringify(receipt.observed)}`);
  });
  it('positive FAILs when the selector is not advanced / receipt differs / origin leaks', async () => {
    const noAdvance = await runPositive({ transaction: async (c) => { const s = Object.values(c.stages)[0]; s.receipt = { id: 'r', digest: HEX('9') }; s.scenes = 'x'; s.roots = 'r0,r1'; s.phase = 'published'; s.stage = 'adopted'; return { receipt: s.receipt, view: VIEW1 }; } });
    assert.equal(noAdvance.receipt.status, 'FAIL');
    assert.match(noAdvance.receipt.reason, /mismatch:(headAdvanceDelta|selector|sceneRowDelta)/);
    const badReceipt = await runPositive({ transaction: async (c, run) => ({ ...happyTx(c, run), receipt: { id: 'other', digest: HEX('8') } }) });
    assert.equal(badReceipt.receipt.status, 'FAIL'); assert.match(badReceipt.receipt.reason, /returnedReceiptEqualsRow/);
    const origin = await runPositive({ replayOrigin: 1, transaction: async (c, run) => happyTx(c, run) });
    assert.equal(origin.receipt.status, 'FAIL'); assert.match(origin.receipt.reason, /preparedReplayOriginDelta/);
  });
  it('positive: missing observation => HOLD (discriminator absent from observed)', () => {
    const def = defOf('a5-positive-publication-nonempty');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeAdoptionCase(def, all).status, 'PASS');
    const { selectorSceneIsStageScene, ...rest } = all; void selectorSceneIsStageScene;
    assert.equal(evaluateNativeAdoptionCase(def, rest).status, 'HOLD');
  });

  const refusing = (code, extra = {}) => async (c, run) => {
    void run;
    if (extra.originBump) c.bumpOrigin(1);
    if (extra.mutate) { const s = Object.values(c.stages)[0]; s.scenes = 'leak'; }
    if (c.scenarioId.endsWith('-exact')) return happyTx(c, run);
    throw new LibraryError(code);
  };
  const negId = (kind) => `a5-immutable-${kind}`;
  it('each negative PASSes when refused with the exact code, rows unchanged, no origin, exact original then publishes', async () => {
    for (const kind of Object.keys(NEGATIVE_EXPECTED_CODE)) {
      const r = recordingHost({ transaction: refusing(NEGATIVE_EXPECTED_CODE[kind]) });
      const receipt = await runNativeAdoptionCase(defOf(negId(kind)), r.host);
      // decorated kinds also need decoratorAppliedAfterRealCheck: the stub tx never runs the service, so it HOLD/FAILs; assert undecorated PASS only.
      if (['cross-scope', 'other-prepared', 'other-result-pair'].includes(kind)) assert.equal(receipt.status, 'PASS', `${kind}:${receipt.reason}`);
      else assert.equal(receipt.status, 'FAIL', kind), assert.match(receipt.reason, /decoratorAppliedAfterRealCheck/);
    }
  });
  it('negative FAILs on wrong code, origin during refusal, or rows changed after refusal', async () => {
    const wrong = await runNativeAdoptionCase(defOf(negId('cross-scope')), recordingHost({ transaction: refusing('conflict') }).host);
    assert.equal(wrong.status, 'FAIL'); assert.match(wrong.reason, /mismatch:refusalCode/);
    const orig = await runNativeAdoptionCase(defOf(negId('cross-scope')), recordingHost({ transaction: refusing('not-found', { originBump: true }) }).host);
    assert.equal(orig.status, 'FAIL'); assert.match(orig.reason, /mismatch:originDelta/);
    const rows = await runNativeAdoptionCase(defOf(negId('cross-scope')), recordingHost({ transaction: refusing('not-found', { mutate: true }) }).host);
    assert.equal(rows.status, 'FAIL'); assert.match(rows.reason, /mismatch:(rowsUnchangedAfterRefusal|sceneRowDelta)/);
    const ok = await runNativeAdoptionCase(defOf(negId('cross-scope')), recordingHost({ transaction: async () => ({ receipt: { id: 'x', digest: 'y' } }) }).host);
    assert.equal(ok.status, 'FAIL');
  });
  it('decorators alter the binding only AFTER the real check (source-level order) and run through compose, not durable rows', () => {
    const src = readFileSync(new URL('./fixtures/native-adoption.ts', import.meta.url), 'utf8');
    for (const [m, re] of [['lockEligible', /const b = await real\.lockEligible\(tx, input\);\n\s+realCheckPassed = true;/], ['checkBody', /const b = await real\.checkBody\(tx, scope, body\);\n\s+realCheckPassed = true;/]]) assert.match(src, re, m);
    assert.match(src, /serviceAuthority: decorate/);
  });
});

// ---------------- R12-07 part b: control-first / adoption-first (recording-adapter proof, NOT native) ----------------
const lockTimeout = () => new DatabaseTransactionError('lock-timeout', 'lock timeout');
function adoptHost(k = {}) {
  const r = recordingHost({});
  const W = { revoked: 0, owner: 0, term: 0, calls: 0, started: false, done: false, clockT: 0 };
  let publishDone; const donePromise = new Promise((res) => { publishDone = res; });
  const apply = (action) => { if (action === 'revokeGrant') W.revoked = 1; else if (action === 'disableOwner') W.owner = 1; else W.term = 1; };
  const mkControl = (action) => async (ownPid) => {
    // the real control captures its OWN pg_backend_pid inside its tx before the locking operation (k.ownPid=null models a missing identity)
    if (ownPid && k.ownPid !== null) ownPid.pid = k.ownPid ?? 200;
    W.calls += 1; W.started = true;
    const attempt = W.calls;
    if (k.control) return k.control(action, attempt, { W, donePromise, apply });
    if (k.hold) await donePromise;
    if (action === 'cancelOperation' && k.hold) throw new LibraryError('not-eligible');
    apply(action);
  };
  const seed = { seedAdoptionStage: async (id, o) => {
    const st = await r.host.adoptionSeed.seedAdoptionStage(id, o);
    return { ...st, control: { revokeGrant: mkControl('revokeGrant'), cancelOperation: mkControl('cancelOperation'), disableOwner: mkControl('disableOwner') },
      controlCompositions: () => [{ observations: { originUnderTransaction: k.controlTx ? [1] : [], observerErrors: [] } }] };
  } };
  const publishCaller = async (tx, service, input, hooks) => {
    void tx; void service; void input;
    { const st = Object.values(r.stages)[0]; st.sceneId = st.sceneId ?? UU(15); }
    if (hooks === undefined) {
      if (k.advanceOnControlFirst) return commit(r.stages);
      throw new LibraryError('not-eligible');
    }
    await hooks.afterAdoptPrepared();
    const out = commit(r.stages);
    W.done = true; publishDone();
    return k.receiptBad ? { ...out, receipt: { id: 'other', digest: HEX('8') } } : out;
  };
  const compose = ({ scenarioId, barrier }) => ({
    service: {}, authority: {}, observations: { originUnderTransaction: [], observerErrors: [] },
    database: { transaction: async (policy, run) => {
      if (barrier) await barrier.awaitGate({ scenarioId, policyName: policy.name, ordinal: 0, edge: 'before' });
      const out = await run({ execute: async () => ({ rows: [{ pid: 100 }] }) });
      if (barrier) await barrier.awaitGate({ scenarioId, policyName: policy.name, ordinal: 0, edge: 'after-commit' });
      return out;
    } },
  });
  const override = (text) => {
    if (/pg_blocking_pids/.test(text)) {
      if (k.sample) return k.sample(W);
      return W.started && !W.done ? [{ pid: 200, wait_event_type: 'Lock', blockers: '100' }] : [];
    }
    if (/pg_backend_pid\(\)::int AS pid/.test(text)) return [{ pid: 7 }];
    if (/library_attachment_grant/.test(text)) return [{ n: W.revoked }];
    if (/FROM fixture_owner/.test(text)) return [{ n: W.owner }];
    if (/phase = 'terminated'/.test(text)) return [{ n: W.term }];
    return null;
  };
  const host = { ...r.host, adoptionSeed: seed, compose, publishCaller,
    clock: { now: () => W.clockT, sleep: async (ms) => { W.clockT += ms; } },
    openSession: async (l) => { const s = await r.host.openSession(l); return { close: s.close, query: async (t, pr) => { const o = override(t); return o ? { rows: o } : s.query(t, pr); } }; } };
  return { host, W };
}
const run = async (id, k) => { const h = adoptHost(k); return { ...h, receipt: await runNativeAdoptionCase(defOf(id), h.host) }; };
const AFTER = { 'a5-revoke-after-adopt': 'revoke', 'a5-cancel-after-adopt': 'cancel', 'a5-owner-disable-after-adopt': 'disable' };

describe('R12-07 part b blocker-PID evidence (pure)', () => {
  it('parses blocking rows and finds exactly one control blocked by the original PID', () => {
    const rows = parseBlockingRows([{ pid: 200, wait_event_type: 'Lock', blockers: '100' }, { pid: 300, wait_event_type: null, blockers: '' }, { pid: 301, wait_event_type: 'Lock', blockers: '5,100' }]);
    assert.deepEqual(rows[0], { pid: 200, blockers: [100], waitEventType: 'Lock' });
    assert.deepEqual(rows[1].blockers, []);
    assert.equal(findBlockedControl(rows.slice(0, 2), 100).pid, 200);
    assert.equal(findBlockedControl(rows.slice(0, 2), 999).status, 'none');
    assert.equal(findBlockedControl(rows, 100).status, 'ambiguous');
    assert.equal(findBlockedControl(rows.slice(0, 1), 100, 200).status, 'none');
    assert.throws(() => parseBlockingRows([{ pid: 'x', blockers: '' }]));
    assert.throws(() => parseBlockingRows([{ pid: 1, blockers: 'a' }]));
  });
  it('bounded poll with injected clock: blocked on 3rd poll, not-observed at deadline, settled-early', async () => {
    let t = 0; let calls = 0;
    const clock = { now: () => t, sleep: async (ms) => { t += ms; } };
    const entry = [{ pid: 200, blockers: [100], waitEventType: 'Lock' }];
    const b = await pollBlockedControl({ sample: async () => (++calls >= 3 ? entry : []), publishPid: 100, deadlineMs: 1000, intervalMs: 10, ...clock, controlSettled: () => false });
    assert.deepEqual(b, { status: 'blocked', pid: 200, polls: 3 });
    t = 0;
    const n = await pollBlockedControl({ sample: async () => [], publishPid: 100, deadlineMs: 100, intervalMs: 10, ...clock, controlSettled: () => false });
    assert.equal(n.status, 'not-observed'); assert.equal(n.polls, 11); assert.equal(t, 100);
    const e = await pollBlockedControl({ sample: async () => [], publishPid: 100, deadlineMs: 100, intervalMs: 10, ...clock, controlSettled: () => true });
    assert.equal(e.status, 'settled-early');
  });
  it('retry only on exact lock-timeout while eligible; documented outcomes per action', () => {
    assert.equal(retryDecision(LOCK_TIMEOUT_CODE, true), true);
    assert.equal(retryDecision(LOCK_TIMEOUT_CODE, false), false);
    for (const c of ['conflict', 'not-eligible', 'db:deadlock', 'committed', 'never-started']) assert.equal(retryDecision(c, true), false, c);
    assert.equal(controlOutcomeDocumented('cancelOperation', 'committed', 1), false);
    assert.equal(controlOutcomeDocumented('cancelOperation', 'not-eligible', 0), true);
    assert.equal(controlOutcomeDocumented('revokeGrant', 'committed', 1), true);
    assert.equal(controlOutcomeDocumented('revokeGrant', 'conflict', 0), false);
  });
});

describe('R12-07 pure strict PID matching and complete-row snapshots', () => {
  const E = (pid, blockers) => ({ pid, blockers, waitEventType: 'Lock' });
  it('strict own PID: only the exact captured PID satisfies; undefined own PID is none', () => {
    assert.deepEqual(findBlockedControl([E(200, [100]), E(300, [100])], 100, undefined, { controlPid: 200 }), { status: 'blocked', pid: 200 });
    assert.equal(findBlockedControl([E(300, [100])], 100, undefined, { controlPid: 200 }).status, 'none');
    assert.equal(findBlockedControl([E(200, [100])], 100, undefined, { controlPid: undefined }).status, 'none');
    assert.equal(findBlockedControl([E(200, [999])], 100, undefined, { controlPid: 200 }).status, 'none');
  });
  // fake SQL keyed by statement; every retained table returns full row text.
  const fakeSql = (rows) => ({ query: async (text) => {
    if (/FROM fixture_campaign/.test(text)) return { rows: [{ current_view: 'v', published_scene_id: null, active_operation_id: 'op' }] };
    if (/FROM fixture_operation/.test(text)) return { rows: [{ phase: rows.phase ?? 'result-ready', row_text: rows.op ?? '(op,result-ready)' }] };
    if (/FROM library_stage/.test(text)) return { rows: [{ state: 'sealed', pending_invocation_id: null, row_text: rows.stage ?? '(stage,sealed)' }] };
    if (/FROM library_adoption/.test(text)) return { rows: [] };
    if (/FROM library_root/.test(text)) return { rows: [{ v: rows.roots ?? '(0,r0,digest-a)' }] };
    if (/FROM library_member_slot/.test(text)) return { rows: [{ v: rows.slots ?? '(s1,path)' }] };
    if (/FROM library_member_version/.test(text)) return { rows: [{ v: rows.members ?? '(v1,title-a)' }] };
    if (/FROM fixture_scene/.test(text)) return { rows: [{ v: '' }] };
    if (/FROM library_preparation/.test(text)) return { rows: [{ v: rows.prep ?? '(p1,verified)' }] };
    throw new Error(`unexpected ${text}`);
  } });
  const ids = { ownerId: 'o', campaignId: 'c', operationId: 'op', stageId: 'st', storyLibraryId: 'lib', sceneId: 'sc' };
  it('snapshot detects a changed row content when ids and counts are unchanged (root, slot, version, preparation)', async () => {
    const base = await snapshotAdoption(fakeSql({}), ids);
    assert.ok(retainedRowsEqual(base, await snapshotAdoption(fakeSql({}), ids)));
    for (const change of [{ roots: '(0,r0,digest-b)' }, { slots: '(s1,other)' }, { members: '(v1,title-b)' }, { prep: '(p1,quarantined)' }]) {
      const changed = await snapshotAdoption(fakeSql(change), ids);
      assert.equal(retainedRowsEqual(base, changed), false, JSON.stringify(change));
      assert.equal(retainedRowsEqual(base, changed, { allowControlTransition: true }), false, `control-first ${JSON.stringify(change)}`);
    }
  });
  it('control-first: legitimate control transition (operation phase/row terminated) accepted; adoption rows changing is not', async () => {
    const base = await snapshotAdoption(fakeSql({}), ids);
    const terminated = await snapshotAdoption(fakeSql({ phase: 'terminated', op: '(op,terminated)' }), ids);
    assert.equal(retainedRowsEqual(base, terminated), false);
    assert.equal(retainedRowsEqual(base, terminated, { allowControlTransition: true }), true);
    const both = await snapshotAdoption(fakeSql({ phase: 'terminated', op: '(op,terminated)', members: '(v1,title-b)' }), ids);
    assert.equal(retainedRowsEqual(base, both, { allowControlTransition: true }), false);
  });
});

describe('R12-07 part b two-order concurrency (recording adapter, NOT native)', () => {
  for (const id of Object.keys(AFTER)) {
    it(`${id}: blocked by exact PID, released, outcome observed => PASS`, async () => {
      const { receipt, W } = await run(id, { hold: true });
      assert.equal(receipt.status, 'PASS', `${receipt.reason} ${JSON.stringify(receipt.observed)}`);
      assert.equal(W.calls, 1);
      assert.equal(receipt.observed.controlBlockedByOriginalPid, true);
    });
  }
  for (const id of ['a5-revoke-before-adopt', 'a5-cancel-before-adopt', 'a5-owner-disable-before-adopt']) {
    it(`${id}: control commits first, publication refused not-eligible, nothing adopted => PASS`, async () => {
      const { receipt } = await run(id, {});
      assert.equal(receipt.status, 'PASS', `${receipt.reason} ${JSON.stringify(receipt.observed)}`);
    });
  }
  it('control-first: selector advanced although control won => FAIL', async () => {
    const { receipt } = await run('a5-revoke-before-adopt', { advanceOnControlFirst: true });
    assert.equal(receipt.status, 'FAIL');
  });
  it('control-first: origin under tx in a CONTROL composition => FAIL', async () => {
    const { receipt } = await run('a5-revoke-before-adopt', { controlTx: true });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /originUnderTransaction/);
  });
  it('blocker PID absent from pg_blocking_pids => HOLD (not PASS), without real sleeping', async () => {
    const { receipt } = await run('a5-revoke-after-adopt', { hold: true, sample: () => [{ pid: 200, wait_event_type: 'Lock', blockers: '999' }] });
    assert.equal(receipt.status, 'HOLD'); assert.match(receipt.reason, /controlBlockedByOriginalPid/);
  });
  it('control not blocked (finishes while original holds) => FAIL impossible serialization', async () => {
    const { receipt } = await run('a5-revoke-after-adopt', { sample: () => [] });
    assert.equal(receipt.status, 'FAIL'); assert.equal(receipt.reason, 'mismatch:controlBlockedByOriginalPid');
  });
  it('lock-timeout of the blocked control is retried exactly once when still eligible => PASS', async () => {
    const { receipt, W } = await run('a5-revoke-after-adopt', { control: async (action, attempt, c) => {
      if (attempt === 1) { await c.donePromise; throw lockTimeout(); }
      c.apply(action);
    } });
    assert.equal(receipt.status, 'PASS', `${receipt.reason} ${JSON.stringify(receipt.observed)}`);
    assert.equal(W.calls, 2);
  });
  it('non lock-timeout error is NOT retried; refusal preserved => FAIL', async () => {
    const { receipt, W } = await run('a5-revoke-after-adopt', { control: async (action, attempt, c) => { await c.donePromise; throw new LibraryError('conflict'); } });
    assert.equal(W.calls, 1);
    assert.equal(receipt.status, 'FAIL'); assert.equal(receipt.reason, 'mismatch:controlOutcomeDocumented');
  });
  it('terminate succeeding after publication (ineligible) => FAIL', async () => {
    const { receipt } = await run('a5-cancel-after-adopt', { hold: true, control: async (action, attempt, c) => { await c.donePromise; c.apply(action); } });
    assert.equal(receipt.status, 'FAIL');
  });
  it('terminate lock-timeout after publication is not retried as an ordinary retry; a SEPARATE post-release observation yields documented not-eligible => PASS', async () => {
    const { receipt, W } = await run('a5-cancel-after-adopt', { control: async (a, attempt, c) => {
      await c.donePromise; if (attempt === 1) throw lockTimeout(); throw new LibraryError('not-eligible');
    } });
    assert.equal(W.calls, 2); assert.equal(receipt.status, 'PASS', `${receipt.reason}`);
    assert.equal(receipt.observed.controlRetriedOnlyOnLockTimeout, true);
  });
  it('NEGATIVE: lock-timeout alone is NOT accepted as the cancellation refusal => FAIL', async () => {
    const { receipt } = await run('a5-cancel-after-adopt', { control: async (a, attempt, c) => { await c.donePromise; throw lockTimeout(); } });
    assert.equal(receipt.status, 'FAIL'); assert.equal(receipt.reason, 'mismatch:controlOutcomeDocumented');
    assert.equal(controlOutcomeDocumented('cancelOperation', LOCK_TIMEOUT_CODE, 0), false);
  });
  it('NEGATIVE (decoder): application-wrapped not-eligible is the refusal; wrapped/direct lock-timeout, commit-unknown and an unrelated LibraryError code are not', async () => {
    const wrapped = (e) => { const d = new DatabaseTransactionError('application', 'wrapped'); d.cause = e; return d; };
    assert.equal(nativeErrorCode(new LibraryError('not-eligible')), 'not-eligible');
    assert.equal(nativeErrorCode(wrapped(new LibraryError('not-eligible'))), 'not-eligible');
    assert.equal(nativeErrorCode(lockTimeout()), LOCK_TIMEOUT_CODE);
    assert.equal(nativeErrorCode(new DatabaseTransactionError('commit-unknown', 'x')), 'db:commit-unknown');
    for (const e of [lockTimeout(), new DatabaseTransactionError('commit-unknown', 'x'), wrapped(new LibraryError('conflict')), new LibraryError('conflict')]) {
      assert.equal(controlOutcomeDocumented('cancelOperation', nativeErrorCode(e), 0), false);
    }
    assert.equal(controlOutcomeDocumented('cancelOperation', nativeErrorCode(wrapped(new LibraryError('not-eligible'))), 0), true);
  });
  it('NEGATIVE: unrelated waiter PID (blocked by the original) is rejected; control own PID absent from blockers => HOLD', async () => {
    const { receipt } = await run('a5-revoke-after-adopt', { hold: true, sample: () => [{ pid: 300, wait_event_type: 'Lock', blockers: '100' }] });
    assert.equal(receipt.status, 'HOLD'); assert.match(receipt.reason, /controlBlockedByOriginalPid/);
    assert.equal(receipt.observed.controlBlockedPidIsOwnCapturedPid, undefined);
  });
  it('NEGATIVE: control own PID NOT captured => HOLD even when a waiter is blocked by the original', async () => {
    const { receipt } = await run('a5-revoke-after-adopt', { hold: true, ownPid: null });
    assert.equal(receipt.status, 'HOLD'); assert.match(receipt.reason, /controlBlocked/);
  });
  it('own captured PID matched exactly: PASS and observed own PID equality; a different own PID => HOLD', async () => {
    const ok = await run('a5-owner-disable-after-adopt', { hold: true, ownPid: 222, sample: () => [{ pid: 222, wait_event_type: 'Lock', blockers: '100' }] });
    assert.equal(ok.receipt.status, 'PASS', ok.receipt.reason); assert.equal(ok.receipt.observed.controlBlockedPidIsOwnCapturedPid, true);
    const other = await run('a5-owner-disable-after-adopt', { hold: true, ownPid: 223, sample: () => [{ pid: 222, wait_event_type: 'Lock', blockers: '100' }] });
    assert.equal(other.receipt.status, 'HOLD');
  });
  it('returned receipt differing from the committed row => FAIL', async () => {
    const { receipt } = await run('a5-owner-disable-after-adopt', { hold: true, receiptBad: true });
    assert.equal(receipt.status, 'FAIL'); assert.equal(receipt.reason, 'mismatch:returnedReceiptEqualsRow');
  });
  it('missing observation => HOLD', () => {
    const def = defOf('a5-cancel-after-adopt');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    const { publishedReceiptAndSelectorPreserved, ...rest } = all; void publishedReceiptAndSelectorPreserved;
    assert.equal(evaluateNativeAdoptionCase(def, all).status, 'PASS');
    assert.equal(evaluateNativeAdoptionCase(def, rest).status, 'HOLD');
  });
});

// ---------------- R12-07 part c: atomic rollback + lost-ACK historical receipt (recording adapter, NOT native) ----------------
import { createFiniteBarrierController } from '../test-dist/fixtures/fault-controller.js';
function partC(k = {}) {
  const r = recordingHost({});
  const W = { calls: 0, roots: 0, adopt: 0, scenes: 0, pub: 0, committed: false };
  const st0 = () => Object.values(r.stages)[0];
  const doCommit = () => {
    const st = st0(); st.sceneId = st.sceneId ?? UU(15);
    const out = commit(r.stages);
    W.roots += 1; W.adopt += 1; W.scenes += 1; W.pub += 1; W.committed = true;
    return out;
  };
  const publishCaller = async (tx, service, input, hooks) => {
    void tx; void service; void input;
    W.calls += 1;
    const st = st0(); st.sceneId = st.sceneId ?? UU(15);
    if (hooks !== undefined && hooks.afterAdoptPrepared) {
      st.roots = 'r0,r1'; st.receipt = { id: 'rcpt-x', digest: HEX('7') }; W.roots += 1; W.adopt += 1; // uncommitted in-tx writes
      await hooks.afterAdoptPrepared();
    }
    if (W.committed) {
      if (k.dupOnReplay) { W.scenes += 1; st0().scenes += ',dup'; }
      if (k.replayMoveSelector) st0().view = canonicalKnowledgeViewText(VIEW0);
      const rc = k.replayReceipt ?? st0().receipt;
      return { receipt: rc, view: k.replayView ?? VIEW1 };
    }
    const out = doCommit();
    if (k.retryTwice && hooks === undefined) { W.roots += 1; W.adopt += 1; }
    return out;
  };
  const compose = ({ scenarioId, barrier }) => ({
    service: {}, authority: {}, observations: { originUnderTransaction: [], observerErrors: [] },
    database: { transaction: async (policy, run) => {
      if (barrier) await barrier.awaitGate({ scenarioId, policyName: policy.name, ordinal: 0, edge: 'before' });
      const saved = JSON.stringify([r.stages, W]);
      let out;
      try { out = await run({ execute: async () => ({ rows: [{ pid: 100 }] }) }); } catch (e) {
        const [s0, w0] = JSON.parse(saved);
        for (const key of Object.keys(s0)) Object.assign(r.stages[key], s0[key]);
        Object.assign(W, w0);
        if (k.afterRollback) k.afterRollback(st0(), W);
        throw new DatabaseTransactionError('application', 'application error', e);
      }
      if (barrier && !k.swallowAck) await barrier.awaitGate({ scenarioId, policyName: policy.name, ordinal: 0, edge: 'after-commit' });
      return out;
    } },
  });
  const override = (text) => {
    let m;
    if ((m = /FROM (library_root|library_adoption|fixture_scene)$/.exec(text))) return [{ n: { library_root: W.roots, library_adoption: W.adopt, fixture_scene: W.scenes }[m[1]] }];
    if (/phase = 'published'$/.test(text)) return [{ n: W.pub }];
    if (/count\(\*\)::int AS n FROM library_adoption WHERE stage_id/.test(text)) return [{ n: W.adopt }];
    if (/FROM library_adoption WHERE stage_id = \$1 LIMIT 1/.test(text)) { const s = st0(); return s.receipt ? [{ receipt_id: s.receipt.id, receipt_digest: s.receipt.digest, admitted_root_id: VIEW1.storyRoot.rootId }] : []; }
    if (/FROM library_root WHERE id = \$1/.test(text)) return [{ ordinal: '1' }];
    if (/FROM fixture_scene WHERE campaign_id = \$1 AND operation_id/.test(text)) { const s = st0(); return W.scenes > 0 ? [{ id: s.sceneId, post_view: s.view }] : []; }
    return null;
  };
  const seed = { seedAdoptionStage: async (id, o) => {
    const st = await r.host.adoptionSeed.seedAdoptionStage(id, o);
    return { ...st, controlCompositions: () => [{ observations: { originUnderTransaction: [], observerErrors: [] } }] };
  } };
  const host = { ...r.host, adoptionSeed: seed, compose, publishCaller,
    openSession: async (l) => { const s = await r.host.openSession(l); return { close: s.close, query: async (t, pr) => { const o = override(t); return o ? { rows: o } : s.query(t, pr); } }; } };
  return { host, W, r };
}
const runC = async (id, k) => { const h = partC(k); return { ...h, receipt: await runNativeAdoptionCase(defOf(id), h.host) }; };
const LATE = 'a5-late-scene-failure-rollback';
const LOST = 'a5-lost-ack-exact-receipt';
const st0of = (h) => Object.values(h.stages)[0];

describe('R12-07 part c late failure atomic rollback (recording adapter, NOT native)', () => {
  it('real fault inside caller tx rolls back every write; exact retry adopts once => PASS', async () => {
    const { receipt, W } = await runC(LATE, {});
    assert.equal(receipt.status, 'PASS', `${receipt.reason} ${JSON.stringify(receipt.observed)}`);
    assert.equal(receipt.observed.faultDbCategory, 'application');
    assert.equal(W.adopt, 1);
  });
  it('partial rollback (scene row present after failure) => FAIL', async () => {
    const { receipt } = await runC(LATE, { afterRollback: (s, W) => { W.scenes = 1; s.scenes = 'leak:h'; } });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /mismatch:(sceneRowDeltaAfterFault|snapshotEqualAfterFault)/);
  });
  it('prepared hash changed => FAIL', async () => {
    const { receipt } = await runC(LATE, { afterRollback: (s) => { s.prep = 'p1:verified:CHANGED'; } });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /mismatch:(snapshotEqualAfterFault|preparedRowsRetained)/);
  });
  it('selector advanced after failed adoption => FAIL', async () => {
    const { receipt } = await runC(LATE, { afterRollback: (s) => { s.view = canonicalKnowledgeViewText(VIEW1); } });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /mismatch:(headAdvanceDeltaAfterFault|snapshotEqualAfterFault)/);
  });
  it('retry adopting twice => FAIL', async () => {
    const { receipt } = await runC(LATE, { retryTwice: true });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /mismatch:(retryRootRowDelta|adoptionRowsAfterRetry)/);
  });
  it('missing observation => HOLD', () => {
    const def = defOf(LATE);
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    const { preparedHashUnchangedAfterFault, ...rest } = all; void preparedHashUnchangedAfterFault;
    assert.equal(evaluateNativeAdoptionCase(def, all).status, 'PASS');
    assert.equal(evaluateNativeAdoptionCase(def, rest).status, 'HOLD');
  });
});

describe('R12-07 part c lost-ACK historical receipt (recording adapter, NOT native)', () => {
  it('ack lost after real commit; fresh exact retry returns the SQL receipt, nothing duplicated => PASS', async () => {
    const { receipt, W } = await runC(LOST, {});
    assert.equal(receipt.status, 'PASS', `${receipt.reason} ${JSON.stringify(receipt.observed)}`);
    assert.equal(receipt.observed.ackLossDbCategory, 'commit-unknown');
    assert.equal(W.adopt, 1); assert.equal(W.scenes, 1);
  });
  it('retry returning a different receipt => FAIL', async () => {
    const { receipt } = await runC(LOST, { replayReceipt: { id: 'other', digest: HEX('8') } });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /mismatch:replayReceipt(Id|Digest)EqualsSql/);
  });
  it('retry duplicating scene => FAIL', async () => {
    const { receipt } = await runC(LOST, { dupOnReplay: true });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /mismatch:(noDuplicateScene|snapshotEqualOnReplay|rowDeltaOnReplay)/);
  });
  it('retry moving the selector => FAIL', async () => {
    const { receipt } = await runC(LOST, { replayMoveSelector: true });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /mismatch:(selectorUnchangedOnReplay|snapshotEqualOnReplay|selectorPostViewEqualsSql)/);
  });
  it('retry post view different from SQL => FAIL', async () => {
    const { receipt } = await runC(LOST, { replayView: VIEW0 });
    assert.equal(receipt.status, 'FAIL'); assert.match(receipt.reason, /mismatch:replayRootIdEqualsSql/);
  });
  it('ACK not actually lost (caller returned) => executor error FAIL, never PASS', async () => {
    const { receipt } = await runC(LOST, { swallowAck: true });
    assert.notEqual(receipt.status, 'PASS');
  });
  it('SQL receipt missing/malformed => replay-vs-SQL observations omitted => HOLD', () => {
    const def = defOf(LOST);
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    const { replayReceiptIdEqualsSql, ...rest } = all; void replayReceiptIdEqualsSql;
    assert.equal(evaluateNativeAdoptionCase(def, rest).status, 'HOLD');
    assert.equal(evaluateNativeAdoptionCase(def, { ...all, replayReceiptIdEqualsSql: false }).status, 'FAIL');
  });
});
