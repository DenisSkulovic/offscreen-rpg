import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as T from '../test-dist/fixtures/native-target.js';
import { originalOpening, originalOperationReservation, originalReference } from '../dist/server/identity-codec.js';
import {
  JOURNEY_STEPS, createNativeJourneyHost, evaluateJourney, reserveOpeningFromData, reserveReferenceFromData, runJourney, seedUuid,
} from '../test-dist/fixtures/native-journey.js';
import { createOriginLedger } from '../test-dist/fixtures/native-observations.js';
import { resolveNativeSelection, runNativeSelection } from '../test-dist/fixtures/native-journey.js';
import { nativeWritePolicy } from '../test-dist/fixtures/native-policy.js';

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

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NS = { scopeId: id(8), namespaceDigest: 'a'.repeat(64) };
const meta = (role, title) => ({ role, authority: 'source', visibility: 'storyteller-private', title, provenance: [] });

function recorder() {
  const log = [];
  return {
    log,
    tx: {
      async execute(st) {
        const text = st.queryChunks.map((c) => (c && Array.isArray(c.value) ? c.value.join('') : '?')).join('').replace(/\s+/g, ' ');
        const params = st.queryChunks.filter((c) => typeof c === 'string' || typeof c === 'number');
        log.push({ text, params, raw: st.queryChunks });
        if (text.includes('FROM fixture_allocation')) return { rows: [{ id: 1, max_bytes: '67108864', used_bytes: '4096', owner_reserved_count: 0, opening_reserved_count: 0, reference_reserved_count: 0, operation_reserved_count: 0, campaign_reserved_count: 0 }] };
        if (text.includes('FROM fixture_owner')) return { rows: [{ id: 'o', enabled: true, epoch: 0 }] };
        return { rows: [] };
      },
    },
  };
}
const kinds = (log) => log.map((e) => (/^(SELECT|INSERT|UPDATE)/.exec(e.text.trim()) ?? [''])[0] + ' ' + (/(?:FROM|INTO|UPDATE) (\w+)/.exec(e.text)?.[1] ?? ''));

test('opening builder: exact commitments, owner before intent, insert carries the exact digest/canonical', async () => {
  const data = {
    intentId: id(1), ownerId: 'o', clientKey: 'k', budgetId: id(2),
    scope: { ownerId: 'o', campaignId: id(3), operationId: id(4), missionId: id(5) }, sceneId: id(6), libraryId: id(7),
    namespace: NS, genesisRootId: id(9), attachmentSetId: id(10), storyAttachmentId: id(11),
    entries: [{ slotId: id(21), versionId: id(22), documentId: id(23), path: 'STORY_PROMPT.md', metadata: meta('premise', 'Prompt'), body: 'p' }],
    attachments: [], grants: [],
  };
  const { grants, ...input } = data;
  const expected = originalOpening(input);
  const expectedReservation = originalOperationReservation({
    budgetId: data.budgetId, scope: data.scope, sceneId: data.sceneId, libraryId: data.libraryId, namespace: NS,
    intentId: data.intentId, clientKey: 'k', requestDigest: expected.digest,
    base: { kind: 'opening', genesisRootId: id(9), attachmentSetId: id(10), storyAttachmentId: id(11), grants },
  });
  const r = recorder();
  const out = await reserveOpeningFromData(r.tx, data);
  assert.equal(out.request.canonical, expected.canonical);
  assert.equal(out.request.digest, expected.digest);
  assert.equal(out.reservation.canonical, expectedReservation.canonical);
  const k = kinds(r.log);
  const first = (re) => k.findIndex((x) => re.test(x));
  assert.ok(first(/fixture_allocation/) === 0, 'allocation gate first');
  assert.ok(first(/fixture_owner/) > first(/fixture_allocation/));
  const ins = r.log.findIndex((e) => /^INSERT INTO fixture_intent/.test(e.text.trim()));
  assert.ok(ins > first(/SELECT fixture_owner/), 'intent insert after owner');
  const flat = JSON.stringify(r.log[ins].raw.map((c) => (typeof c === 'object' && c !== null && 'value' in c ? c.value : c)));
  assert.ok(flat.includes(expected.digest) && flat.includes('library.opening-intent.v1'));
  assert.equal(out.intent.requestDigest, expected.digest);
  assert.equal(out.intent.reservedOperationId, id(4));
  assert.equal(out.intent.reservedCampaignId, id(3));
  const cap = JSON.parse(out.intent.sourceCapture);
  assert.equal(cap.reservation.requestDigest, expected.digest);
  assert.equal(cap.reservation.base.kind, 'opening');
  assert.equal(cap.reservation.namespace.storageScopeId, NS.scopeId);
  assert.deepEqual(cap.entries.map((e) => e.path), ['STORY_PROMPT.md']);
});

