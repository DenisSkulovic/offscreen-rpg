import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as T from '../test-dist/fixtures/native-target.js';
import * as D from '../test-dist/fixtures/composition.js';
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LibraryError } from '@offscreen/library/server';
import { readFileSync } from 'node:fs';
import {
  NATIVE_MUTATION_CASES, NATIVE_MUTATION_ORDINALS, NativeMutationCustodyHold, evaluateNativeMutationCase, mutationCustodyPortsOf, runNativeMutationCase,
} from '../test-dist/fixtures/native-mutations.js';

describe('native-mutations registry (offline, no connection)', () => {
  it('pins the derived zero-based ordinals', () => {
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.scratch, { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, settle: 4 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.reviseMember, { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, parentRead: 4, settle: 5 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.compare, { capture: 0, finalRead: 1 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.seal, { bodyCheck: 0, verify: 1, commit: 2 });
  });
  it('unique ids/budgets, bounded, >=3 discriminators with an origin count', () => {
    const ids = NATIVE_MUTATION_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(NATIVE_MUTATION_CASES.map((c) => c.budget.budgetKey)).size, ids.length);
    for (const c of NATIVE_MUTATION_CASES) {
      assert.ok(c.discriminators.length >= 3, c.id);
      assert.ok(c.discriminators.some((d) => /origin/i.test(d.id)), c.id);
      assert.ok(c.budget.barrierDeadlineMs <= 15_000 && c.budget.caseDeadlineMs <= 25_000);
      for (const r of c.routes) {
        assert.ok(['library.mutation', 'library.read', 'library.seal'].includes(r.policyName));
        if (r.action === 'suppress-ack') assert.equal(r.edge, 'after-commit');
      }
    }
    const route = (id) => NATIVE_MUTATION_CASES.find((c) => c.id === id).routes[0];
    assert.equal(route('a4-lost-permit-ack').ordinal, 3);
    assert.equal(route('a4-create-scratch-after-io-discard').ordinal, 4);
    assert.equal(route('a4-revise-member-after-io-terminal').ordinal, 5);
    assert.equal(route('a4-compare-private-left-discard').requiresBodyTerminal, true);
    assert.equal(route('a4-seal-after-io-discard').ordinal, 2);
  });
  it('missing => HOLD, mismatch => FAIL, never PASS', () => {
    const def = NATIVE_MUTATION_CASES.find((c) => c.id === 'a4-exact-stage-replay');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeMutationCase(def, all).status, 'PASS');
    const { originDeltaOnReplay, ...missing } = all; void originDeltaOnReplay;
    assert.equal(evaluateNativeMutationCase(def, missing).status, 'HOLD');
    assert.equal(evaluateNativeMutationCase(def, { ...all, originDeltaOnReplay: 1 }).status, 'FAIL');
    assert.equal(evaluateNativeMutationCase(def, undefined).status, 'HOLD');
    assert.equal(evaluateNativeMutationCase(def, all, new Error('x')).status, 'FAIL');
  });
  it('unauthorized host is rejected without connecting', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(runNativeMutationCase(NATIVE_MUTATION_CASES[0], { target: {}, ...throwing }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
  });
});

import { mutationStatus, readStageData, stageDelta, stageKindOf, createMutationSeedPort } from '../test-dist/fixtures/native-mutations.js';

describe('R12-06 part a: scoped status/data readers (recording stubs, NOT native proof)', () => {
  const STAGE = '00000000-0000-4000-8000-000000000a01';
  const INV = '00000000-0000-4000-8000-000000000a02';
  it('mutationStatus filters the exact stage + invocation (no global LIMIT 2)', async () => {
    const calls = [];
    const sql = (rows) => ({ query: async (text, values) => { calls.push([text, values]); return { rows }; }, close: async () => {} });
    assert.equal(await mutationStatus(sql([]), { stageId: STAGE, invocationId: INV }), 'absent');
    assert.equal(await mutationStatus(sql([{ status: 'settled' }]), { stageId: STAGE, invocationId: INV }), 'settled');
    assert.equal(await mutationStatus(sql([{ status: 'a' }, { status: 'b' }]), { stageId: STAGE, invocationId: INV }), 'ambiguous');
    for (const [text, values] of calls) {
      assert.match(text, /stage_id = \$1::uuid AND invocation_id = \$2::uuid/);
      assert.doesNotMatch(text, /LIMIT/);
      assert.deepEqual(values, [STAGE, INV]);
    }
  });
  it('readStageData reads per-stage rows; stageDelta is a delta (seed effects excluded)', async () => {
    const mk = (fence, pending, charges, active) => ({ query: async (text) => ({ rows:
      /FROM library_stage/.test(text) ? [{ fence, state: 'open', pending_invocation_id: pending }]
        : /FROM library_mutation/.test(text) ? []
          : /FROM library_active_artifact/.test(text) ? active
            : charges.map((id) => ({ id })) }), close: async () => {} });
    const art = { artifact_id: 'A', version_id: 'V1', kind: 'scratch', revision_id: 'ab'.repeat(32), document_id: 'D', generation: '1' };
    const before = await readStageData(mk(0, null, ['c1'], [art]), STAGE, INV);
    const after = await readStageData(mk(1, INV, ['c1', 'c2'], [art, { ...art, artifact_id: 'B' }]), STAGE, INV);
    assert.equal(before.mutation, 'absent');
    assert.deepEqual(stageDelta(before, after), { fenceDelta: 1, newCharges: 1, newActiveVersions: 1, pendingChanged: true });
    await assert.rejects(readStageData({ query: async () => ({ rows: [] }), close: async () => {} }, STAGE, INV), { code: 'stage-row-count' });
  });
  it('part b: compare/read/seal cases map to their own stage kinds; every other case maps to one stage kind', () => {
    assert.equal(stageKindOf('a4-compare-private-left-discard'), 'compare');
    assert.equal(stageKindOf('a4-read-race-discard'), 'readRace');
    assert.equal(stageKindOf('a4-seal-after-io-discard'), 'seal');
    assert.equal(stageKindOf('a4-revise-member-after-io-terminal'), 'reviseMember');
    assert.equal(stageKindOf('a4-create-candidate-passage-evidence'), 'createCandidateWithEvidence');
    assert.equal(stageKindOf('a4-lost-permit-ack'), 'createScratch');
  });
  it('a forged target is refused before the seed port or any session is touched', async () => {
    const boom = new Proxy({}, { get() { throw new Error('touched'); } });
    await assert.rejects(runNativeMutationCase(NATIVE_MUTATION_CASES[0], { target: {}, mutationSeed: boom, openSession: boom, compose: boom, originCounts: boom }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
    assert.equal(typeof createMutationSeedPort, 'function');
  });
});


// ---------------------------------------------------------------- R12-06 part b: recording-adapter EXECUTION (NOT native proof)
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
const A0 = { stageId: 'stg', artifactId: 'A', versionId: 'vA' };
const S0 = { stageId: 'stg', artifactId: 'S', versionId: 'vS' };
function recWorld(k = {}) {
  const st = { origin: 0, pending: null, fence: 0, state: 'open', terminated: false, mutRows: 0, mutStatus: null, sealRows: 0,
    active: [{ ...A0 }, { ...S0 }] };
  const act = (a) => st.active.some((x) => x.artifactId === a.artifactId && x.versionId === a.versionId);
  const sql = { close: async () => {}, query: async (text, v) => {
    if (/FROM library_stage WHERE id/.test(text)) return { rows: [{ fence: st.fence, state: st.state, pending_invocation_id: st.pending }] };
    if (/FROM library_mutation WHERE stage_id/.test(text)) return { rows: st.mutStatus === null || v[1] !== 'inv1' ? [] : [{ status: st.mutStatus, attempt_count: 1, expected_fence: 0, settled_fence: null }] };
    if (/FROM library_active_artifact a JOIN/.test(text)) return { rows: st.active.map((x) => ({ artifact_id: x.artifactId, version_id: x.versionId, kind: 'candidate', revision_id: 'r', document_id: 'd', generation: 1 })) };
    if (/SELECT id FROM library_budget_charge/.test(text)) return { rows: [] };
    const m = /FROM (\w+)/.exec(text);
    const n = m?.[1] === 'library_mutation' ? st.mutRows : m?.[1] === 'library_seal' ? st.sealRows : m?.[1] === 'library_active_artifact' ? st.active.length : 0;
    return { rows: [{ n }] };
  } };
  const registry = [];
  const ctlComposed = { observations: { origin: [], originUnderTransaction: [], observerErrors: [] } };
  const compose = ({ barrier }) => {
    const observations = { origin: [], originUnderTransaction: [], observerErrors: [] };
    const bump = (get) => {
      st.origin += 1;
      const o = { scopeId: 's1', sequence: st.origin, method: get ? 'GET' : 'PUT' };
      observations.origin.push({ ...o, event: 'send-start' });
      if (get) observations.origin.push({ ...o, event: 'send-settled' }, { ...o, event: 'body-terminal' });
    };
    const database = D.wrapDatabase({ db: {}, withClient: () => {}, checkConnection: () => {}, telemetrySnapshot: () => {}, close: async () => {}, transaction: async (_p, run) => run({}) }, barrier);
    const tx = (name) => database.transaction({ name }, async () => {});
    const finalSnapshot = async (a) => { await tx('library.read'); if (k.readIgnores) return; if (st.state !== 'open') throw new LibraryError('not-eligible'); if (!act(a)) throw new LibraryError('not-found'); };
    const service = {
      mission: () => ({
        mutate: async (req) => {
          if (req.competing) {
            await tx('library.mutation');
            if (st.pending !== null && !k.competingSucceeds) throw new LibraryError('busy');
            return { disposition: 'applied' };
          }
          await tx('library.mutation'); st.pending = 'inv1'; st.mutStatus = 'pending'; st.mutRows = 1;
          for (let i = 0; i < 3; i += 1) await tx('library.mutation');
          bump(false);
          await tx('library.mutation');
          if (st.terminated && !k.settleAfterTerminate) throw new LibraryError('not-eligible');
          st.active.push({ stageId: 'stg', artifactId: 'B', versionId: 'vB' });
          if (k.settleDisturbsA) st.active[0].versionId = 'vA9';
          st.mutStatus = 'applied'; st.pending = null; st.fence += 1; if (k.settleTwice) st.mutRows += 1;
          return { disposition: 'applied' };
        },
        readArtifact: async (i) => { await tx('library.read'); bump(true); await finalSnapshot(i.artifact); return { slice: 'x' }; },
        compare: async (i) => {
          await tx('library.read');
          const crossed = i.left.artifact?.artifactId === 'S' || i.right.artifact?.artifactId === 'S';
          if (crossed && !k.crossedOrigin) throw new LibraryError('invalid-input');
          bump(true);
          await finalSnapshot((i.left.artifact ?? i.right.artifact));
          return { sameContent: true };
        },
      }),
      publication: { seal: async () => {
        await tx('library.read'); await tx('library.seal');
        if (st.pending !== null) throw new LibraryError('busy');
        bump(true);
        await tx('library.seal');
        if (st.terminated) throw new LibraryError('not-eligible');
        if (!act(A0) && !k.sealIgnores) throw new LibraryError('not-found');
        st.sealRows += 1; st.state = 'sealed'; return { id: 'seal' };
      } },
    };
    const composed = { database, service, observations };
    registry.push(composed);
    return composed;
  };
  const ctrlIo = () => {
    if (k.controlOrigin) { st.origin += 1; ctlComposed.observations.origin.push({ scopeId: 's1', sequence: 1000 + st.origin, event: 'send-start', method: 'GET' }); }
    if (k.controlTxOrigin) ctlComposed.observations.originUnderTransaction.push({ scopeId: 's1', sequence: 2000, event: 'send-start', method: 'GET' });
  };
  const control = {
    discardPrivate: async () => { st.ctrlRan = (st.ctrlRan ?? 0) + 1; ctrlIo(); st.active = st.active.filter((x) => x.artifactId !== 'A'); },
    competingRevise: async () => { st.ctrlRan = (st.ctrlRan ?? 0) + 1; ctrlIo(); st.active[0].versionId = 'vA2'; },
    seal: async () => { st.ctrlRan = (st.ctrlRan ?? 0) + 1; ctrlIo(); st.sealRows += 1; st.state = 'sealed'; },
    terminate: async () => { st.ctrlRan = (st.ctrlRan ?? 0) + 1; ctrlIo(); st.terminated = true; },
  };
  const stage = {
    kind: 'createScratch', caseId: 'x', scope: { s: 1 }, view: { v: 1 }, stageId: 'stg', invocationId: 'inv1',
    requests: { createScratch: { orig: true } }, seededArtifact: A0, unrelated: S0, evidence: null, dataAtSeed: {},
    compareInput: { left: { kind: 'artifact', artifact: A0 }, right: { kind: 'member', handle: 'h' } },
    crossedCompareInput: { left: { kind: 'member', handle: 'h' }, right: { kind: 'artifact', artifact: S0 } },
    sealBody: { id: 'b' }, competing: { kind: 'discard', request: { competing: true }, body: null }, control, controlCompositions: () => [ctlComposed],
  };
  const host = {
    target: authorizedTarget(), openSession: async () => sql, compose,
    originCounts: async () => ({ s1: { get: st.origin, head: 0, put: 0, other: 0 } }),
    ...(k.noLedger ? {} : { ledger: { retained: () => registry.map((composed, i) => ({ compositionId: `c${i}`, composed })), compareBodyTerminal: () => (k.bodyBad ? { ok: false, reason: 'body-not-terminal' } : { ok: true, reason: 'ok' }) } }),
    mutationSeed: { seedMutationStage: async (id) => ({ ...stage, caseId: id, competing: id.endsWith('seal') ? { kind: 'seal', request: null, body: { id: 'b' } } : stage.competing }) },
  };
  return { host, st };
}
const mdef = (id) => NATIVE_MUTATION_CASES.find((c) => c.id === id);
const runR = async (id, k) => runNativeMutationCase(mdef(id), recWorld(k).host);

describe('R12-06 part b executors against a recording host (recording-adapter proof, NOT native)', () => {
  for (const id of ['a4-create-scratch-after-io-discard', 'a4-create-scratch-after-io-revise', 'a4-create-scratch-after-io-seal']) {
    it(`${id}: competing action refuses (busy) while pending; original settles once -> PASS`, async () => {
      const r = await runR(id, {});
      assert.equal(r.status, 'PASS', JSON.stringify(r));
      assert.equal(r.observed.competingRefusalCode, 'busy');
    });
  }
  it('exclusion deviations FAIL: competing succeeds while pending; original settles twice; other active changed', async () => {
    assert.equal((await runR('a4-create-scratch-after-io-discard', { competingSucceeds: true })).reason, 'mismatch:competingRefusalCode');
    assert.equal((await runR('a4-create-scratch-after-io-discard', { settleTwice: true })).reason, 'mismatch:mutationRowDelta');
    assert.equal((await runR('a4-create-scratch-after-io-discard', { settleDisturbsA: true })).status, 'FAIL');
  });
  it('terminal while pending: settlement refuses, no revival, custody retained -> PASS; settlement success -> FAIL', async () => {
    const ok = await runR('a4-create-scratch-after-io-terminal', {});
    assert.equal(ok.status, 'PASS', JSON.stringify(ok));
    assert.equal(ok.observed.retainedStatus, 'pending');
    assert.equal((await runR('a4-create-scratch-after-io-terminal', { settleAfterTerminate: true })).status, 'FAIL');
  });
  it('A2 read race: selected identity change fails the final snapshot; unrelated pointer succeeds; read succeeding after change FAILS', async () => {
    for (const id of ['a4-read-race-discard', 'a4-read-race-supersede', 'a4-read-race-seal', 'a4-read-unrelated-after-discard']) {
      const r = await runR(id, {});
      assert.equal(r.status, 'PASS', `${id} ${JSON.stringify(r)}`);
    }
    assert.equal((await runR('a4-read-race-discard', { readIgnores: true })).status, 'FAIL');
    assert.equal((await runR('a4-read-unrelated-after-discard', { readIgnores: true })).status, 'PASS', 'unrelated read is unaffected by the knob');
  });
  it('compare private operand: refuses after discard/supersede; equality after discard FAILS; crossed document refuses before origin', async () => {
    for (const id of ['a4-compare-private-left-discard', 'a4-compare-private-right-supersede', 'a4-compare-crossed-document-refused']) {
      const r = await runR(id, {});
      assert.equal(r.status, 'PASS', `${id} ${JSON.stringify(r)}`);
    }
    assert.equal((await runR('a4-compare-private-left-discard', { readIgnores: true })).status, 'FAIL');
    assert.equal((await runR('a4-compare-crossed-document-refused', { crossedOrigin: true })).status, 'FAIL');
  });
  it('seal race: competing transition before commit refuses; seal returning FAILS; sealed then mutation refuses', async () => {
    assert.equal((await runR('a4-seal-after-io-discard', {})).status, 'PASS');
    assert.equal((await runR('a4-seal-after-io-revise', {})).status, 'PASS');
    assert.equal((await runR('a4-seal-after-io-terminal', {})).status, 'PASS');
    assert.equal((await runR('a4-seal-after-io-discard', { sealIgnores: true })).status, 'FAIL');
  });
  it('item 4: control origin is NOT counted in the original delta; control runs only after body-terminal; control tx origin FAILs', async () => {
    const ok = await runR('a4-read-race-discard', { controlOrigin: true });
    assert.equal(ok.status, 'PASS', JSON.stringify(ok));
    assert.equal(ok.observed.originDeltaAfterRelease, 0);
    assert.equal(ok.observed.bodyTerminalObserved, true);
    const bad = recWorld({ bodyBad: true });
    const r = await runNativeMutationCase(mdef('a4-read-race-discard'), bad.host);
    assert.equal(r.status, 'FAIL');
    assert.equal(r.reason, 'mismatch:bodyTerminalObserved');
    assert.equal(bad.st.ctrlRan ?? 0, 0, 'control did not run before body-terminal');
    const none = await runR('a4-read-race-discard', { noLedger: true });
    assert.equal(none.status, 'HOLD');
    assert.equal(none.reason, 'missing-discriminator:bodyTerminalObserved');
    for (const id of ['a4-read-race-discard', 'a4-compare-private-left-discard', 'a4-seal-after-io-discard']) {
      const t = await runR(id, { controlTxOrigin: true });
      assert.equal(t.status, 'FAIL', id);
      assert.equal(t.reason, 'mismatch:originUnderTransaction', id);
    }
  });
  it('a missing native observation is HOLD, never PASS', () => {
    const def = mdef('a4-create-scratch-after-io-discard');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeMutationCase(def, all).status, 'PASS');
    const { competingRefusalCode, ...rest } = all; void competingRefusalCode;
    assert.equal(evaluateNativeMutationCase(def, rest).status, 'HOLD');
  });
});


// ---------------------------------------------------------------- R12-06 part c: recovery custody ports (recording-adapter proof, NOT native)
const INV = '00000000-0000-4000-8000-0000000000a1';
const STG = '00000000-0000-4000-8000-0000000000b1';
const RDIG = 'a'.repeat(64);
const NDIG = 'b'.repeat(64);
const SCP = '00000000-0000-4000-8000-0000000000c1';
const AID = '00000000-0000-4000-8000-0000000000d1';
const VID = '00000000-0000-4000-8000-0000000000e1';
function custWorld(k = {}) {
  const st = { origin: 0, exists: false, status: 'pending', attempts: [], stopped: new Set(), originFails: false, recoverOrigins: 0, fence: 0, versions: 0, extraRows: 0 };
  const slotText = () => JSON.stringify([{ originalItemId: INV, attemptCount: st.attempts.length, attempts: st.attempts }]);
  const sql = { close: async () => {}, query: async (text) => {
    if (/FROM library_mutation m JOIN library_stage s/.test(text)) {
      if (!st.exists) return { rows: [] };
      return { rows: [{ stage_id: STG, invocation_id: INV, status: st.status, request_digest: RDIG, namespace_digest: NDIG, attempt_count: st.attempts.length,
        permit_state_text: slotText(), m_json: JSON.stringify({ status: st.status, attempts: st.attempts }), s_json: '{}', story_scope_id: k.rowScope ?? SCP, mutation_scope_id: k.mutScope ?? SCP, owner_id: 'o', campaign_id: UU(1), operation_id: UU(2), mission_id: UU(3) }] };
    }
    if (/AS receipt_digest/.test(text)) {
      return { rows: st.exists ? [{ status: st.status, receipt_digest: RDIG, settled_fence: st.status === 'applied' ? st.fence : null, artifact_id: AID, version_id: VID, attempt_count: st.attempts.length, permit_state_text: slotText() }] : [] };
    }
    if (/FROM library_stage WHERE id/.test(text)) return { rows: [{ fence: st.fence, state: 'open', pending_invocation_id: st.status === 'pending' && st.exists ? INV : null }] };
    if (/FROM library_mutation WHERE stage_id/.test(text)) return { rows: st.exists ? [{ status: st.status, attempt_count: st.attempts.length, expected_fence: 0, settled_fence: null }] : [] };
    if (/FROM library_active_artifact a JOIN/.test(text)) return { rows: st.status === 'applied' ? [{ artifact_id: 'A', version_id: 'v', kind: 'scratch', revision_id: 'r', document_id: 'd', generation: 1 }] : [] };
    if (/SELECT id FROM library_budget_charge/.test(text)) return { rows: [] };
    const m = /FROM (\w+)/.exec(text);
    return { rows: [{ n: m?.[1] === 'library_mutation' && st.exists ? 1 + st.extraRows : m?.[1] === 'library_artifact_version' ? st.versions : 0 }] };
  } };
  const compose = ({ scenarioId, barrier }) => {
    const database = D.wrapDatabase({ db: {}, withClient: () => {}, checkConnection: () => {}, telemetrySnapshot: () => {}, close: async () => {}, transaction: async (_p, run) => run({}) }, barrier);
    const tx = async (name, effect) => {
      try { await database.transaction({ name }, async () => { if (effect) effect(); }); } catch (e) {
        if (!k.rawDb && e?.category === 'commit-unknown') throw new LibraryError('uncertain');
        throw e;
      }
    };
    const self = scenarioId;
    const last = () => st.attempts[st.attempts.length - 1];
    const receipt = (replay) => ({ disposition: 'applied', invocationId: INV, requestDigest: RDIG, settledFence: st.fence + (replay && k.replayDiffers ? 1 : 0), artifact: { artifact: { stageId: STG, artifactId: AID, versionId: VID } } });
    const finish = async () => {
      await tx('library.mutation', () => { st.status = 'applied'; last().state = 'verified'; st.fence += k.doubleEffect ? 2 : 1; st.versions += k.doubleEffect ? 2 : 1; if (k.doubleEffect) st.extraRows += 1; });
      return receipt(false);
    };
    const service = {
      mission: () => ({
        mutate: async () => {
          await tx('library.mutation', () => { st.exists = true; });
          if (st.status === 'applied') { if (k.replayAdvances) { st.fence += 1; st.versions += 1; } return receipt(true); }
          await tx('library.read'); await tx('library.read');
          const replayedPermit = last()?.state === 'issued';
          await tx('library.mutation', () => { if (st.attempts.length === 0) st.attempts.push({ attemptNumber: 1, attemptId: 'at1', permitId: 'p1', executorId: self, state: 'issued' }); });
          if (replayedPermit && !k.permitRetryProceeds) throw new LibraryError('uncertain');
          if (st.originFails) {
            if (!k.noReturnedPersist) await tx('library.mutation', () => { last().state = 'returned'; last().outcomeCode = 'unavailable'; });
            throw new LibraryError('uncertain');
          }
          st.origin += 1;
          return finish();
        },
      }),
      recovery: { recoverMutation: async () => {
        await tx('library.read'); await tx('library.read'); await tx('library.read'); await tx('library.read');
        if (st.status !== 'pending' && !k.recoverSettled) throw new LibraryError('not-eligible');
        await tx('library.mutation', () => {
          const next = st.attempts.map((a) => ({ ...a }));
          const cur = next[next.length - 1];
          if (cur.state === 'issued') {
            if (cur.executorId === self) throw new LibraryError('not-eligible');
            if (!(st.stopped.has(cur.executorId) || (k.aliveIgnoresHolder && cur.executorId !== self))) throw new LibraryError('not-eligible');
            cur.state = 'retired-unknown';
          }
          if (next.length >= 2 && !k.capIgnored) throw new LibraryError(k.refusalCode ?? 'not-eligible');
          if (k.rewriteHistory) next[0].executorId = 'forged';
          next.push({ attemptNumber: next.length + 1, attemptId: `at${next.length + 1}`, permitId: `p${next.length + 1}`, executorId: self, state: 'issued' });
          st.attempts = next;
        });
        st.origin += 1; st.recoverOrigins += 1;
        return finish();
      } },
    };
    return { database, service, observations: { origin: [], originUnderTransaction: [], observerErrors: [] } };
  };
  const host = {
    target: authorizedTarget(), openSession: async () => sql, compose,
    originCounts: async () => ({ s1: { get: st.origin, head: 0, put: 0, other: 0 } }),
    mutationSeed: { seedMutationStage: async (id) => ({ kind: 'createScratch', caseId: id, scope: { s: 1 }, view: { v: 1 }, stageId: STG, invocationId: INV, requests: { createScratch: { orig: true } }, control: {} }) },
  };
  return { host, st };
}
const cpOf = (id, draft, executorId, phase = 'run') => ({
  format: T.CHECKPOINT_FORMAT, selection: { kind: 'case', id }, phase, key: draft.key, namespace: draft.namespace,
  sqlStateDigest: draft.sqlStateDigest, executorId, originDelta: draft.originDelta, ...(draft.holderState ? { holderState: draft.holderState } : {}),
  ...(draft.attemptNumber ? { attemptNumber: draft.attemptNumber } : {}),
});
const E1 = UU(7);
const E2 = UU(8);

describe('R12-06 part c recovery custody ports (recording-adapter proof, NOT native)', () => {
  it('stopped holder: real first worker to the permit, SQL checkpoint, exact recovery after the observed exit -> PASS', async () => {
    const w = custWorld(); const id = 'a4-recovery-stopped-holder'; const ports = mutationCustodyPortsOf(id);
    const draft = await ports.first(w.host);
    assert.equal(draft.key, `${INV}:${RDIG}`); assert.equal(draft.namespace, `${SCP}:${NDIG}`);
    assert.equal(draft.holderState, 'stopped'); assert.equal(draft.attemptNumber, 1); assert.equal(draft.originDelta, 0);
    assert.equal(w.st.attempts[0].state, 'issued', 'production-recorded holder state, read not written');
    w.st.stopped.add(id);
    const r = await ports.recover(w.host, cpOf(id, draft, E1));
    assert.equal(r.receipt.status, 'PASS', JSON.stringify(r.receipt));
    assert.deepEqual(r.ledger, { originDelta: 1, permitDelta: 1 });
    assert.equal(r.receipt.observed.originalAttemptStateAfter, 'retired-unknown');
  });
  it('checkpoint/digest mismatch HOLDs before any effect; no exit receipt means the recovery is refused (FAIL, zero origin)', async () => {
    const id = 'a4-recovery-stopped-holder'; const ports = mutationCustodyPortsOf(id);
    const w = custWorld(); const draft = await ports.first(w.host); w.st.stopped.add(id);
    for (const [field, code] of [['sqlStateDigest', 'checkpoint-state-mismatch'], ['namespace', 'checkpoint-namespace-mismatch'], ['key', 'checkpoint-key-mismatch']]) {
      const bad = { ...draft, [field]: field === 'sqlStateDigest' ? 'c'.repeat(64) : field === 'key' ? `${INV}:${'d'.repeat(64)}` : `${SCP}:${'e'.repeat(64)}` };
      await assert.rejects(ports.recover(w.host, cpOf(id, bad, E1)), (e) => e instanceof NativeMutationCustodyHold && e.code === code);
    }
    assert.equal(w.st.origin, 0); assert.equal(w.st.attempts.length, 1, 'no effect before verification');
    await assert.rejects(ports.recover(w.host, { ...cpOf(id, draft, E1), selection: { kind: 'case', id: 'other' } }), { code: 'checkpoint-selection-mismatch' });
    const n = custWorld(); const d2 = await ports.first(n.host);
    const r = await ports.recover(n.host, cpOf(id, d2, E1));
    assert.equal(r.receipt.status, 'FAIL'); assert.equal(r.receipt.reason, 'mismatch:recoveryCode'); assert.equal(r.receipt.observed.recoveryCode, 'not-eligible'); assert.equal(n.st.origin, 0);
  });
  it('recovery that rewrites the original attempt history FAILS', async () => {
    const id = 'a4-recovery-stopped-holder'; const ports = mutationCustodyPortsOf(id);
    const w = custWorld({ rewriteHistory: true }); const draft = await ports.first(w.host); w.st.stopped.add(id);
    const r = await ports.recover(w.host, cpOf(id, draft, E1));
    assert.equal(r.receipt.status, 'FAIL'); assert.equal(r.receipt.reason, 'mismatch:originalAttemptIdentityUnchanged');
  });
  it('returned holder: gate pause, real origin failure persists RETURNED, exact recovery -> PASS; unrecorded returned state HOLDs', async () => {
    const id = 'a4-recovery-returned-holder'; const ports = mutationCustodyPortsOf(id);
    await assert.rejects(ports.first(custWorld().host), { code: 'custody-gate-missing' });
    const w = custWorld(); const seen = [];
    const gate = { pause: async (point) => { seen.push(point); w.st.originFails = true; } };
    const draft = await ports.first(w.host, gate);
    assert.deepEqual(seen, ['permit-confirmed-before-origin']); assert.equal(draft.holderState, 'returned'); assert.equal(w.st.attempts[0].state, 'returned');
    w.st.originFails = false;
    const r = await ports.recover(w.host, cpOf(id, draft, E1));
    assert.equal(r.receipt.status, 'PASS', JSON.stringify(r.receipt)); assert.equal(r.receipt.observed.originalAttemptStateAfter, 'returned');
    const n = custWorld({ noReturnedPersist: true });
    await assert.rejects(ports.first(n.host, { pause: async () => { n.st.originFails = true; } }), { code: 'returned-state-not-recorded' });
  });
  it('attempt cap: two real confirmed permits, third recovery refuses before any origin -> PASS; third sending origin/adding an attempt FAILS; wrong category FAILS', async () => {
    const id = 'a4-recovery-attempt-cap'; const ports = mutationCustodyPortsOf(id);
    const run = async (k) => {
      const w = custWorld(k);
      const d1 = await ports.first(w.host); w.st.stopped.add(id);
      assert.equal(d1.attemptNumber, 1);
      const d2 = await ports.second(w.host, cpOf(id, d1, E1)); w.st.stopped.add(`${id}-second`);
      assert.equal(d2.attemptNumber, 2); assert.equal(w.st.attempts.length, 2); assert.equal(w.st.attempts[0].state, 'retired-unknown'); assert.equal(w.st.origin, 0);
      return { w, r: await ports.recover(w.host, cpOf(id, d2, E2, 'resume')) };
    };
    const ok = await run({});
    assert.equal(ok.r.receipt.status, 'PASS', JSON.stringify(ok.r.receipt)); assert.deepEqual(ok.r.ledger, { originDelta: 0, permitDelta: 0 }); assert.equal(ok.w.st.origin, 0);
    const bad = await run({ capIgnored: true });
    assert.equal(bad.r.receipt.status, 'FAIL'); assert.equal(bad.r.ledger.originDelta, 1); assert.equal(bad.r.ledger.permitDelta, 1);
    const wrong = await run({ refusalCode: 'conflict' });
    assert.equal(wrong.r.receipt.reason, 'mismatch:recoveryRefusalCode');
    await assert.rejects(ports.second(custWorld().host, { ...cpOf(id, { key: `${INV}:${RDIG}`, namespace: `${SCP}:${NDIG}`, sqlStateDigest: 'f'.repeat(64), originDelta: 0, holderState: 'stopped', attemptNumber: 1 }, E1) }), (e) => e instanceof NativeMutationCustodyHold);
  });
  it('live holder: probe without a stopped receipt is refused with zero origin/permit; the original is then released normally; probe that succeeds FAILS', async () => {
    const id = 'a4-recovery-holder-alive'; const ports = mutationCustodyPortsOf(id);
    const run = async (k) => {
      const w = custWorld(k); let probe;
      const gate = { pause: async (_p, draft) => { probe = await ports.recover(w.host, cpOf(id, draft, E1)); } };
      const holder = await ports.holder(w.host, gate);
      return { w, probe, holder };
    };
    const ok = await run({});
    assert.equal(ok.probe.receipt.status, 'PASS', JSON.stringify(ok.probe.receipt)); assert.deepEqual(ok.probe.ledger, { originDelta: 0, permitDelta: 0 });
    assert.equal(ok.holder.status, 'PASS', JSON.stringify(ok.holder)); assert.equal(ok.w.st.origin, 1);
    const bad = await run({ aliveIgnoresHolder: true });
    assert.equal(bad.probe.receipt.status, 'FAIL'); assert.ok(bad.probe.ledger.originDelta > 0 || bad.probe.ledger.permitDelta > 0);
  });
  it('unknown settle ACK: public uncertain, recovery refuses the applied row, replay returns the receipt; recovery succeeding FAILS', async () => {
    const def = NATIVE_MUTATION_CASES.find((c) => c.id === 'a4-recovery-unknown-ack');
    const ok = await runNativeMutationCase(def, custWorld().host);
    assert.equal(ok.status, 'PASS', JSON.stringify(ok));
    const bad = await runNativeMutationCase(def, custWorld({ recoverSettled: true }).host);
    assert.equal(bad.status, 'FAIL');
  });
  it('ACK-loss cases: public category uncertain (typed DB category a separate discriminator); a raw typed DB escape FAILS', async () => {
    for (const id of ['a4-lost-reserve-ack', 'a4-lost-permit-ack', 'a4-unknown-settle-ack']) {
      const def = NATIVE_MUTATION_CASES.find((c) => c.id === id);
      assert.ok(def.discriminators.some((d) => d.id === 'ackLossCode' && d.expected === 'uncertain'));
      assert.ok(def.discriminators.some((d) => d.id === 'ackLossIsTypedDb' && d.expected === false));
      const ok = await runNativeMutationCase(def, custWorld().host);
      assert.equal(ok.observed.ackLossCode, 'uncertain', `${id} ${JSON.stringify(ok)}`);
      assert.equal(ok.observed.ackLossIsTypedDb, false);
      const raw = await runNativeMutationCase(def, custWorld({ rawDb: true }).host);
      assert.equal(raw.status, 'FAIL'); assert.equal(raw.observed.ackLossCode, 'db:commit-unknown');
    }
  });
  it('custody cases run directly prove nothing (HOLD); registry has the four custody cases; raw controls appear nowhere', async () => {
    for (const id of ['a4-recovery-holder-alive', 'a4-recovery-stopped-holder', 'a4-recovery-returned-holder', 'a4-recovery-attempt-cap']) {
      assert.equal((await runNativeMutationCase(NATIVE_MUTATION_CASES.find((c) => c.id === id), custWorld().host)).status, 'HOLD', id);
      assert.ok(mutationCustodyPortsOf(id));
    }
    assert.equal(mutationCustodyPortsOf('a4-recovery-unknown-ack'), undefined);
    const here = new URL('./', import.meta.url).pathname;
    for (const f of ['fixtures/native-mutations.ts', 'fixtures/native-seeds.ts', 'fixtures/native-journey.ts', 'native-runner.mjs']) {
      assert.ok(!/markHolderStopped|markHolderReturned|exhaustAttempts/.test(readFileSync(here + f, 'utf8')), f);
    }
  });
});

// ---- R12-06 item 2: discardPrivate requires the ACTUAL discarded receipt, exact invocation and pointer REMOVAL (pure oracle, NOT native)
import { assertDiscardSettled } from '../test-dist/fixtures/native-mutations.js';
describe('assertDiscardSettled', () => {
  const art = { stageId: 'stg', artifactId: 'A', versionId: 'vA' };
  const before = [{ artifactId: 'A', versionId: 'vA' }, { artifactId: 'S', versionId: 'vS' }];
  const after = [{ artifactId: 'S', versionId: 'vS' }];
  const good = (o = {}) => ({
    request: { invocationId: 'i1', mutation: { kind: 'discard', artifact: art } }, binding: { invocationId: 'i1' }, row: { invocationId: 'i1' },
    outcome: { kind: 'settled', receipt: { disposition: 'discarded', invocationId: 'i1' } }, ...o,
  });
  it('legitimate discarded receipt + removed pointer is accepted (settled, not applied)', () => {
    assert.doesNotThrow(() => assertDiscardSettled(good(), art, before, after));
  });
  for (const [name, res, aft, code] of [
    ['receipt for a wrong invocation', good({ outcome: { kind: 'settled', receipt: { disposition: 'discarded', invocationId: 'other' } } }), after, 'discard-receipt-invocation'],
    ['receipt with another disposition', good({ outcome: { kind: 'settled', receipt: { disposition: 'replayed', invocationId: 'i1' } } }), after, 'discard-receipt-disposition'],
    ['applied outcome', good({ outcome: { kind: 'applied', receipt: {}, artifact: art } }), after, 'discard-not-settled:applied'],
    ['pointer still present', good(), before, 'discard-pointer-still-active'],
    ['other pointer changed', good(), [{ artifactId: 'S', versionId: 'vS2' }], 'discard-other-pointers-changed'],
    ['binding invocation differs', good({ binding: { invocationId: 'x' } }), after, 'discard-invocation-mismatch'],
  ]) {
    it(`refuses: ${name}`, () => assert.throws(() => assertDiscardSettled(res, art, before, aft), { code }));
  }
});

// ---- R12-06 group 2: phase ACK oracles, exact replay receipt, stale/changed refusals, namespace identity.
// RECORDING-ADAPTER proof only (stubs; no PostgreSQL/S3/origin). NOT native proof.
const cdef = (id) => NATIVE_MUTATION_CASES.find((c) => c.id === id);
const runC = (id, k) => runNativeMutationCase(cdef(id), custWorld(k).host);

describe('R12-06 g2: phase-specific ACK oracles (recording adapter, NOT native)', () => {
  it('RESERVE ACK loss: public uncertain, retry applies the original effect exactly once -> PASS; retry applying twice FAILS', async () => {
    const id = 'a4-lost-reserve-ack';
    const ok = await runC(id, {});
    assert.equal(ok.status, 'PASS', JSON.stringify(ok));
    assert.deepEqual([ok.observed.retryOriginDelta, ok.observed.versionDeltaAfterRetry, ok.observed.fenceDeltaAfterRetry, ok.observed.mutationRowsAfterRetry], [1, 1, 1, 1]);
    const twice = await runC(id, { doubleEffect: true });
    assert.equal(twice.status, 'FAIL'); assert.match(twice.reason, /^mismatch:(versionDeltaAfterRetry|fenceDeltaAfterRetry|mutationRowsAfterRetry)/);
    assert.equal((await runC(id, { rawDb: true })).status, 'FAIL');
  });
  it('PERMIT ACK loss: retry stays uncertain, zero origin, issued permit unchanged -> PASS; retry succeeding FAILS', async () => {
    const id = 'a4-lost-permit-ack';
    const ok = await runC(id, {});
    assert.equal(ok.status, 'PASS', JSON.stringify(ok));
    assert.equal(ok.observed.retryCode, 'uncertain'); assert.equal(ok.observed.retryOriginDelta, 0);
    assert.equal(ok.observed.permitUnchangedByRetry, true); assert.equal(ok.observed.statusAfterRetry, 'pending');
    const bad = await runC(id, { permitRetryProceeds: true });
    assert.equal(bad.status, 'FAIL'); assert.equal(bad.reason, 'mismatch:retryCode');
  });
  it('SETTLEMENT ACK loss: retry returns the COMMITTED receipt with nothing added -> PASS; different receipt / extra effect FAIL', async () => {
    const id = 'a4-unknown-settle-ack';
    const ok = await runC(id, {});
    assert.equal(ok.status, 'PASS', JSON.stringify(ok));
    assert.equal(ok.observed.retryReceiptEqualsSql, true); assert.equal(ok.observed.retryOriginDelta, 0);
    const diff = await runC(id, { replayDiffers: true });
    assert.equal(diff.status, 'FAIL'); assert.equal(diff.reason, 'mismatch:retryReceiptEqualsSql');
    const adv = await runC(id, { replayAdvances: true });
    assert.equal(adv.status, 'FAIL');
  });
  it('a missing phase observation is HOLD', () => {
    for (const id of ['a4-lost-reserve-ack', 'a4-lost-permit-ack', 'a4-unknown-settle-ack', 'a4-stale-request-refused', 'a4-changed-original-refused', 'a4-exact-stage-replay']) {
      const def = cdef(id);
      const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
      assert.equal(evaluateNativeMutationCase(def, all).status, 'PASS', id);
      const last = def.discriminators.find((d) => d.id !== 'originUnderTransaction').id;
      const { [last]: _gone, ...rest } = all; void _gone;
      assert.equal(evaluateNativeMutationCase(def, rest).status, 'HOLD', id);
    }
  });
  it('unknown settle ACK compares the EXACT replayed receipt with the retained SQL; a different receipt FAILS', async () => {
    const def = cdef('a4-recovery-unknown-ack');
    assert.ok(def.discriminators.some((d) => d.id === 'replayReceiptEqualsSql' && d.expected === true));
    const ok = await runNativeMutationCase(def, custWorld().host);
    assert.equal(ok.status, 'PASS', JSON.stringify(ok)); assert.equal(ok.observed.replayReceiptEqualsSql, true);
    const bad = await runNativeMutationCase(def, custWorld({ replayDiffers: true }).host);
    assert.equal(bad.status, 'FAIL'); assert.equal(bad.reason, 'mismatch:replayReceiptEqualsSql');
  });
});

describe('R12-06 g2: exact replay compares the ORIGINAL receipt (recording adapter, NOT native)', () => {
  it('replay returns the deep-equal original receipt, zero origin/rows/fence -> PASS', async () => {
    const r = await runC('a4-exact-stage-replay', {});
    assert.equal(r.status, 'PASS', JSON.stringify(r));
    assert.equal(r.observed.replayReceiptEqualsOriginal, true); assert.equal(r.observed.originalReceiptEqualsSql, true);
  });
  it('replay returning a different receipt FAILS; replay advancing fence/version FAILS', async () => {
    const d = await runC('a4-exact-stage-replay', { replayDiffers: true });
    assert.equal(d.status, 'FAIL'); assert.equal(d.reason, 'mismatch:replayReceiptEqualsOriginal');
    const a = await runC('a4-exact-stage-replay', { replayAdvances: true });
    assert.equal(a.status, 'FAIL');
  });
});

function refusalWorld(k = {}) {
  const st = { fence: 0, origin: 0, rows: 0 };
  const sql = { close: async () => {}, query: async (text) => {
    if (/FROM library_stage WHERE id/.test(text)) return { rows: [{ fence: st.fence, state: 'open', pending_invocation_id: null }] };
    if (/FROM library_mutation WHERE stage_id/.test(text)) return { rows: st.rows ? [{ status: 'applied', attempt_count: 1, expected_fence: 0, settled_fence: 1 }] : [] };
    if (/FROM library_active_artifact a JOIN/.test(text)) return { rows: [] };
    if (/SELECT id FROM library_budget_charge/.test(text)) return { rows: [] };
    const m = /FROM (\w+)/.exec(text);
    return { rows: [{ n: m?.[1] === 'library_mutation' ? st.rows : 0 }] };
  } };
  const compose = ({ barrier }) => {
    const observations = { origin: [], originUnderTransaction: [], observerErrors: [] };
    const database = D.wrapDatabase({ db: {}, withClient: () => {}, checkConnection: () => {}, telemetrySnapshot: () => {}, close: async () => {}, transaction: async (_p, run) => run({}) }, barrier);
    const service = { mission: () => ({ mutate: async (req) => {
      await database.transaction({ name: 'library.mutation' }, async () => {});
      const stale = req.expectedFence !== st.fence;
      const changed = req.mutation.body !== 'b';
      if (!stale && !changed) throw new Error('unexpected legitimate request');
      if ((stale && k.staleAccepted) || (changed && k.changedAccepted)) { st.fence += 1; st.rows = 1; st.origin += 1; observations.origin.push({ scopeId: 's', sequence: st.origin, event: 'send-start', method: 'PUT' }); return { disposition: 'applied' }; }
      if (k.sendsOrigin) { st.origin += 1; observations.origin.push({ scopeId: 's', sequence: st.origin, event: 'send-start', method: 'PUT' }); }
      if (k.mutatesState) st.fence += 1;
      throw new LibraryError(k.code ?? (stale ? 'conflict' : 'not-eligible'));
    } }) };
    return { database, service, observations };
  };
  const issued = { request: { invocationId: 'inv1', expectedFence: 0, mutation: { kind: 'create-scratch', title: 't', body: 'b' } }, binding: { stageId: 'stg', expectedFence: 0 } };
  const host = {
    target: authorizedTarget(), openSession: async () => sql, compose,
    originCounts: async () => ({ s1: { get: 0, head: 0, put: st.origin, other: 0 } }),
    mutationSeed: {
      seedStaleRequest: async () => { st.fence = 1; return { stale: { ...issued, request: { ...issued.request, expectedFence: k.notStale ? 1 : 0 }, binding: issued.binding }, advancedBy: {}, ctx: { scope: { s: 1 }, view: { v: 1 } } }; },
      seedMutationStage: async (id) => ({ caseId: id, stageId: 'stg', invocationId: 'inv1', scope: { s: 1 }, view: { v: 1 }, issued, requests: { createScratch: issued.request }, control: {} }),
      changedRequestOf: (i) => ({ ...i.request, mutation: { ...i.request.mutation, body: 'b-changed' } }),
    },
  };
  return { host, st };
}
const runRef = (id, k) => runNativeMutationCase(cdef(id), refusalWorld(k).host);

describe('R12-06 g2: stale request and changed original are executable cases (recording adapter, NOT native)', () => {
  it('stale request: production conflict, exact unchanged state, zero origin -> PASS; accepted/origin/state-change/wrong-code deviations FAIL', async () => {
    const id = 'a4-stale-request-refused';
    const ok = await runRef(id, {});
    assert.equal(ok.status, 'PASS', JSON.stringify(ok)); assert.equal(ok.observed.refusalCode, 'conflict'); assert.equal(ok.observed.staleMutationRow, 'absent');
    assert.equal((await runRef(id, { staleAccepted: true })).status, 'FAIL');
    assert.equal((await runRef(id, { sendsOrigin: true })).status, 'FAIL');
    assert.equal((await runRef(id, { mutatesState: true })).reason.startsWith('mismatch:'), true);
    assert.equal((await runRef(id, { code: 'not-found' })).reason, 'mismatch:refusalCode');
    assert.equal((await runRef(id, { notStale: true })).reason, 'mismatch:requestIssuedAtStaleFence');
  });
  it('changed original: production not-eligible (issued binding digest differs), exact unchanged state, zero origin -> PASS; deviations FAIL', async () => {
    const id = 'a4-changed-original-refused';
    const ok = await runRef(id, {});
    assert.equal(ok.status, 'PASS', JSON.stringify(ok)); assert.equal(ok.observed.refusalCode, 'not-eligible');
    assert.equal((await runRef(id, { changedAccepted: true })).status, 'FAIL');
    assert.equal((await runRef(id, { sendsOrigin: true })).status, 'FAIL');
    assert.equal((await runRef(id, { mutatesState: true })).status, 'FAIL');
    assert.equal((await runRef(id, { code: 'conflict' })).reason, 'mismatch:refusalCode');
  });
});

describe('R12-06 g2: checkpoint namespace identity is the ACTUAL storage scope id (recording adapter, NOT native)', () => {
  it('draft namespace is story_scope_id:digest, never stage id:digest; stage-id-as-scope checkpoint is refused', async () => {
    const id = 'a4-recovery-stopped-holder'; const ports = mutationCustodyPortsOf(id);
    const w = custWorld(); const draft = await ports.first(w.host); w.st.stopped.add(id);
    assert.equal(draft.namespace, `${SCP}:${NDIG}`); assert.notEqual(draft.namespace, `${STG}:${NDIG}`);
    await assert.rejects(ports.recover(w.host, cpOf(id, { ...draft, namespace: `${STG}:${NDIG}` }, E1)), (e) => e instanceof NativeMutationCustodyHold && e.code === 'checkpoint-namespace-mismatch');
    assert.equal(w.st.origin, 0);
  });
  it('rows whose stage story_scope_id and mutation scope_id disagree HOLD before any checkpoint', async () => {
    const id = 'a4-recovery-stopped-holder'; const ports = mutationCustodyPortsOf(id);
    const w = custWorld({ mutScope: UU(5) });
    await assert.rejects(ports.first(w.host), (e) => e instanceof NativeMutationCustodyHold && e.code === 'scope-column-mismatch');
  });
});
