import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as T from '../test-dist/fixtures/native-target.js';
import { LibraryError } from '@offscreen/library/server';
import * as D from '../test-dist/fixtures/composition.js';
import { DatabaseTransactionError } from '@offscreen/db';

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

/**
 * Recording host: real wrapDatabase barrier + real runFixtureInvocation ordinals; stub service/SQL rows.
 * `k` knobs make the stub rows/behavior DIFFER from the happy-path constants so the real executors must FAIL/HOLD.
 */
function recHost({ scenario = true, ledger = true, body = { ok: true, reason: 'ok' }, k = {} } = {}) {
  const log = [];
  const st = { revoked: false, gets: 0, grant: { state: 'active', epoch: 1 }, ownerEpoch: 0 };
  const registry = new Map();
  const root = (id) => ({ libraryId: 'lib', rootId: id, digest: `d${id}`, format: 'library.root.v1' });
  const m1 = { path: 'world/README.md', slotId: 'slot1', versionId: 'v1', documentId: 'doc1', revisionId: 'rev1', generation: '1' };
  const m2 = { path: 'world/README.md', slotId: 'slot1', versionId: 'v2', documentId: 'doc1', revisionId: 'rev2', generation: '2' };
  const mR = { path: 'world/rivers.md', slotId: 'slotR', versionId: 'vR', documentId: 'docR', revisionId: 'revR', generation: '1' };
  const desc = (m, att, rev) => ({ path: m.path, handle: { attachmentId: att, memberVersionId: m.versionId }, revision: { documentId: m.documentId, revisionId: rev ?? m.revisionId, generation: Number(m.generation) } });
  const SHELF_A = [
    { attachmentId: 'storyA', alias: 'story', purpose: 'story', root: root('storyRootA') },
    { attachmentId: 'attA', alias: 'world', purpose: 'world', releaseId: 'relW1', label: 'W1', root: root(k.shelfWrongRoot ? 'rootW2' : 'rootW1') },
  ];
  const SHELF_B = [
    { attachmentId: 'storyB', alias: 'story', purpose: 'story', root: root('storyRootB') },
    { attachmentId: 'attB', alias: 'world', purpose: 'world', releaseId: 'relW2', label: 'W2', root: root('rootW2') },
  ];
  const all = (att) => (att === 'attB' ? [desc(m2, 'attB'), desc(mR, 'attB')] : [desc(m1, 'attA', k.aRevisionWrong ? 'revX' : undefined)]);
  const pageOf = (i, q) => {
    const src = all(i.attachmentId).filter((d) => d.path.startsWith(i.prefix) && (q === undefined || d.path.includes(q)));
    const start = i.continuation ? Number(i.continuation) : 0;
    return { entries: src.slice(start, start + i.limit), continuation: start + i.limit < src.length ? String(start + i.limit) : null };
  };
  const textOf = (h) => (h.memberVersionId === 'v1' ? (k.aBody ?? 'world one') : h.memberVersionId === 'v2' ? (k.bBody ?? 'world two') : 'rivers two');
  const compose = ({ scenarioId, barrier }) => {
    const database = D.wrapDatabase({ db: {}, withClient: () => {}, checkConnection: () => {}, telemetrySnapshot: () => {}, close: async () => {}, transaction: async (_p, run) => run({}) }, barrier);
    const observations = { origin: [], originUnderTransaction: [], observerErrors: [] };
    const composed = { database, observations };
    composed.service = { mission: ({ view }) => ({
      listShelves: async () => { log.push(['listShelves', view.who]); if (k.discoveryOrigin) st.gets += 1; return view.who === 'B' ? SHELF_B : SHELF_A; },
      browse: async (i) => { log.push(['browse', i.query === undefined]); if (k.discoveryOrigin) st.gets += 1; return pageOf(i, undefined); },
      find: async (i) => { log.push(['find', i.query]); return pageOf(i, i.query); },
      read: async (i) => {
        log.push(['read', scenarioId, i.handle]);
        if (i.handle.attachmentId === 'attB' && view.who === 'A') throw new LibraryError(k.deniedCode ?? 'invalid-input');
        await database.transaction({ name: 'library.read' }, async () => {});
        st.gets += 1;
        const seq = st.gets;
        for (const event of ['send-start', 'send-settled', 'body-terminal']) observations.origin.push({ scopeId: 's1', sequence: seq, event, method: 'GET' });
        log.push(['d01-get', scenarioId]);
        await database.transaction({ name: 'library.read' }, async () => { if (st.revoked && !k.ignoreRevoke) throw new LibraryError('not-eligible'); });
        if (st.revoked && k.recall) throw new LibraryError('not-eligible');
        const mm = i.handle.memberVersionId === 'v1' ? m1 : i.handle.memberVersionId === 'v2' ? m2 : mR;
        const text = st.revoked && k.alterContent ? 'altered' : textOf(i.handle);
        return { descriptor: desc(mm, i.handle.attachmentId, i.handle.memberVersionId === 'v1' && k.aRevisionWrong ? 'revX' : undefined), slice: { text, offset: 0, actualLength: text.length, totalLength: text.length }, sliceSha256: `sha:${text}` };
      },
    }) };
    registry.set(composed, `comp-${registry.size + 1}`);
    return composed;
  };
  const w1 = { members: [m1], rootId: 'rootW1', digest: 'dw1', releaseId: 'relW1', label: 'W1', root: root('rootW1') };
  const w2 = { members: [m2, mR], delta: { added: [mR] }, rootId: 'rootW2', digest: 'dw2', releaseId: 'relW2', label: 'W2', root: root('rootW2') };
  const opened = (story, att, who) => ({ view: { who, storyRoot: root(`storyRoot${who}`) }, admitted: { reserved: { data: { storyAttachmentId: story, attachments: [{ attachmentId: att, alias: 'world', purpose: 'world' }] } } } });
  const scenarioObj = { w1, w2, a: opened('storyA', 'attA', 'A'), b: opened('storyB', 'attB', 'B'),
    b_scope: 1, w2View: { who: 'B' }, w2AttachmentId: 'attB' };
  scenarioObj.b = { ...scenarioObj.b, scope: { s: 2 } };
  const hostObj = {
    target: authorizedTarget(),
    openSession: async () => ({
      query: async (t, v) => {
        if (/FROM library_attachment_grant/.test(t)) return { rows: [{ ...st.grant }] };
        if (/FROM library_member_version v/.test(t)) { const m = v[0] === 'v1' ? m1 : v[0] === 'v2' ? m2 : null; return { rows: m === null ? [] : [{ slot_id: m.slotId, version_id: m.versionId, document_id: m.documentId, revision_id: k.sqlRevisionWrong ? 'revSQL' : m.revisionId, generation: m.generation }] }; }
        if (/FROM fixture_owner WHERE id/.test(t)) return { rows: [{ enabled: true, epoch: st.ownerEpoch }] };
        if (/FROM fixture_owner/.test(t)) return { rows: [{ id: 'o', enabled: true, epoch: st.ownerEpoch }] };
        if (/fixture_publisher/.test(t)) return { rows: [] };
        return { rows: [{ n: 0 }] };
      },
      close: async () => {},
    }),
    compose,
    originCounts: async () => ({ s1: { get: st.gets, head: 0, put: 0, other: 0 } }),
    seed: { seedHistory: async () => ({
      scope: { ownerId: 'owner1', s: 1 }, oldView: { who: 'A', attachments: { id: 'setA' } }, attachmentId: 'attA', filterPrefix: 'world/', limit: 1,
      expectedFilteredPages: [['world/README.md']], readHandle: { attachmentId: 'attA', memberVersionId: 'v1' }, foreignHandle: { attachmentId: 'attB', memberVersionId: 'vR' },
      revokeReadAuthority: async () => {
        const expectedEpoch = st.grant.epoch;
        log.push(['revoke', st.gets]);
        st.revoked = true;
        const epoch = expectedEpoch + (k.epochBump ?? 1);
        st.grant = { state: 'revoked', epoch };
        if (k.ownerChange) st.ownerEpoch += 1;
        return { setId: 'setA', attachmentId: 'attA', expectedEpoch, returned: { attachmentId: 'attA', epoch, state: 'revoked' } };
      },
      ...(scenario ? { scenario: scenarioObj } : {}),
    }) },
    ...(ledger ? { ledger: { retained: () => [...registry].map(([composed, compositionId]) => ({ compositionId, composed })), compareBodyTerminal: (x) => { log.push(['cmp', x.sequence, x.originSequenceCutoff, x.requireTerminal]); return body; } } } : {}),
  };
  return { host: hostObj, log, st };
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

describe('A2 oracles: recording-adapter EXECUTION with stub rows that differ from the happy path (NOT native)', () => {
  const H = 'a2-historical-asof-filter-cursor';
  const run = async (id, k) => runNativeHistoryCase(def(id), recHost({ k }).host);
  it('historical happy path: exact shelves, exact descriptors vs SQL rows, bodies world one / world two, discovery origin 0', async () => {
    const r = await run(H, {});
    assert.equal(r.status, 'PASS', JSON.stringify(r));
    assert.equal(r.observed.aReadBody, 'world one'); assert.equal(r.observed.bReadBody, 'world two');
    assert.equal(r.observed.originOnDiscovery, 0);
    assert.ok(r.observed.originOnContentRead >= 2, 'content reads are measured separately from discovery');
  });
  for (const [name, k, reason] of [
    ['wrong README body', { aBody: 'world two' }, 'mismatch:aReadBody'],
    ['wrong B README body', { bBody: 'world one' }, 'mismatch:bReadBody'],
    ['wrong descriptor revision', { aRevisionWrong: true }, 'mismatch:aReadmeDescriptorExact'],
    ['SQL row revision differs from retained member', { sqlRevisionWrong: true }, 'mismatch:aReadmeDescriptorExact'],
    ['A shelf selects the wrong root', { shelfWrongRoot: true }, 'mismatch:aShelvesExact'],
    ['extra origin in discovery', { discoveryOrigin: true }, 'mismatch:originOnDiscovery'],
  ]) {
    it(`historical FAILs on ${name}`, async () => {
      const r = await run(H, k);
      assert.equal(r.status, 'FAIL', JSON.stringify(r));
      assert.equal(r.reason, reason);
    });
  }
  it('denial FAILs when the crossed handle is refused with a different code than invalid-input', async () => {
    const r = await run('a2-scope-denial-zero-origin', { deniedCode: 'not-eligible' });
    assert.equal(r.status, 'FAIL'); assert.equal(r.reason, 'mismatch:refusalCode');
    assert.equal((await run('a2-scope-denial-zero-origin', {})).observed.refusalCode, 'invalid-input');
  });
  it('revoke: exact grant row active -> revoked (epoch + 1), owner unchanged, control is the revokeAttachment receipt', async () => {
    for (const id of ['a2-read-revoke-before-final', 'a2-read-revoke-after-final']) {
      const r = await run(id, {});
      assert.equal(r.status, 'PASS', JSON.stringify(r));
      assert.equal(r.observed.grantBeforeActual, '{"state":"active","epoch":1}');
      assert.equal(r.observed.grantAfterActual, '{"state":"revoked","epoch":2}');
      assert.equal(r.observed.captureEpochFromSql, true);
    }
  });
  for (const id of ['a2-read-revoke-before-final', 'a2-read-revoke-after-final']) {
    it(`${id}: grant epoch not +1 FAILs`, async () => {
      const r = await run(id, { epochBump: 2 });
      assert.equal(r.status, 'FAIL'); assert.equal(r.reason, 'mismatch:grantEpochPlusOne');
    });
    it(`${id}: owner authorization changed FAILs`, async () => {
      const r = await run(id, { ownerChange: true });
      assert.equal(r.status, 'FAIL'); assert.equal(r.reason, 'mismatch:ownerAuthorizationUnchanged');
    });
  }
  it('BEFORE-final: content returned despite the revoke FAILs; AFTER-final: recall or altered content FAILs', async () => {
    const before = await run('a2-read-revoke-before-final', { ignoreRevoke: true });
    assert.equal(before.status, 'FAIL'); assert.equal(before.reason, 'mismatch:returnedContent');
    const recall = await run('a2-read-revoke-after-final', { recall: true });
    assert.equal(recall.status, 'FAIL'); assert.equal(recall.reason, 'mismatch:returnedContent');
    const alt = await run('a2-read-revoke-after-final', { alterContent: true });
    assert.equal(alt.status, 'FAIL'); assert.equal(alt.reason, 'mismatch:contentMatchesPositive');
  });
  it('a seed without the revoke receipt (old void control) cannot PASS: HOLD/FAIL, never PASS', async () => {
    const h = recHost();
    const seed = h.host.seed.seedHistory;
    h.host.seed.seedHistory = async () => ({ ...(await seed()), revokeReadAuthority: async () => { h.st.revoked = true; } });
    const r = await runNativeHistoryCase(def('a2-read-revoke-before-final'), h.host);
    assert.notEqual(r.status, 'PASS');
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
    recoverOrigin: 1, recoverAddsCharge: false, slots: [], countOverride: {},
    recoverMode: 'ok', firstVerified: true, ackCode: 'uncertain',
  };
  const REV = (c) => ({ documentId: null, revisionId: HEXD(c), generation: 3 });
  const mkAttempt = (slot, c, st2 = 'verified') => ({ attemptNumber: 1, attemptId: RUID(300 + slot), executorId: RUID(101), permitId: RUID(400 + slot), state: st2, confirmedRef: { ...REV(c), documentId: RUID(200 + slot) } });
  const seedRows = () => {
    st.prep = { id: intentId, request_digest: reqDigest, scope_id: RUID(1), namespace_digest: HEXD('c'), budget_id: RUID(5), status: 'reserved', attempt_count: 1 };
    st.intent = { id: intentId, kind, request_digest: reqDigest, state: 'reserved' };
    st.charges = [{ id: RUID(9), budget_id: RUID(5), units: 1, binding_digest: HEXD('7'), charged_bytes: 10 }];
    st.slots = [0, 1, 2].map((k) => ({ originalItemId: RUID(200 + k), originalCanonical: 'c', originalDigest: HEXD('d'), attemptCount: 0, attempts: [], disposition: 'active' }));
    st.counts = { [table]: 1, fixture_intent: 1, library_budget_charge: 1 };
  };
  const query = async (text, values = []) => {
    st.log.push(text);
    if (/count\(\*\)/.test(text)) {
      const t = /FROM (\w+)/.exec(text)[1];
      if (t in st.countOverride) return { rows: st.countOverride[t] };
      return { rows: [{ n: st.counts[t] ?? 0 }] };
    }
    if (new RegExp(`FROM ${table} p WHERE`).test(text)) {
      const col = /p\.(\w+) AS retained_receipt_digest/.exec(text)?.[1];
      return { rows: st.prep && String(values[0]) === st.prep.id ? [{ ...st.prep, retained_receipt_digest: col === undefined ? undefined : st.prep[col], permit_state_text: JSON.stringify(st.slots), row_json: JSON.stringify(st.prep) }] : [] };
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
        try {
          await database.transaction(policy, async () => {
            if (i === 3 || i === 6) st.origin += 1;
            if (i === 6 && st.firstVerified) st.slots[0] = { ...st.slots[0], attemptCount: 1, attempts: [mkAttempt(0, '1')] };
          });
        } catch (error) {
          if (i >= 1 && error instanceof DatabaseTransactionError && error.category === 'commit-unknown') throw new LibraryError(st.ackCode);
          throw error;
        }
        if (i === 0) seedRows();
      }
      return 'prepared';
    };
    const recoverFn = async (k) => {
      st.recoverKeys.push(k); st.origin += st.recoverOrigin; st.prep.status = 'verified';
      const m = st.recoverMode;
      st.slots = st.slots.map((x, idx) => (idx === 0 ? (m === 'reissue-first' ? { ...x, attemptCount: 2, attempts: [...x.attempts, { ...mkAttempt(0, '1'), attemptNumber: 2 }] } : m === 'rev-first' ? { ...x, attempts: [mkAttempt(0, '9')] } : x)
        : (m === 'remaining-unverified' && idx === 2 ? { ...x, attemptCount: 1, attempts: [mkAttempt(idx, '5', 'returned')] } : { ...x, attemptCount: 1, attempts: [mkAttempt(idx, '5')] })));
      if (m === 'charge-mutated') st.charges[0] = { ...st.charges[0], units: 2 };
      if (st.recoverAddsCharge) st.counts.library_budget_charge += 1;
      st.prep[kind === 'opening' ? 'verified_preparation_digest' : 'verified_receipt_digest'] = HEXD(m === 'receipt-mismatch' ? '1' : '8');
      return { id: m === 'wrong-id' ? RUID(78) : k.originalId, digest: HEXD('8') };
    };
    const service = {
      publication: { prepareOpening: prepare },
      reference: { prepareReference: prepare },
      recovery: {
        recoverOpening: async (k) => recoverFn(k),
        recoverReference: async (k) => recoverFn(k),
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
      assert.deepEqual(m.receipt.ledger, { originDelta: 1, permitDelta: 2 }, 'origin (1) and permit transitions (2 remaining slots) are separate measurements');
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
      assert.equal(m.receipt.ledger.permitDelta, 2, 'permit delta comes from permit_state, not charge rows');
    });
    it('first worker: ACK category is the verified public uncertain; db:commit-unknown at ordinal 6 is not accepted', async () => {
      const h = restartHost(kind); h.st.ackCode = 'conflict';
      const [m] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      assert.equal(m.receipt.reason, 'first-ack-not-suppressed');
    });
    it('first worker HOLDs when the first item is not verified in permit_state', async () => {
      const h = restartHost(kind); h.st.firstVerified = false;
      const [m] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      assert.equal(m.receipt.status, 'HOLD'); assert.equal(m.receipt.reason, 'first-item-not-verified');
    });
    it('first worker HOLDs when the first item has a malformed confirmed revision or inconsistent attempt count', async () => {
      for (const [mut, reason] of [[(x) => { x.attempts[0].confirmedRef.revisionId = 'zz'; }, 'first-item-not-verified'], [(x) => { x.attemptCount = 2; }, 'first-item-attempt-history-invalid']]) {
        const h = restartHost(kind);
        const orig = h.host.openSession;
        h.host.openSession = async () => { const sess = await orig(); return { ...sess, query: async (t, v) => { const r = await sess.query(t, v); if (/permit_state/.test(t) || r.rows[0]?.permit_state_text) { const sl = JSON.parse(r.rows[0].permit_state_text); mut(sl[0]); r.rows[0].permit_state_text = JSON.stringify(sl); } return r; } }; };
        const [m] = await runWorkerOnce(h.host, id, 'run', RUID(101));
        assert.equal(m.receipt.reason, reason);
      }
    });
    it('checkpoint digest covers the permit_state: drifting the first item revision HOLDs checkpoint-state-mismatch before recovery', async () => {
      const h = restartHost(kind);
      const [cp] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      h.st.slots[0] = { ...h.st.slots[0], attempts: [{ ...h.st.slots[0].attempts[0], confirmedRef: { ...h.st.slots[0].attempts[0].confirmedRef, generation: 4 } }] };
      const [m] = await runWorkerOnce(h.host, id, 'resume', RUID(102), cp.checkpoint);
      assert.equal(m.receipt.reason, 'checkpoint-state-mismatch');
      assert.equal(h.st.recoverKeys.length, 0);
    });
    for (const [mode, reason] of [
      ['reissue-first', 'mismatch:firstItemAttemptHistoryUnchanged'],
      ['rev-first', 'mismatch:firstItemRevisionUnchanged'],
      ['remaining-unverified', 'mismatch:remainingSlotsAllVerified'],
      ['wrong-id', 'mismatch:recoveredOriginalIds'],
      ['receipt-mismatch', 'mismatch:receiptDigestExact'],
      ['charge-mutated', 'mismatch:chargeRowsExactlyConserved'],
    ]) {
      it(`recovery deviation ${mode} is a FAIL (${reason})`, async () => {
        const h = restartHost(kind);
        const [cp] = await runWorkerOnce(h.host, id, 'run', RUID(101));
        h.st.recoverMode = mode;
        const [m] = await runWorkerOnce(h.host, id, 'resume', RUID(102), cp.checkpoint);
        assert.equal(m.receipt.status, 'FAIL'); assert.equal(m.receipt.cases[0].reason, reason);
      });
    }
    it('origin delta is not a settlement proxy: zero recovery origin still PASSes when permit_state shows all verified; and origin without permit change FAILs', async () => {
      const h = restartHost(kind);
      const [cp] = await runWorkerOnce(h.host, id, 'run', RUID(101));
      h.st.recoverOrigin = 0;
      const [ok] = await runWorkerOnce(h.host, id, 'resume', RUID(102), cp.checkpoint);
      assert.equal(ok.receipt.status, 'PASS', JSON.stringify(ok.receipt));
      assert.equal(ok.receipt.cases[0].observed.recoveryWorkerOriginDelta, 0);
      const h2 = restartHost(kind);
      const [cp2] = await runWorkerOnce(h2.host, id, 'run', RUID(101));
      h2.st.recoverMode = 'remaining-unverified'; h2.st.recoverOrigin = 5;
      const [bad] = await runWorkerOnce(h2.host, id, 'resume', RUID(102), cp2.checkpoint);
      assert.equal(bad.receipt.status, 'FAIL', 'large origin delta cannot stand in for settlement');
    });
    it('missing or non-integer row count for any ROW_TABLES entry never PASSes (HOLD with the table name)', async () => {
      for (const bad of [[], [{ n: 'x' }], [{ n: -1 }], [{ n: 1.5 }], [{ n: null }]]) {
        const h = restartHost(kind);
        h.st.countOverride.library_release = bad;
        const [m] = await runWorkerOnce(h.host, id, 'run', RUID(101));
        assert.equal(m.receipt.status, 'HOLD', JSON.stringify(bad)); assert.equal(m.receipt.reason, 'row-count-unobserved:library_release');
      }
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

// ---- R12-05 group B: opening swapped-mapping executor against a RECORDING host (NOT native).
function openingSwapHost({ identical = true, descChange = false, leak = false, code = 'conflict', rowChange = false } = {}) {
  const counts = { S: { get: 0, head: 0, put: 0, other: 0 }, W: { get: 0, head: 0, put: 0, other: 0 } };
  let desc = 0; let rows = 0;
  const composeFn = ({ variant }) => ({ observations: { origin: [], originUnderTransaction: [], observerErrors: [] }, database: {},
    service: { publication: { prepareOpening: async () => {
      if (variant === 'swapped') { if (leak) counts.W.get += 1; if (descChange) desc += 1; if (rowChange) rows += 1; if (code === 'none') return 'p'; throw new LibraryError(code); }
      return 'prep';
    } } } });
  const mk = (id) => ({ ownerId: 'o', intentId: id, key: {}, scope: { scopeId: id } });
  const sc = { story: { reserved: mk('S') }, world: { reserved: mk('W') }, scopesDistinct: true, identicalDocument: true, identicalRevision: identical, scopes: { story: { scopeId: 'S' }, world: { scopeId: 'W' } } };
  const host = { target: authorizedTarget(), compose: composeFn, originCounts: async () => ({ S: { ...counts.S }, W: { ...counts.W } }), seed: { seedOpeningNamespaceSwap: async () => sc },
    openSession: async () => ({ query: async (t, v) => (/library_scope/.test(t) ? { rows: [{ namespace_digest: `${v[0]}${desc}`, namespace_descriptor: `${v[0]}-d${desc}` }] } : { rows: [{ n: rows }] }), close: async () => {} }) };
  return host;
}
describe('opening namespace swap executor (recording host, NOT native)', () => {
  const run = (o) => runNativeHistoryCase(def('a3-opening-swapped-mapping'), openingSwapHost(o));
  it('identical revision in two distinct scopes, conflict, nothing changed, zero origin: PASS', async () => {
    const r = await run({}); assert.equal(r.status, 'PASS', JSON.stringify(r));
  });
  it('non-identical revision is never PASS', async () => { assert.notEqual((await run({ identical: false })).status, 'PASS'); });
  it('descriptor changed after refusal: FAIL', async () => { assert.equal((await run({ descChange: true })).status, 'FAIL'); });
  it('origin send during refused replay: FAIL', async () => { assert.equal((await run({ leak: true })).status, 'FAIL'); });
  it('refusal code not conflict: FAIL', async () => { assert.equal((await run({ code: 'not-found' })).status, 'FAIL'); });
  it('no refusal at all: FAIL', async () => { assert.equal((await run({ code: 'none' })).status, 'FAIL'); });
  it('missing seed accessor: HOLD', async () => {
    const h = openingSwapHost(); delete h.seed.seedOpeningNamespaceSwap;
    assert.equal((await runNativeHistoryCase(def('a3-opening-swapped-mapping'), h)).status, 'HOLD');
  });
});

// ---- R12-05 group C: row-count completeness and ACK categories (recording adapters; NOT native).
import { ROW_TABLES, assertCompleteRowCounts, NATIVE_ACK_LOSS_CODES } from '../test-dist/fixtures/native-history.js';
describe('row-count observation completeness (recording)', () => {
  const full = () => Object.fromEntries(ROW_TABLES.map((t) => [t, 0]));
  it('complete map passes; each removed or malformed table throws with its name', () => {
    assert.doesNotThrow(() => assertCompleteRowCounts(full()));
    for (const t of ROW_TABLES) {
      const m = full(); delete m[t];
      assert.throws(() => assertCompleteRowCounts(m), (e) => e.code === `row-count-unobserved:${t}`);
      for (const v of [Number.NaN, -1, 1.5, '1', undefined]) assert.throws(() => assertCompleteRowCounts({ ...full(), [t]: v }), (e) => e.code === `row-count-unobserved:${t}`, `${t}=${String(v)}`);
    }
  });
  it('a case that otherwise passes (reserve-before-origin) is HOLD when one table count is absent or non-integer', async () => {
    const run = async (override) => {
      const counts = { library_opening_preparation: 0, library_budget_charge: 0 };
      const h = restartHost('opening');
      const sess = { query: async (t) => { const tb = /FROM (\w+)/.exec(t)[1]; if (tb === 'library_member_version' && override) return { rows: override }; return { rows: [{ n: counts[tb] ?? 0 }] }; }, close: async () => {} };
      const host = { ...h.host, openSession: async () => sess, seed: { seedOpening: async () => ({ ownerId: 'o', intentId: RUID(1), key: {} }) },
        compose: () => ({ database: D.wrapDatabase({ db: {}, withClient: () => {}, checkConnection: () => {}, telemetrySnapshot: () => {}, close: async () => {}, transaction: async (_p, r) => r({}) }, null), service: {}, observations: { origin: [], originUnderTransaction: [], observerErrors: [] } }) };
      return runNativeHistoryCase(def('a3-opening-lost-permit-ack'), host);
    };
    const bad = await run([]);
    assert.equal(bad.status, 'HOLD'); assert.equal(bad.reason, 'row-count-unobserved:library_member_version');
    assert.equal((await run([{ n: 'x' }])).status, 'HOLD');
  });
  it('ACK categories: reserve stays raw db:commit-unknown; permit and item settlement are public uncertain', () => {
    assert.deepEqual({ ...NATIVE_ACK_LOSS_CODES }, { reserve: 'db:commit-unknown', permit: 'uncertain', itemSettlement: 'uncertain' });
    const expected = (id) => def(id).discriminators.find((d) => d.id === 'ackLossCode').expected;
    assert.equal(expected('a3-opening-lost-reserve-ack'), 'db:commit-unknown');
    assert.equal(expected('a3-opening-lost-permit-ack'), 'uncertain');
  });
});

// ---- R12-06 item 1: readRetainedCapture selects the kind's own retained-digest column (recording stub, NOT native)
import { readRetainedCapture } from '../test-dist/fixtures/native-history.js';
describe('readRetainedCapture retained digest column (recording stub)', () => {
  for (const [kind, own, other] of [['opening', 'verified_preparation_digest', 'verified_receipt_digest'], ['reference', 'verified_receipt_digest', 'verified_preparation_digest']]) {
    it(`${kind}: reads ${own} (aliased to the common field), never ${other}`, async () => {
      const h = restartHost(kind);
      await h.host.compose({ scenarioId: 'x', barrier: null }).service[kind === 'opening' ? 'publication' : 'reference'][kind === 'opening' ? 'prepareOpening' : 'prepareReference']();
      h.st.prep[own] = HEXD('5');
      h.st.prep[other] = HEXD('6');
      const s = await h.host.openSession();
      const cap = await readRetainedCapture(s, kind, h.intentId);
      assert.equal(cap.verifiedReceiptDigest, HEXD('5'));
      const q = h.st.log.find((t) => /AS retained_receipt_digest/.test(t));
      assert.ok(q.includes(`p.${own} AS retained_receipt_digest`) && !q.includes(`p.${other}`), 'query selects only the kind column');
    });
    it(`${kind}: a wrong-column row (only ${other} populated) yields null, so receiptDigestExact cannot hold`, async () => {
      const h = restartHost(kind);
      await h.host.compose({ scenarioId: 'x', barrier: null }).service[kind === 'opening' ? 'publication' : 'reference'][kind === 'opening' ? 'prepareOpening' : 'prepareReference']();
      h.st.prep[other] = HEXD('6');
      const cap = await readRetainedCapture(await h.host.openSession(), kind, h.intentId);
      assert.equal(cap.verifiedReceiptDigest, null);
    });
  }
});