test('reference builder: exact commitment, owner before intent, capture bound to digest', async () => {
  const permission = { permissionId: id(7), epoch: 1, ownerId: 'o', libraryId: id(1), purpose: 'world' };
  const data = {
    intentId: id(3), authorId: 'o', clientKey: 'k', budgetId: id(4), libraryId: id(1), namespace: NS, purpose: 'world',
    parent: null, rootId: id(8), releaseId: id(9), label: 'W1', permission,
    entries: [{ slotId: id(10), versionId: id(11), documentId: id(12), path: 'a.md', metadata: meta('world-reference', 'A'), body: 'a', base: null }],
  };
  const expected = originalReference(data);
  const r = recorder();
  const out = await reserveReferenceFromData(r.tx, data);
  assert.equal(out.request.digest, expected.digest);
  assert.equal(out.intent.requestDigest, expected.digest);
  assert.equal(out.intent.originalRequest, expected.canonical);
  assert.equal(out.intent.reservedReferenceReleaseId, id(9));
  const k = kinds(r.log);
  assert.ok(k.findIndex((x) => /fixture_owner/.test(x)) < k.findIndex((x) => /INSERT fixture_intent/.test(x)));
  assert.equal(JSON.parse(out.intent.sourceCapture).reservation.releaseId, id(9));
});

