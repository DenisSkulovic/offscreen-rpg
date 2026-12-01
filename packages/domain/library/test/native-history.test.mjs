import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '../test-dist/fixtures/native-target.js';
import { LibraryError } from '@offscreen/library/server';
import * as D from '../test-dist/fixtures/composition.js';

import {
  NATIVE_HISTORY_CASES, NATIVE_HISTORY_POLICIES, NATIVE_NEXT_ITEM_ORDINALS, NATIVE_ORDINALS,
  bodyTerminalOf, rowDeltas, originDeltas, evaluateNativeCase, runNativeHistoryCase,
} from '../test-dist/fixtures/native-history.js';

describe('native-history registry (offline, no connection)', () => {
  it('pins the TASKS ordinals', () => {
    assert.deepEqual(NATIVE_ORDINALS.firstPublic, {
      reserve: 0, verifiedReplayCheck: 1, initialCount: 2, itemCount: 3, permit: 4, readNamespace: 5, itemSettlement: 6,
    });
    assert.deepEqual(NATIVE_ORDINALS.read, { capture: 0, finalRead: 1 });
  });
  it('registers the expected unique case ids with discriminators and bounded budgets', () => {
    const ids = NATIVE_HISTORY_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ['a2-historical-asof-filter-cursor', 'a2-scope-denial-zero-origin', 'a3-opening-partial-restart',
      'a3-opening-swapped-mapping', 'a3-opening-authorization-substitution', 'a3-opening-exact-stage-replay',
      'a3-reference-partial-restart', 'a3-reference-mixed-successor-replay']) assert.ok(ids.includes(id), id);
    const budgets = NATIVE_HISTORY_CASES.map((c) => c.budget.budgetKey);
    assert.equal(new Set(budgets).size, budgets.length);
    for (const c of NATIVE_HISTORY_CASES) {
      assert.ok(c.discriminators.length >= 3, c.id);
      assert.ok(c.budget.barrierDeadlineMs <= 15_000 && c.budget.caseDeadlineMs <= 25_000);
      for (const route of c.routes) {
        assert.ok(['library.opening', 'library.reference', 'library.read'].includes(route.policyName));
        if (route.action === 'suppress-ack') assert.equal(route.edge, 'after-commit');
      }
    }
    const route = (id) => NATIVE_HISTORY_CASES.find((c) => c.id === id).routes[0];
    assert.equal(route('a3-opening-lost-reserve-ack').ordinal, 0);
    assert.equal(route('a3-opening-lost-permit-ack').ordinal, 4);
    assert.equal(route('a3-opening-partial-restart').ordinal, 6);
    assert.equal(route('a2-read-revoke-before-final').ordinal, 1);
    assert.equal(route('a2-read-revoke-before-final').requiresBodyTerminal, true);
    assert.equal(NATIVE_HISTORY_POLICIES.opening, 'library.opening');
    assert.equal(NATIVE_HISTORY_POLICIES.reference, 'library.reference');
    assert.equal(NATIVE_HISTORY_POLICIES.read, 'library.read');
    for (const id of ['a3-opening-lost-reserve-ack', 'a3-opening-lost-permit-ack', 'a3-opening-partial-restart', 'a3-opening-reserve-before-origin'])
      assert.equal(route(id).policyName, 'library.opening', id);
    assert.equal(route('a3-reference-partial-restart').policyName, 'library.reference');
    assert.equal(route('a2-read-revoke-after-final').policyName, 'library.read');
    assert.deepEqual(NATIVE_NEXT_ITEM_ORDINALS, { itemCount: 7, permit: 8, itemSettlement: 9 });
  });
  it('missing or mismatched discriminators are HOLD/FAIL, never PASS', () => {
    const def = NATIVE_HISTORY_CASES.find((c) => c.id === 'a3-opening-exact-stage-replay');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeCase(def, all).status, 'PASS');
    const { sameFence, ...missing } = all; void sameFence;
    assert.equal(evaluateNativeCase(def, missing).status, 'HOLD');
    assert.equal(evaluateNativeCase(def, { ...all, originDeltaOnReplay: 1 }).status, 'FAIL');
    assert.equal(evaluateNativeCase(def, undefined).status, 'HOLD');
    assert.equal(evaluateNativeCase(def, all, new Error('x')).status, 'FAIL');
  });
  it('importing and running without an authorized target connects to nothing', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(runNativeHistoryCase(NATIVE_HISTORY_CASES[0], { target: {}, ...throwing }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
  });
});

