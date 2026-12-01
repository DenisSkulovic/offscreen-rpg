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