test('seedUuid is deterministic and v4-shaped; seeds refuse a forged target before any query', async () => {
  assert.equal(seedUuid('n', 'c', 'l'), seedUuid('n', 'c', 'l'));
  assert.notEqual(seedUuid('n', 'c', 'l'), seedUuid('n', 'c', 'm'));
  assert.match(seedUuid('n', 'c', 'l'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.throws(() => createNativeJourneyHost({ target: forged, openSql: throwing, database: { transaction: throwing }, actor: 'a', executor: {}, namespaces: { original: [], swapped: [] }, originCounts: throwing }), { code: 'not-authorized' });
});

test('open seed members still refuse explicitly (NOT implemented, never faked)', () => {
  // Cannot build an authorized target offline; the contract is pinned at source level instead.
  const src = readFileSync(new URL('./fixtures/native-journey.ts', import.meta.url), 'utf8');
  // R12-06 part a: seedMutationStage is wired to the real mutation seed port (compare/seal cases stay seed-unimplemented inside it).
  assert.doesNotMatch(src, /seedMutationStage: unimplemented/);
  assert.match(src, /createMutationSeedPort\(lifecycle\)/);
  // R12-05 part a: these members are now wired to the real scenario seeds (no longer seed-unimplemented).
  for (const m of ['seedHistory', 'seedMixedSuccessor', 'seedSubstitution', 'seedNamespaceSwap', 'seedOpeningNamespaceSwap']) {
    assert.doesNotMatch(src, new RegExp(`${m}: unimplemented`));
  }
  assert.match(src, /seedHistoryScenario\(caseId\)/);
  assert.match(src, /seedMixedSuccessorScenario\(caseId\)/);
});

test('nativeWritePolicy carries every managed write-policy field (recording)', () => {
  const policy = nativeWritePolicy('library.fixture-seed');
  assert.deepEqual(policy, {
    name: 'library.fixture-seed', workload: 'worker', isolation: 'read committed', readOnly: false,
    retry: 'none', timeoutMs: 5000, statementTimeoutMs: 2000, lockTimeoutMs: 1000,
  });
  assert.equal(nativeWritePolicy('x').name, 'x');
});

test('fixture seed, admit and publish entries pass the full policy to the managed transaction', () => {
  for (const [file, name] of [['native-seeds', 'library.fixture-seed'], ['native-history', 'library.fixture-admit'], ['native-adoption', 'ADOPTION_CALLER_POLICY']]) {
    const src = readFileSync(new URL(`./fixtures/${file}.ts`, import.meta.url), 'utf8');
    assert.ok(src.includes(`nativeWritePolicy(${name.startsWith('library') ? `'${name}'` : name})`), file);
    assert.ok(!/transaction\(\{ name:/.test(src), `${file}: name-only transaction policy`);
  }
  assert.ok(!/transaction\(\{ name:/.test(readFileSync(new URL('./fixtures/native-journey.ts', import.meta.url), 'utf8')));
});

test('ledger-backed host: forged target refused first; real host has no origin-probe-unimplemented', async () => {
  const ledger = createOriginLedger({ scopeIds: ['s1'] });
  assert.throws(() => createNativeJourneyHost({ target: forged, openSql: throwing, database: {}, actor: 'a', executor: {}, namespaces: { original: [], swapped: [] }, originLedger: ledger }),
    { code: 'not-authorized' });
  assert.equal(ledger.retained().length, 0);
  assert.throws(() => createNativeJourneyHost({ target: forged, openSql: throwing, database: {}, actor: 'a', executor: {}, namespaces: { original: [], swapped: [] } }),
    { code: 'not-authorized' });
});

const NONCE = '0123456789abcdef';
const UU = (n) => `00000000-0000-4000-8000-00000000000${n}`;
function authorizedTarget() {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lib-native-obs-')));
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

test('authorized ledger-backed host: origin counts come from the ledger; invalid evidence is HOLD, never zero; no origin-probe-unimplemented', async () => {
  const ledger = createOriginLedger({ scopeIds: [UU(1)] });
  const host = createNativeJourneyHost({
    target: authorizedTarget(), database: { db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close: async () => {}, transaction: throwing }, actor: UU(5), executor: { executorId: UU(2), deadlineEpochMs: Date.now() + 60000, stoppedExecutors: [] },
    namespaces: { original: [], swapped: [] }, originLedger: ledger, selectionId: 'sel-1',
    openSql: async () => ({ query: async () => ({ rows: [] }), close: async () => {} }),
  });
  assert.deepEqual(await host.originCounts(), { [UU(1)]: { get: 0, head: 0, put: 0, other: 0 } });
  const composed = host.compose({ barrier: null, variant: 'original' });
  assert.equal(ledger.retained().length, 1);
  assert.equal(ledger.retained()[0].composed, composed);
  assert.equal(host.ledger, ledger, 'host exposes the origin ledger so body-terminal gating can run');
  assert.equal(typeof host.ledger.compareBodyTerminal, 'function');
  composed.observeOrigin({ scopeId: UU(1), sequence: 1, event: 'send-start', method: 'GET' });
  assert.equal((await host.originCounts())[UU(1)].get, 1);
  composed.observeOrigin({ scopeId: UU(1), sequence: 1, event: 'send-start', method: 'GET' });
  await assert.rejects(() => host.originCounts(), (e) => e.code === 'origin-evidence-invalid:duplicate-start');
  const sel = resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' });
  const receipt = await runNativeSelection(sel, { host, sourceSha: 'a'.repeat(40), now: () => 1 });
  assert.equal(receipt.status, 'HOLD');
  assert.ok(!JSON.stringify(receipt).includes('origin-probe-unimplemented'));
});

test('swapped composition is refused unless two owned scopes were mapped (never an empty/identity swap)', () => {
  const mk = (swapped) => createNativeJourneyHost({
    target: authorizedTarget(), database: { db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close: async () => {}, transaction: throwing }, actor: UU(5),
    executor: { executorId: UU(2), deadlineEpochMs: Date.now() + 60000, stoppedExecutors: [] },
    namespaces: { original: [], swapped }, originLedger: createOriginLedger({ scopeIds: [UU(1)] }), selectionId: 'sel-1',
    openSql: async () => ({ query: async () => ({ rows: [] }), close: async () => {} }),
  });
  assert.throws(() => mk([]).compose({ barrier: null, variant: 'swapped' }), { code: 'swapped-namespace-unavailable' });
  assert.throws(() => mk([{}]).compose({ barrier: null, variant: 'swapped' }), { code: 'swapped-namespace-unavailable' });
  assert.doesNotThrow(() => mk([]).compose({ barrier: null, variant: 'original' }));
});

test('unavailable SQL counts are never PASS: undefined, partial/NaN and throwing count queries', async () => {
  const sel = resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' });
  const mk = (query) => createNativeJourneyHost({
    target: authorizedTarget(), database: { db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close: async () => {}, transaction: throwing }, actor: UU(5),
    executor: { executorId: UU(2), deadlineEpochMs: Date.now() + 60000, stoppedExecutors: [] },
    namespaces: { original: [], swapped: [] }, originLedger: createOriginLedger({ scopeIds: [UU(1)] }), selectionId: 'sel-1',
    openSql: async () => ({ query, close: async () => {} }),
  });
  const run = (query) => runNativeSelection(sel, { host: mk(query), sourceSha: 'a'.repeat(40), now: () => 1 });
  const undef = await run(async () => ({ rows: [{}] }));
  const empty = await run(async () => ({ rows: [] }));
  let n = 0;
  const partial = await run(async () => ({ rows: n++ % 2 === 0 ? [{ n: 3 }] : [] }));
  const thrown = await run(async () => { throw new Error('sql-down'); });
  for (const r of [undef, empty, partial, thrown]) {
    assert.notEqual(r.status, 'PASS');
    assert.notEqual(r.cases[0].status, 'PASS');
  }
  for (const r of [undef, empty, partial]) {
    assert.match(r.cases[0].resourceObservations.sqlCountsUnavailable, /^(fixture|library)_/);
  }
  assert.equal(thrown.cases[0].resourceObservations.sqlCountsUnavailable, 'Error');
  for (const r of [undef, empty, partial, thrown]) {
    if (r.cases[0].status === 'HOLD') assert.match(r.cases[0].reason, /^hold:/);
  }
});

const NSCFG = (n) => ({ scopeId: UU(n), deploymentId: UU(n), endpoint: 'http://127.0.0.1:19000', region: 'us-east-1', bucket: `lib-${NONCE}-0${n}`, credentials: { accessKeyId: 'a', secretAccessKey: 's' } });

test('host without selectionId is refused (no silent default budget identity)', () => {
  assert.throws(() => createNativeJourneyHost({
    target: authorizedTarget(), database: {}, actor: UU(5), executor: { executorId: UU(2), deadlineEpochMs: 1, stoppedExecutors: [] },
    namespaces: { original: [], swapped: [] }, originLedger: createOriginLedger({ scopeIds: [UU(1)] }),
    openSql: async () => ({ query: async () => ({ rows: [] }), close: async () => {} }),
  }), { code: 'selection-id-required' });
});

test('COMBINED W1->Story entrypoints with a one-scope pool refuse scope-pool-exhausted before any write, transaction or origin call', async () => {
  for (const entry of ['openMission', 'seedOpening']) {
    const sql = []; let tx = 0; let composed = 0;
    const host = createNativeJourneyHost({
      target: authorizedTarget(), selectionId: 'sel-1', actor: UU(5), executor: { executorId: UU(2), deadlineEpochMs: Date.now() + 60000, stoppedExecutors: [] },
      database: { db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close: async () => {}, transaction: async () => { tx += 1; throw new Error('tx'); } },
      namespaces: { original: [NSCFG(1)], swapped: [] }, originLedger: createOriginLedger({ scopeIds: [UU(1)] }),
      openSql: async () => ({ query: async (text) => { sql.push(text.trim().split(/\s+/)[0].toUpperCase()); return { rows: [] }; }, close: async () => {} }),
    });
    const origCompose = host.compose;
    host.seedLifecycle.allocator; // pool owned by the lifecycle
    await assert.rejects(() => host.seed[entry]('case-1'), { code: 'scope-pool-exhausted' });
    assert.equal(tx, 0, `${entry}: zero transactions`);
    assert.ok(sql.every((k) => k === 'SELECT'), `${entry}: zero SQL writes (${sql.join(',')})`);
    assert.equal(host.seedLifecycle.allocator.remaining(), 1, `${entry}: no scope consumed`);
    assert.deepEqual(await host.originCounts(), { [UU(1)]: { get: 0, head: 0, put: 0, other: 0 } }, `${entry}: zero origin calls`);
    void origCompose; void composed;
  }
});

test('R12-05: both A3 partial-restart ids are stopped-holder custody and own real ports; other ids do not', async () => {
  const J = await import('../test-dist/fixtures/native-journey.js');
  for (const id of ['a3-opening-partial-restart', 'a3-reference-partial-restart']) {
    assert.equal(J.custodyKindOf(id), 'stopped-holder');
    assert.equal(resolveNativeSelection({ case: id }).custody, 'stopped-holder');
    const ports = J.custodyPortsOf(id);
    assert.equal(typeof ports.first, 'function');
    assert.equal(typeof ports.recover, 'function');
  }
  for (const id of ['a4-recovery-unknown-ack', 'a3-opening-lost-reserve-ack', 'a3-reference-mixed-successor-replay']) assert.equal(J.custodyPortsOf(id), undefined, id);
  const kinds = { 'a4-recovery-stopped-holder': 'stopped-holder', 'a4-recovery-returned-holder': 'returned-holder', 'a4-recovery-attempt-cap': 'attempt-cap', 'a4-recovery-holder-alive': 'live-holder' };
  for (const [id, kind] of Object.entries(kinds)) {
    assert.equal(J.custodyKindOf(id), kind, id);
    assert.equal(resolveNativeSelection({ case: id }).custody, kind, id);
    const ports = J.custodyPortsOf(id);
    assert.equal(typeof ports.first, 'function'); assert.equal(typeof ports.recover, 'function');
    assert.equal(typeof ports.second, kind === 'attempt-cap' ? 'function' : 'undefined', `${id} second`);
    assert.equal(typeof ports.holder, kind === 'live-holder' ? 'function' : 'undefined', `${id} holder`);
  }
});