it('mixed-successor case asserts the OLD pinned view (no discarded read)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./fixtures/native-history.ts', import.meta.url), 'utf8');
  assert.ok(!/void old/.test(src) && !/readPassage\(\)\.catch/.test(src));
  assert.ok(/oldPinnedPassageMatches/.test(src) && /oldPinnedViewEqual/.test(src) && /oldPinnedBind/.test(src));
});

// ---- recording-adapter proof (NOT native): hosts below are stubs; no storage/DB/origin is exercised.
const UU = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const NONCE = '0123456789abcdef';
function authorizedTarget() {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lib-native-hist-')));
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

/** Recording host: real wrapDatabase barrier + real runFixtureInvocation ordinals; stub service/SQL. */
function recHost({ scenario = true, ledger = true, body = { ok: true, reason: 'ok' } } = {}) {
  const log = [];
  const st = { revoked: false, gets: 0 };
  const registry = new Map();
  const W1 = ['world/README.md'];
  const ALL = ['world/README.md', 'world/rivers.md'];
  const pageOf = (i, q) => {
    const src = (i.attachmentId === 'attB' ? ALL : W1).filter((p) => p.startsWith(i.prefix) && (q === undefined || p.includes(q)));
    const start = i.continuation ? Number(i.continuation) : 0;
    return { entries: src.slice(start, start + i.limit).map((path) => ({ path })), continuation: start + i.limit < src.length ? String(start + i.limit) : null };
  };
  const compose = ({ scenarioId, barrier }) => {
    const database = D.wrapDatabase({ db: {}, withClient: () => {}, checkConnection: () => {}, telemetrySnapshot: () => {}, close: async () => {}, transaction: async (_p, run) => run({}) }, barrier);
    const observations = { origin: [], originUnderTransaction: [], observerErrors: [] };
    const composed = { database, observations };
    composed.service = { mission: () => ({
      browse: async (i) => { log.push(['browse', i.query === undefined]); return pageOf(i, undefined); },
      find: async (i) => { log.push(['find', i.query]); return pageOf(i, i.query); },
      read: async (i) => {
        log.push(['read', scenarioId, i.handle]);
        if (scenarioId === 'a2-scope-denial-zero-origin' && i.handle === 'hB') throw new LibraryError('not-eligible');
        await database.transaction({ name: 'library.read' }, async () => {});
        st.gets += 1;
        const seq = st.gets;
        for (const event of ['send-start', 'send-settled', 'body-terminal']) observations.origin.push({ scopeId: 's1', sequence: seq, event, method: 'GET' });
        log.push(['d01-get', scenarioId]);
        await database.transaction({ name: 'library.read' }, async () => { if (st.revoked) throw new LibraryError('not-eligible'); });
        return { slice: { text: 'x' } };
      },
    }) };
    registry.set(composed, `comp-${registry.size + 1}`);
    return composed;
  };
  const scenarioObj = { w1: { members: [{ path: 'world/README.md' }], rootId: 'rootW1', digest: 'dw1' }, w2: { delta: { added: [{ path: 'world/rivers.md' }] }, rootId: 'rootW2', digest: 'dw2' },
    b: { scope: { s: 2 } }, w2View: { root: 'rootW2' }, w2AttachmentId: 'attB' };
  const host = {
    target: authorizedTarget(),
    openSession: async () => ({
      query: async (t) => (/fixture_owner|fixture_publisher/.test(t) ? { rows: [{ id: 'o', enabled: !st.revoked, epoch: st.revoked ? 1 : 0 }] } : { rows: [{ n: 0 }] }),
      close: async () => {},
    }),
    compose,
    originCounts: async () => ({ s1: { get: st.gets, head: 0, put: 0, other: 0 } }),
    seed: { seedHistory: async () => ({
      scope: { s: 1 }, oldView: { root: 'rootW1' }, attachmentId: 'attA', filterPrefix: 'world/', limit: 1,
      expectedFilteredPages: [['world/README.md']], readHandle: 'hA', foreignHandle: 'hB',
      revokeReadAuthority: async () => { log.push(['revoke', st.gets]); st.revoked = true; },
      ...(scenario ? { scenario: scenarioObj } : {}),
    }) },
    ...(ledger ? { ledger: { retained: () => [...registry].map(([composed, compositionId]) => ({ compositionId, composed })), compareBodyTerminal: (x) => { log.push(['cmp', x.sequence, x.originSequenceCutoff, x.requireTerminal]); return body; } } } : {}),
  };
  return { host, log, st };
}
const def = (id) => NATIVE_HISTORY_CASES.find((c) => c.id === id);

describe('A2 executors against a recording host (recording-adapter proof, NOT native)', () => {
  it('historical: ordered pages, termination, empty-query browse, nonblank find, scoped zero deltas -> PASS', async () => {
    const { host, log } = recHost();
    const rcpt = await runNativeHistoryCase(def('a2-historical-asof-filter-cursor'), host);
    assert.equal(rcpt.status, 'PASS', JSON.stringify(rcpt));
    assert.equal(rcpt.observed.pagesActual, '[["world/README.md"]]');
    assert.ok(log.some((l) => l[0] === 'browse' && l[1] === true));
    assert.ok(log.some((l) => l[0] === 'find' && l[1] === 'README'));
  });
  it('historical: missing scenario is HOLD, never PASS', async () => {
    const { host } = recHost({ scenario: false });
    assert.equal((await runNativeHistoryCase(def('a2-historical-asof-filter-cursor'), host)).status, 'HOLD');
  });
  it('denial: B positive first, crossed handle refused, scoped origin delta 0 -> PASS', async () => {
    const { host, log } = recHost();
    const rcpt = await runNativeHistoryCase(def('a2-scope-denial-zero-origin'), host);
    assert.equal(rcpt.status, 'PASS', JSON.stringify(rcpt));
    const reads = log.filter((l) => l[0] === 'read');
    assert.equal(reads[0][1], 'a2-scope-denial-zero-origin-b');
    assert.equal(reads[1][1], 'a2-scope-denial-zero-origin');
    assert.equal(rcpt.observed.originDelta, 0);
  });
  it('revoke before final: positive first, control at before-edge after real body terminal, refusal -> PASS', async () => {
    const { host, log } = recHost();
    const rcpt = await runNativeHistoryCase(def('a2-read-revoke-before-final'), host);
    assert.equal(rcpt.status, 'PASS', JSON.stringify(rcpt));
    assert.ok(log.findIndex((l) => l[0] === 'd01-get' && l[1].endsWith('-positive')) < log.findIndex((l) => l[0] === 'revoke'));
    const cmp = log.find((l) => l[0] === 'cmp');
    assert.deepEqual(cmp.slice(1), [2, 2, true]);
    assert.ok(log.findIndex((l) => l[0] === 'cmp') < log.findIndex((l) => l[0] === 'revoke'));
    assert.equal(rcpt.observed.refusalCode, 'not-eligible');
    assert.equal(rcpt.observed.originAtHoldIsActualRead, true);
  });
  it('revoke after final: authorized content returned, control later -> PASS', async () => {
    const { host } = recHost();
    const rcpt = await runNativeHistoryCase(def('a2-read-revoke-after-final'), host);
    assert.equal(rcpt.status, 'PASS', JSON.stringify(rcpt));
    assert.equal(rcpt.observed.returnedContent, true);
    assert.equal(rcpt.observed.laterReadRefused, true);
  });
  it('no ledger => HOLD (missing bodyTerminalObserved); ledger denial => control skipped, FAIL', async () => {
    const none = recHost({ ledger: false });
    const hold = await runNativeHistoryCase(def('a2-read-revoke-before-final'), none.host);
    assert.equal(hold.status, 'HOLD');
    assert.equal(hold.reason, 'missing-discriminator:bodyTerminalObserved');
    assert.ok(!none.log.some((l) => l[0] === 'revoke'));
    const denied = recHost({ body: { ok: false, reason: 'selected-get-body-not-terminal' } });
    const fail = await runNativeHistoryCase(def('a2-read-revoke-before-final'), denied.host);
    assert.equal(fail.status, 'FAIL');
    assert.ok(!denied.log.some((l) => l[0] === 'revoke'));
  });
});

describe('bodyTerminalOf (recording ledger, not native)', () => {
  const composed = { observations: { origin: [
    { scopeId: 's1', sequence: 1, event: 'send-start', method: 'PUT' },
    { scopeId: 's1', sequence: 2, event: 'send-start', method: 'GET' },
    { scopeId: 's1', sequence: 3, event: 'send-start', method: 'HEAD' },
  ] } };
  it('derives selected GET and cutoff from the actual observations and delegates to the ledger', () => {
    const seen = [];
    const host = { ledger: { retained: () => [{ compositionId: 'comp-9', composed }], compareBodyTerminal: (x) => { seen.push(x); return { ok: true, reason: 'ok' }; } } };
    assert.deepEqual(bodyTerminalOf(host, composed), { ok: true, reason: 'ok' });
    assert.deepEqual(seen[0], { compositionId: 'comp-9', scopeId: 's1', sequence: 2, requireTerminal: true, originSequenceCutoff: 3 });
  });
  it('no ledger => undefined (HOLD); unregistered or no GET => not ok', () => {
    assert.equal(bodyTerminalOf({}, composed), undefined);
    assert.equal(bodyTerminalOf({ ledger: { retained: () => [], compareBodyTerminal: () => ({ ok: true, reason: 'ok' }) } }, composed).reason, 'composition-not-registered');
    const noGet = { observations: { origin: [] } };
    assert.equal(bodyTerminalOf({ ledger: { retained: () => [{ compositionId: 'c', composed: noGet }], compareBodyTerminal: () => ({ ok: true, reason: 'ok' }) } }, noGet).reason, 'no-selected-get');
  });
});

describe('scoped deltas (not absolute counts)', () => {
  it('row and origin deltas subtract the pre-action snapshot', () => {
    assert.deepEqual(rowDeltas({ a: 5, b: 2 }, { a: 5, b: 3 }), { a: 0, b: 1 });
    const a = { s1: { get: 4, head: 0, put: 2, other: 0 }, s2: { get: 0, head: 0, put: 0, other: 0 } };
    const b = { s1: { get: 4, head: 0, put: 2, other: 0 }, s2: { get: 1, head: 0, put: 0, other: 0 } };
    assert.deepEqual(originDeltas(a, b), { total: 1, byScope: { s1: 0, s2: 1 } });
  });
});

it('source: A2 executors keep positive-first ordering, real control, ledger gating and no literal originUnderTransaction zero', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./fixtures/native-history.ts', import.meta.url), 'utf8');
  assert.ok(src.indexOf('originalAuthorizationPositive: positiveCode') > 0);
  assert.ok(src.indexOf('const positiveCode') < src.indexOf('await pausedRun(caseId, route'));
  assert.ok(/seed\.revokeReadAuthority\(\)/.test(src) && /bodyTerminalOf\(host, composed\)/.test(src));
  assert.ok(!/originUnderTransaction: 0/.test(src));
  assert.ok(!/r\((O\.|NATIVE_ORDINALS)/.test(src), 'every r() call names its policy first');
});

// ---- A3 recording-adapter proof (NOT native): stub service/SQL, real executors and real runFixtureInvocation.
function a3Host({ swapLeak = false, subAccepts = false } = {}) {
  const log = [];
  const counts = { A: { get: 0, head: 0, put: 0, other: 0 }, B: { get: 0, head: 0, put: 0, other: 0 } };
  let rows = 0;
  const iss = (p) => ({ permissionId: p, releaseId: 'rel' });
  const composeFn = ({ scenarioId, variant, lockOpening }) => {
    const observations = { origin: [], originUnderTransaction: [], observerErrors: [] };
    const real = async () => ({ attachments: [{ issuer: iss('permA') }] });
    const lock = lockOpening ? lockOpening(real) : real;
    const database = { transaction: async (_p, run) => run({}) };
    const service = {
      publication: { verifyOpening: async (_tx, _id, prepared) => {
        const b = await lock({}, 'iA');
        log.push(['verify', b.attachments[0].issuer.permissionId, prepared]);
        if (!subAccepts && (b.attachments[0].issuer.permissionId !== 'permA' || prepared !== 'prepA')) throw new LibraryError('conflict');
        return {};
      } },
      reference: { prepareReference: async () => { if (variant === 'swapped') { if (swapLeak) counts.B.get += 1; throw new LibraryError('conflict'); } return 'prepW2'; },
        admitReference: async () => 'rootW2' },
      history: () => ({ readPassage: async () => ({ passage: { title: 't', paragraphs: ['p'] }, view: 'oldView' }) }),
      mission: () => ({ browse: async () => ({ entries: [{ path: 'world/README.md' }], continuation: null }) }),
    };
    void scenarioId;
    return { database, service, observations };
  };
  return { log, counts, composeFn, rows: () => rows };
}
describe('A3 executors against recording hosts (NOT native)', () => {
  it('substitution: source wires the REAL-authority decorator, B issuer only, A original receipt (admission needs real SQL: native, NOT RUN)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./fixtures/native-history.ts', import.meta.url), 'utf8');
    assert.ok(/const binding = await real\(tx, intentId\)/.test(src) && /issuer: sc\.bIssuer/.test(src));
    assert.ok(/admitKind\('opening', decorated, a, sc\.aPrepared\)/.test(src) && /admitKind\('opening', plain, a, sc\.bPrepared\)/.test(src));
    assert.ok(src.indexOf("admitKind('opening', plain, a, sc.aPrepared)") > src.indexOf("admitKind('opening', plain, a, sc.bPrepared)"));
  });
  it('missing scenario seeds are HOLD', async () => {
    const host = { target: authorizedTarget(), openSession: async () => ({ query: async () => ({ rows: [] }), close: async () => {} }), compose: () => ({}), originCounts: async () => ({}), seed: { seedMixedSuccessor: async () => ({}) } };
    for (const id of ['a3-opening-authorization-substitution', 'a3-reference-swapped-mapping', 'a3-reference-mixed-successor-replay'])
      assert.equal((await runNativeHistoryCase(def(id), host)).status, 'HOLD', id);
  });
  it('wrong namespace: refusal before origin passes; a foreign-scope probe fails', async () => {
    for (const leak of [false, true]) {
      const h = a3Host({ swapLeak: leak });
      const mk = (id) => ({ ownerId: 'o', intentId: id, key: {}, scope: { scopeId: id === 'ia' ? 'A' : 'B' } });
      const sc = { a: { reserved: mk('ia') }, b: { reserved: mk('ib') }, scopesDistinct: true, identicalDocument: true, identicalRevision: true };
      let n = 0;
      const host = { target: authorizedTarget(), compose: h.composeFn, originCounts: async () => ({ A: { ...h.counts.A }, B: { ...h.counts.B } }), seed: { seedNamespaceSwap: async () => sc },
        openSession: async () => ({ query: async (t, v) => (/library_scope/.test(t) ? { rows: [{ namespace_digest: v[0], namespace_descriptor: String(v[0]) }] } : { rows: [{ n }] }), close: async () => {} }) };
      const rcpt = await runNativeHistoryCase(def('a3-reference-swapped-mapping'), host);
      assert.equal(rcpt.status, leak ? 'FAIL' : 'PASS', JSON.stringify(rcpt));
    }
  });
});

// ---- R12-05: partial-restart custody ports against RECORDING adapters (NOT native; no DB/storage/process is exercised).
import * as JN from '../test-dist/fixtures/native-journey.js';

const RUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HEXD = (c) => c.repeat(64);

function restartHost(kind, { seedKeyOverride, mutateAfterFirst } = {}) {
  const intentId = RUID(77);
  const reqDigest = HEXD('a');
  const table = kind === 'opening' ? 'library_opening_preparation' : 'library_reference_preparation';
  const st = {
    prep: null, intent: null, charges: [], counts: {}, origin: 0, log: [], recoverKeys: [], seedCalls: 0, prepareCalls: 0, composes: [],
    recoverOrigin: 1, recoverAddsCharge: false,
  };
  const seedRows = () => {
    st.prep = { id: intentId, request_digest: reqDigest, scope_id: RUID(1), namespace_digest: HEXD('c'), budget_id: RUID(5), status: 'reserved', attempt_count: 1 };
    st.intent = { id: intentId, kind, request_digest: reqDigest, state: 'reserved' };
    st.charges = [{ id: RUID(9), budget_id: RUID(5), units: 1 }];
    st.counts = { [table]: 1, fixture_intent: 1, library_budget_charge: 1 };
  };
  const query = async (text, values = []) => {
    st.log.push(text);
    if (/count\(\*\)/.test(text)) {
      const t = /FROM (\w+)/.exec(text)[1];
      return { rows: [{ n: st.counts[t] ?? 0 }] };
    }
    if (new RegExp(`FROM ${table} p WHERE`).test(text)) {
      return { rows: st.prep && String(values[0]) === st.prep.id ? [{ ...st.prep, row_json: JSON.stringify(st.prep) }] : [] };
    }
    if (/FROM fixture_intent i WHERE/.test(text)) {
      return { rows: st.intent && String(values[0]) === st.intent.id ? [{ ...st.intent, row_json: JSON.stringify(st.intent) }] : [] };
    }
    if (/FROM library_budget_charge c/.test(text)) return { rows: st.charges.map((c) => ({ row_json: JSON.stringify(c) })) };
    return { rows: [] };
  };
  const compose = ({ scenarioId, barrier }) => {
    st.composes.push(scenarioId);
    const base = { db: {}, withClient: () => {}, checkConnection: () => {}, telemetrySnapshot: () => {}, close: async () => {}, transaction: async (_p, run) => run({}) };
    const database = D.wrapDatabase(base, barrier);
    const policy = { name: kind === 'opening' ? 'library.opening' : 'library.reference' };
    const prepare = async () => {
      st.prepareCalls += 1;
      for (let i = 0; i < 7; i += 1) {
        await database.transaction(policy, async () => { if (i === 3 || i === 6) st.origin += 1; });
        if (i === 0) seedRows();
      }
      return 'prepared';
    };
    const service = {
      publication: { prepareOpening: prepare },
      reference: { prepareReference: prepare },
      recovery: {
        recoverOpening: async (k) => { st.recoverKeys.push(k); st.origin += st.recoverOrigin; st.prep.status = 'verified'; if (st.recoverAddsCharge) st.counts.library_budget_charge += 1; return 'ref'; },
        recoverReference: async (k) => { st.recoverKeys.push(k); st.origin += st.recoverOrigin; st.prep.status = 'verified'; if (st.recoverAddsCharge) st.counts.library_budget_charge += 1; return 'ref'; },
      },
    };
    return { database, service, observations: { origin: [], originUnderTransaction: [], observerErrors: [] } };
  };
  const host = {
    target: authorizedTarget(),
    openSession: async () => ({ query, close: async () => {} }),
    compose,
    originCounts: async () => ({ A: { get: st.origin, head: 0, put: 0, other: 0 } }),
    seed: {
      seedOpening: async () => { st.seedCalls += 1; return { ownerId: 'o', intentId, key: seedKeyOverride ?? { originalId: intentId, expectedRequestDigest: reqDigest } }; },
      seedReference: async () => { st.seedCalls += 1; return { ownerId: 'o', intentId, key: seedKeyOverride ?? { originalId: intentId, expectedRequestDigest: reqDigest } }; },
    },
  };
  void mutateAfterFirst;
  return { host, st, intentId, reqDigest };
}

async function runWorkerOnce(host, id, phase, executorId, checkpoint) {
  const sent = [];
  await JN.runNativeWorker({
    phase, selection: JN.resolveNativeSelection({ case: id }), sourceSha: 'a'.repeat(40), now: () => 0, send: (m) => sent.push(m), host,
    sessionNonce: 'N1', executorId, custodyPorts: JN.custodyPortsOf(id), ...(checkpoint ? { checkpoint } : {}),
  });
  return sent;
}

for (const [kind, id] of [['opening', 'a3-opening-partial-restart'], ['reference', 'a3-reference-partial-restart']]) {
  describe(`${id} custody ports (recording adapters; NOT native)`, () => {
    it('first worker: real prepare to ordinal 6 ack-suppressed, strictly valid bounded checkpoint from SQL-read key', async () => {
      const h = restartHost(kind);
      const [m] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      assert.equal(m.type, 'checkpoint');
      assert.equal(m.checkpoint.key, `${h.intentId}:${h.reqDigest}`);
      assert.equal(m.checkpoint.namespace, `${RUID(1)}:${HEXD('c')}`);
      assert.match(m.checkpoint.sqlStateDigest, /^[0-9a-f]{64}$/);
      assert.equal(m.checkpoint.executorId, RUID(101));
      assert.equal(m.checkpoint.originDelta, 2);
      assert.deepEqual(T.parseCheckpoint(m.checkpoint), m.checkpoint);
      assert.equal(h.st.recoverKeys.length, 0, 'the first worker never recovers');
      assert.equal(h.st.prepareCalls, 1);
    });
    it('first worker holds (no checkpoint) when the seed key disagrees with the retained SQL capture', async () => {
      const h = restartHost(kind, { seedKeyOverride: { originalId: RUID(77), expectedRequestDigest: HEXD('b') } });
      const [m] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      assert.equal(m.type, 'selection-receipt');
      assert.equal(m.receipt.reason, 'seed-key-capture-mismatch');
    });
    it('recovery: SQL-reconstructed key/namespace verified before effects, exact recovery, no reseed, no writes, PASS with per-worker ledger', async () => {
      const h = restartHost(kind);
      const [cp] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      h.st.log.length = 0;
      const seedsBefore = h.st.seedCalls;
      const [m] = await runWorkerOnce(h.host, id, 'resume', RUID(102), cp.checkpoint);
      assert.equal(m.type, 'selection-receipt');
      assert.equal(m.receipt.status, 'PASS', JSON.stringify(m.receipt));
      assert.deepEqual(h.st.recoverKeys, [{ originalId: h.intentId, expectedRequestDigest: h.reqDigest }]);
      assert.equal(h.st.seedCalls, seedsBefore, 'no reseed');
      assert.equal(h.st.prepareCalls, 1, 'no second prepare of a settled item');
      assert.ok(!h.st.log.some((q) => /\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP)\b/i.test(q)), 'recovery issues no write/reset');
      const first = h.st.log.findIndex((q) => /FROM (library_(opening|reference)_preparation) p/.test(q));
      assert.ok(first >= 0);
      assert.equal(h.st.composes.at(-1), `${id}-restart`);
      assert.deepEqual(m.receipt.ledger, { originDelta: 1, permitDelta: 0 }, 'recovery origin scoped to the recovery worker only');
      const o = m.receipt.cases[0].observed;
      assert.equal(o.firstWorkerOriginDelta, 2);
      assert.equal(o.recoveryWorkerOriginDelta, 1);
      assert.equal(o.firstItemSettledBeforeStop, true);
      assert.equal(o.sqlCaptureMatchesCheckpoint, true);
    });
    it('recovery refuses BEFORE effects on checkpoint/SQL mismatch (key, namespace, digest, absent, wrong selection, same executor)', async () => {
      const h = restartHost(kind);
      const [cp] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      const bad = [
        ['checkpoint-state-mismatch', { sqlStateDigest: HEXD('f') }],
        ['checkpoint-key-mismatch', { key: `${h.intentId}:${HEXD('e')}` }],
        ['checkpoint-namespace-mismatch', { namespace: `${RUID(1)}:${HEXD('e')}` }],
        ['retained-preparation-absent', { key: `${RUID(88)}:${HEXD('a')}` }],
        ['checkpoint-key-malformed', { key: 'label-only' }],
        ['checkpoint-selection-mismatch', { selection: { kind: 'case', id: 'other' } }],
      ];
      for (const [reason, over] of bad) {
        const before = h.st.recoverKeys.length;
        const origin = h.st.origin;
        const [m] = await runWorkerOnce(h.host, id, 'resume', RUID(102), { ...cp.checkpoint, ...over });
        assert.equal(m.receipt.status, 'HOLD', reason);
        assert.equal(m.receipt.reason, reason);
        assert.equal(h.st.recoverKeys.length, before, `${reason}: no recovery call`);
        assert.equal(h.st.origin, origin, `${reason}: no origin`);
      }
      const [same] = await runWorkerOnce(h.host, id, 'resume', RUID(101), cp.checkpoint);
      assert.equal(same.receipt.reason, 'recovery-executor-not-fresh');
      // SQL drifted since the checkpoint (retained state changed): digest differs => HOLD, never recovered
      h.st.charges.push({ id: RUID(10), budget_id: RUID(5), units: 1 });
      const [drift] = await runWorkerOnce(h.host, id, 'resume', RUID(103), cp.checkpoint);
      assert.equal(drift.receipt.reason, 'checkpoint-state-mismatch');
      h.st.prep.namespace_digest = HEXD('d');
      const [ns] = await runWorkerOnce(h.host, id, 'resume', RUID(104), cp.checkpoint);
      assert.equal(ns.receipt.reason, 'checkpoint-namespace-mismatch');
      assert.equal(h.st.recoverKeys.length, 0);
    });
    it('a second charge/permit during recovery is a FAIL (mismatch:chargeRowsStable) with permitDelta measured', async () => {
      const h = restartHost(kind);
      const [cp] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      h.st.recoverAddsCharge = true;
      const [m] = await runWorkerOnce(h.host, id, 'resume', RUID(102), cp.checkpoint);
      assert.equal(m.receipt.status, 'FAIL');
      assert.equal(m.receipt.cases[0].reason, 'mismatch:chargeRowsStable');
      assert.equal(m.receipt.ledger.permitDelta, 1);
    });
    it('the old same-process restart is unreachable: a direct run observes nothing (HOLD) and never prepares/recovers', async () => {
      const h = restartHost(kind);
      const r = await runNativeHistoryCase(def(id), h.host);
      assert.equal(r.status, 'HOLD');
      assert.match(r.reason, /^missing-discriminator:/);
      assert.equal(h.st.prepareCalls, 0);
      assert.equal(h.st.recoverKeys.length, 0);
      assert.equal(h.st.seedCalls, 0);
    });
    it('without supplied custody ports the worker still HOLDs custody-ports-unimplemented', async () => {
      const sent = [];
      await JN.runNativeWorker({ phase: 'run', selection: JN.resolveNativeSelection({ case: id }), sourceSha: 'a'.repeat(40), now: () => 0, send: (m) => sent.push(m), host: restartHost(kind).host, sessionNonce: 'N1', executorId: RUID(101) });
      assert.equal(sent[0].receipt.reason, 'custody-ports-unimplemented');
    });
  });
}
